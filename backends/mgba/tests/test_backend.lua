-- Backend tests: JSON encoder, game detection, snapshot DTO vs docs/dev/README.md,
-- SSE server on mock sockets that mimic mGBA 0.10.5's socket API.
-- Usage (from backends/mgba, or `mise run test`): lua tests/test_backend.lua tests/fixtures/ram.lua
package.path = "./?.lua;./tests/?.lua;" .. package.path
local D = require("json_decode")
local regions = dofile(arg[1])

local function byteAt(a)
  for _, r in ipairs(regions) do
    local base, blob = r[1], r[2]
    if a >= base and a < base + #blob then return blob:byte(a - base + 1) end
  end
  return 0
end

local gameCode = "AGB-BPRE"
emu = {
  read8 = function(_, a) return byteAt(a) end,
  read16 = function(_, a) return byteAt(a) | (byteAt(a + 1) << 8) end,
  read32 = function(_, a)
    return byteAt(a) | (byteAt(a + 1) << 8) | (byteAt(a + 2) << 16) | (byteAt(a + 3) << 24)
  end,
  getGameCode = function() return gameCode end,
}

LIVELEVELS_TEST = true
local M = dofile("livelevels.lua")
local json, dto, server = M.json, M.dto, M.server
local ctx = require("livelevels.ctx")
local detect = require("livelevels.detect")

------------------------------------------------------------------------
-- JSON encoder
------------------------------------------------------------------------
do
  assert(json.encode({ b = 1, a = "x" }) == '{"a":"x","b":1}', "sorted keys")
  assert(json.encode(json.array()) == "[]" and json.encode({}) == "{}", "empty array/object")
  assert(json.encode({ 1, 2, 3 }) == "[1,2,3]", "sequence -> array")
  assert(json.encode({ x = json.null }) == '{"x":null}', "null")
  assert(json.encode('a"b\\c\n\1') == '"a\\"b\\\\c\\n\\u0001"', "escapes")
  assert(json.encode("POKéMON") == '"POKéMON"', "UTF-8 kept as is")
  assert(json.encode(3811264631) == "3811264631", "large integer")
  assert(json.encode(0.5) == "0.5" and json.encode(0 / 0) == "null", "floats")
  local back = D.decode(json.encode({ s = "a\"b", n = json.null, l = { 1, { z = true } } }))
  assert(back.s == 'a"b' and back.n == D.NULL and back.l[2].z == true, "round trip")
  print("OK: JSON encoder")
end

------------------------------------------------------------------------
-- Detection: FRLG+ by game code + ROM fingerprint
------------------------------------------------------------------------
do
  local p = detect.run()
  assert(p and p.id == "frlgplus", "FRLG+ fixture must be detected")
  gameCode = "AGB-BPEE"
  local none, why = detect.run()
  assert(not none and why:find("unsupported game AGB-BPEE", 1, true), "Emerald code: unsupported")
  gameCode = "AGB-BPRE"
  -- same game code, different ROM (vanilla FireRed): fingerprint text not found
  local real8 = emu.read8
  local fp = p.fingerprint[1].addr
  -- "A" (0xBB) instead of the "B" of BULBASAUR
  emu.read8 = function(s, a) if a == fp then return 0xBB end return real8(s, a) end
  assert(not detect.run(), "a ROM failing the fingerprint must not match")
  emu.read8 = real8
  ctx.use(p)
  -- text: the full western character set (pokeemerald charmap.txt)
  local real = emu.read8
  local decodeBytes = function(bytes)
    emu.read8 = function(s, a) if a >= 0x02039000 and a < 0x02039000 + #bytes then return bytes[a - 0x02039000 + 1] end return real(s, a) end
    local out = require("livelevels.gen3.text").decode(0x02039000, #bytes + 2)
    emu.read8 = real
    return out
  end
  local N, I, D, O, R, A = 0xC8, 0xC3, 0xBE, 0xC9, 0xCC, 0xBB
  assert(decodeBytes({ 0x53, 0x54, 0x00, 0xCE, 0xCC, 0xBB, 0xC3, 0xC8, 0xBF, 0xCC, 0xFF }) == "PKMN TRAINER", "PKMN glyphs")
  assert(decodeBytes({ N, I, D, O, R, A, N, 0xB6, 0xFF }) == "NIDORAN♀", "♀")
  assert(decodeBytes({ N, I, D, O, R, A, N, 0xB5, 0xFF }) == "NIDORAN♂", "♂")
  assert(decodeBytes({ 0x55, 0x56, 0x57, 0x58, 0x59, 0x00, 0xBD, 0xBB, 0xCD, 0xBF, 0xFF }) == "POKéBLOCK CASE", "POKéBLOCK glyphs")
  -- a placeholder ({PLAYER} = FD 01) is skipped with its argument, a color code (FC 01 xx) too
  assert(decodeBytes({ 0xFD, 0x01, 0x00, 0xC2, 0xC3, 0xFC, 0x01, 0x04, 0xBE, 0xBF, 0xFF }) == " HIDE", "control codes")
  assert(decodeBytes({ 0x2D, 0x2E, 0x5C, 0xB0, 0xB1, 0xB2, 0xF0, 0x1B, 0x14, 0xF6, 0x34, 0xFF }) == "&+(…“”:éÑüLv", "symbols and accents")
  emu.read8 = real
  -- docs/backends/mgba/README.md lists exactly the ROMs the profiles mark as verified
  local doc = assert(io.open("../../docs/backends/mgba/README.md")):read("a")
  local inDoc, inProfiles = {}, {}
  for crc in doc:gmatch("`(%x%x%x%x%x%x%x%x)`") do inDoc[crc:lower()] = true end
  for _, name in ipairs(detect.PROFILES) do
    for _, v in ipairs(require(name).verified or {}) do inProfiles[v.crc32] = true end
  end
  for crc in pairs(inProfiles) do assert(inDoc[crc], "docs/backends/mgba/README.md misses the verified ROM " .. crc) end
  for crc in pairs(inDoc) do assert(inProfiles[crc], "docs/backends/mgba/README.md lists " .. crc .. ", no profile has it") end
  -- the RetroArch backend has a copy of the profiles
  local copy = assert(io.open("../retroarch/internal/gen3/profiles.json")):read("a")
  assert(copy == dofile("tools/profiles.lua"), "the RetroArch backend's copy of the profiles is old: `mise run profiles`")
  print("OK: game detection")
end

------------------------------------------------------------------------
-- Snapshot DTO vs the contract example
------------------------------------------------------------------------
local function readJson(path) return D.decode(assert(io.open(path)):read("a")) end
local example = readJson("../../docs/dev/examples/snapshot-v2.json")
local backend = { name = "livelevels-mgba", version = "test", emulator = "mGBA" }
local snap = dto.build({ backend = backend, gameCode = "AGB-BPRE", state = "ok" })
local enc = json.encode(snap)
local got = D.decode(enc)

-- every key of `want` must exist in `have`, recursively (arrays: first element)
local function sameShape(want, have, path, skip)
  if skip[path] then return end
  if type(want) ~= "table" or want == D.NULL then return end
  assert(type(have) == "table", path .. ": expected a table, got " .. tostring(have))
  if want.__array then
    assert(have.__array, path .. ": expected an array")
    if want[1] ~= nil and have[1] ~= nil then sameShape(want[1], have[1], path .. "[]", skip) end
    return
  end
  for k, v in pairs(want) do
    local p = path .. "." .. k
    if not skip[p] then
      assert(have[k] ~= nil, p .. " missing")
      sameShape(v, have[k], p, skip)
    end
  end
end

-- the Day Cares: nobody in the fixture; a Pokemon left at Route 5 (the party's first, as a
-- BoxPokemon) is sent as it will be when taken back: EXP + steps, the level reached
do
  assert(got.daycare and got.daycare.__array and #got.daycare == 0, "nobody at the Day Care: an empty list")
  local p = ctx.profile
  local sb1 = emu:read32(p.addr.saveBlock1Ptr)
  local mon = {}
  for i = 0, 79 do mon[#mon + 1] = string.char(emu:read8(p.addr.playerParty + i)) end
  local steps = 5000
  table.insert(regions, 1, { sb1 + p.daycare.places[1].offset, table.concat(mon) .. string.rep("\0", 56) .. string.pack("<I4", steps) })
  local s2 = D.decode(json.encode(dto.build({ backend = backend, gameCode = "AGB-BPRE", state = "ok" })))
  table.remove(regions, 1)
  assert(#s2.daycare == 1 and s2.daycare[1].place == "route5", "Route 5's Day Care")
  local dm, pm = s2.daycare[1].mons[1], got.party[1]
  assert(dm.pid == pm.pid and dm.steps == steps, "the Pokemon and its steps")
  assert(dm.levelLeft == pm.level, "its level when left")
  assert(dm.exp.total == pm.exp.total + steps, "EXP as when taken back")
  assert(dm.level > pm.level and dm.exp.total >= dm.exp.levelStart and dm.exp.total < dm.exp.nextLevel, "the level reached")
  assert(dm.stats == nil and dm.hp == nil, "no stats (like the PC)")
  assert(s2.eggSteps == 0, "the eggs' step counter")

  -- Four Island: two Pokemon (the party's first two) and an egg waiting; the step counter
  local function boxMon(i)
    local b = {}
    for k = 0, 79 do b[#b + 1] = string.char(emu:read8(p.addr.playerParty + i * 100 + k)) end
    return table.concat(b) .. string.rep("\0", 56)
  end
  local fi = boxMon(0) .. string.pack("<I4", 300) .. boxMon(1) .. string.pack("<I4", 300)
    .. string.pack("<I4I1", 0x12345678, 200)
  table.insert(regions, 1, { sb1 + p.daycare.places[2].offset, fi })
  local s3 = D.decode(json.encode(dto.build({ backend = backend, gameCode = "AGB-BPRE", state = "ok" })))
  table.remove(regions, 1)
  local four = s3.daycare[1]
  assert(#s3.daycare == 1 and four.place == "fourIsland" and #four.mons == 2, "Four Island's Day Care: two Pokemon")
  assert(four.eggReady == true and four.eggPid == 0x12345678, "the waiting egg's personality")
  assert(s3.eggSteps == 200, "the eggs' step counter")
  print("OK: Day Care (Route 5, Four Island with an egg waiting)")
end

do
  assert(got.type == "snapshot" and got.v == 2 and got.status.state == "ok", "envelope")
  -- seq/time are added when publishing; the example's ids are made up
  sameShape(example, got, "", { [".seq"] = true, [".time"] = true, [".backend"] = true })
  assert(got.catalog == nil and got.box == nil, "v2: no catalog, no box in the snapshot")
  assert(got.game.romId:match("^h?%x+$"), "romId")
  assert(got.save.id:match("^%x%x%x%x%x%x%x%x$"), "save id = trainer ID, 8 hex digits")
  assert(got.game.family == "frlgplus", "game family")
  assert(type(got.save.playerName) == "string" and #got.save.playerName > 0 and #got.save.playerName <= 7,
    "player name (1-7 characters)")
  assert(got.save.trainerId == tonumber(got.save.id:sub(5), 16), "trainer ID shown = low 16 bits of the id")
  assert(type(got.save.playerFemale) == "boolean", "the player's gender")
  assert(#got.boxes.hashes == 14 and got.boxes.current >= 0 and got.boxes.current < 14, "14 box hashes")
  for _, h in ipairs(got.boxes.hashes) do assert(h:match("^%x%x%x%x%x%x%x%x$"), "box hash") end

  -- facts match what the panes read
  local first = M.readMon(M.ADDR.playerParty, true)
  local p1 = got.party[1]
  assert(p1.speciesId == first.species and p1.nickname == first.name and p1.level == first.level, "party[1]")
  assert(p1.ivs.hp == first.ivs[1] and p1.ivs.spd == first.ivs[6] and p1.evs.spe == first.evs[4], "ivs/evs")
  assert(p1.exp.levelStart <= p1.exp.total and p1.exp.total < p1.exp.nextLevel, "exp bounds")

  -- the fixture is a single wild battle, party slot 1 vs opponent slot 1,
  -- player Atk +1, opponent Def -2 and paralyzed
  local b = got.battle
  assert(b.kind == "wild" and b.double == false and b.pending == false and #b.active == 2, "battle")
  assert(b.active[1].side == "player" and b.active[1].slot == 1 and b.active[1].stages.atk == 1, "player side")
  assert(b.active[2].side == "opponent" and b.active[2].stages.def == -2, "opponent side")
  assert(b.active[1].status == D.NULL and b.active[1].sleepTurns == 0, "player: no status")
  assert(b.active[2].status == "par" and b.active[2].sleepTurns == 0, "opponent: paralyzed (gBattleMons status1)")
  for _, m in ipairs(got.party) do
    assert(m.status == D.NULL or ({ slp = 1, psn = 1, tox = 1, brn = 1, frz = 1, par = 1 })[m.status], "party status")
    assert(math.type(m.sleepTurns) == "integer", "sleepTurns")
    assert(math.type(m.otId) == "integer" and m.otId >= 0, "otId (u32)")
  end
  assert(got.opponent.lastBattle == false and #got.opponent.party >= 1, "opponent")

  -- /catalog: every species, the shape of the example
  local cat = D.decode(dto.catalogBody())
  local wantCat = readJson("../../docs/dev/examples/catalog-v2.json")
  sameShape(wantCat, cat, "", { [".species"] = true, [".abilities"] = true, [".items"] = true })
  assert(cat.items["1"] == "MASTER BALL" and cat.items["13"] == "POTION" and cat.items["200"] == "LEFTOVERS"
    and cat.items["52"] == nil and cat.items["376"] ~= nil and cat.items["377"] == nil,
    "item names: unused ids left out, the table's end found")
  assert(cat.v == 2 and cat.romId == got.game.romId and cat.dataVersion == dto.CATALOG_DATA, "catalog envelope")
  assert(cat.species["29"].name == "NIDORAN♀" and cat.species["32"].name == "NIDORAN♂", "♀ / ♂ in names")
  local _, wantSp = next(wantCat.species)
  local _, wantAb = next(wantCat.abilities)
  local n = 0
  for id, sp in pairs(cat.species) do n = n + 1; sameShape(wantSp, sp, ".species." .. id, {}) end
  for id, ab in pairs(cat.abilities) do sameShape(wantAb, ab, ".abilities." .. id, {}) end
  assert(n >= 386, "the whole catalog, got " .. n .. " species")
  -- breeding data (FRLG+'s source: level_up_learnsets.h, egg_moves.h, tmhm_learnsets.h)
  local bulba = cat.species["1"]
  assert(bulba.learnset[1][1] == 1 and bulba.learnset[1][2] == 33 and bulba.learnset[2][1] == 4
    and bulba.learnset[2][2] == 45 and #bulba.learnset == 11, "Bulbasaur's level-up moves: Tackle at 1, Growl at 4...")
  assert(#bulba.eggMoves == 8 and bulba.eggMoves[1] == 113 and bulba.eggMoves[8] == 174, "Bulbasaur's egg moves: Light Screen ... Curse")
  assert(bulba.machines[1] == 5 and bulba.machines[2] == 8, "Bulbasaur's machines: TM06, TM09...")
  assert(#cat.machines == 58 and cat.machines[1] == 264 and cat.machines[51] == 15 and cat.machines[58] == 291,
    "machine moves: TM01 Focus Punch, HM01 Cut, HM08 Dive")
  -- (tutor_learnsets.h; the three in the code only for their own species)
  assert(#cat.tutors == 36 and cat.tutors[1] == 5 and cat.tutors[33] == 143 and cat.tutors[36] == 308,
    "tutor moves: Mega Punch ... Sky Attack, then Frenzy Plant, Blast Burn, Hydro Cannon")
  assert(#bulba.tutors == 12 and bulba.tutors[1] == 1 and bulba.tutors[2] == 3 and bulba.tutors[12] == 29,
    "Bulbasaur's tutor moves: Swords Dance, Body Slam ... Fury Cutter")
  local venusaur, blastoise = cat.species["3"].tutors, cat.species["9"].tutors
  assert(venusaur[#venusaur] == 33 and blastoise[#blastoise] == 35, "Frenzy Plant for Venusaur, Hydro Cannon for Blastoise")
  assert(bulba.eggCycles == 20 and bulba.eggGroups[1] == 1 and bulba.eggGroups[2] == 7, "egg cycles, egg groups")
  local eggSpecies = 0
  for _, sp in pairs(cat.species) do if #sp.eggMoves > 0 then eggSpecies = eggSpecies + 1 end end
  assert(eggSpecies == 165, "egg moves for 165 species, got " .. eggSpecies)
  assert(#cat.types == 18 and cat.types[10] == "???", "type names")
  assert(cat.species[tostring(p1.speciesId)] and cat.species["1"].name == "BULBASAUR", "species entries")
  for _, e in ipairs(cat.species[tostring(p1.speciesId)].evolutions) do
    assert(cat.species[tostring(e.target)], "evolution chain in catalog")
  end
  assert(dto.catalogBody() == dto.catalogBody(), "built once")

  -- moves, type chart, location names (the ROM's own values; Gen 3 = vanilla here)
  local function mv(id) return cat.moves[tostring(id)] end
  assert(mv(1).name == "POUND" and mv(1).power == 40 and mv(1).type == 0 and mv(1).accuracy == 100 and mv(1).pp == 35, "Pound")
  assert(mv(33).name == "TACKLE" and mv(33).accuracy == 95, "Tackle (Gen 3: 35 / 95%)")
  assert(mv(85).name == "THUNDERBOLT" and mv(85).type == 13 and mv(85).power == 95, "Thunderbolt")
  assert(mv(354).name == "PSYCHO BOOST" and mv(355) == nil and mv(0) == nil, "354 moves")
  local chart = {}
  for _, e in ipairs(cat.typeChart) do chart[e[1] .. ">" .. e[2]] = e[3] end
  assert(#cat.typeChart == 110, "110 type pairs (the Foresight marker left out), got " .. #cat.typeChart)
  assert(chart["10>12"] == 2 and chart["12>10"] == 0.5 and chart["0>7"] == 0 and chart["13>4"] == 0
    and chart["0>0"] == nil, "Fire > Grass x2, Grass > Fire x0.5, Normal > Ghost x0, Electric > Ground x0, Normal > Normal not listed")
  assert(cat.locations["88"] == "PALLET TOWN" and cat.locations["117"] == "ROUTE 17"
    and cat.locations["0"] == "LITTLEROOT TOWN" and cat.locations["213"] == nil, "met location names")
  local em = cat.expMax
  assert(#em == 6 and em[1] == 1000000 and em[2] == 600000 and em[3] == 1640000 and em[4] == 1059860
    and em[5] == 800000 and em[6] == 1250000, "EXP at Lv.100 per growth rate (Medium Fast, Erratic, Fluctuating, Medium Slow, Fast, Slow)")

  -- each Pokemon's moves (PP Ups counted in the max) and origin
  for _, m in ipairs(got.party) do
    assert(#m.moves >= 1 and #m.moves <= 4, "1-4 moves")
    for _, x in ipairs(m.moves) do
      local base = mv(x.id).pp
      assert(x.ppMax >= base and x.ppMax <= base + base * 3 // 5 and x.pp <= x.ppMax, "PP within the max")
    end
    local o = m.origin
    assert(type(o.otName) == "string" and type(o.otFemale) == "boolean" and cat.locations[tostring(o.metLocation)]
      and o.metLevel >= 0 and o.metLevel <= 100 and o.game >= 1 and o.ball >= 1 and o.ball <= 12, "origin")
  end
  -- the field's moves come from gBattleMons (the fixture copies party slot 1's there)
  assert(#b.active[1].moves == #p1.moves and b.active[1].moves[1].id == p1.moves[1].id
    and b.active[1].moves[1].ppMax == p1.moves[1].ppMax, "battle moves")

  -- /box/<n>: the fixture copies party slot 1 into the current box, slot 3
  local cur = got.boxes.current
  local box = D.decode(dto.box(cur))
  sameShape(readJson("../../docs/dev/examples/box-v2.json"), box, "", { [".save"] = true })
  assert(box.index == cur and box.hash == got.boxes.hashes[cur + 1], "same hash as in the snapshot")
  assert(box.save == got.save.id and box.romId == got.game.romId, "box identity")
  assert(#box.name > 0, "box name")
  local copy
  for _, m in ipairs(box.mons) do if m.slot == 3 then copy = m end end
  assert(copy and copy.pid == p1.pid, "box slot 3 = party slot 1")
  assert(copy.level == first.level and copy.stats == nil and copy.status == nil, "box mon: level from EXP, no stats/status")
  assert(dto.box(14) == nil and dto.box(-1) == nil and dto.box("x") == nil, "no such box")
  -- a changed box changes its hash (and only its own)
  local st = require("livelevels.gen3.storage")
  local slotAddr = st.base() + 4 + (cur * 30 + 2) * 80
  local real8 = emu.read8
  emu.read8 = function(s, a) if a == slotAddr + 40 then return (real8(s, a) + 1) & 0xFF end return real8(s, a) end
  local again = D.decode(json.encode(dto.build({ backend = backend, gameCode = "AGB-BPRE", state = "ok" })))
  emu.read8 = real8
  for i = 1, 14 do
    assert((again.boxes.hashes[i] ~= got.boxes.hashes[i]) == (i == cur + 1), "only box " .. cur .. "'s hash changes")
  end
  print("OK: snapshot, catalog and box match the contract (" .. #enc .. " bytes)")

  -- not a supported game: only envelope + status
  ctx.use(nil)
  local u = D.decode(json.encode(dto.build({ backend = backend, gameCode = "AGB-XXXX",
    state = "unsupported", message = "unsupported game AGB-XXXX" })))
  assert(u.status.state == "unsupported" and u.game.code == "AGB-XXXX" and u.party == nil, "unsupported snapshot")
  ctx.use(detect.byId("frlgplus"))
  print("OK: unsupported-game snapshot")

  -- FRLG's Quest Log replay (gQuestLogState 2 or 3): fake party/PC in RAM, state "replay", no data
  local qa = ctx.addr.questLogState
  local real8q = emu.read8
  for _, state in ipairs({ 1, 2, 3 }) do
    emu.read8 = function(s, a) if a == qa then return state end return real8q(s, a) end
    local r = D.decode(json.encode(dto.build({ backend = backend, gameCode = "AGB-BPRE", state = "ok" })))
    if state == 1 then
      assert(r.status.state == "ok" and r.party, "recording (1): a normal snapshot")
    else
      assert(r.status.state == "replay" and r.party == nil and r.boxes == nil and r.save == nil,
        "replaying (" .. state .. "): state replay, no party/PC/save")
    end
  end
  emu.read8 = real8q
  print("OK: Quest Log replay")
end

------------------------------------------------------------------------
-- National Pokedex numbers and gender ratios (ROM tables)
------------------------------------------------------------------------
do
  local rom = require("livelevels.gen3.rom")
  assert(rom.nationalDex(1) == 1 and rom.nationalDex(251) == 251, "Kanto/Johto: same numbers")
  assert(rom.nationalDex(303) == 292, "Shedinja: internal 303 -> #292")
  assert(rom.nationalDex(277) == 252 and rom.nationalDex(411) == 358, "Treecko #252, Chimecho #358")
  assert(rom.nationalDex(252) == nil and rom.nationalDex(276) == nil, "unused old-Unown slots")
  assert(rom.nationalDex(412) == nil and rom.nationalDex(0) == nil, "egg / none")
  local cat = D.decode(dto.catalogBody())
  for id, sp in pairs(cat.species) do
    assert(math.type(sp.genderRatio) == "integer" and sp.genderRatio >= 0 and sp.genderRatio <= 255, "genderRatio")
    if tonumber(id) <= 251 then assert(sp.nationalDex == tonumber(id), "nationalDex of " .. id) end
  end
  print("OK: national dex, gender ratio")
end

------------------------------------------------------------------------
-- Trainer battles: the trainer's class and name (rivals: the save's name)
------------------------------------------------------------------------
do
  local flagsAddr = ctx.addr.battleTypeFlags
  local real32, real16 = emu.read32, emu.read16
  local trainerId = 414
  emu.read32 = function(s, a) if a == flagsAddr then return 8 end return real32(s, a) end -- bit 3: trainer
  emu.read16 = function(s, a) if a == ctx.addr.trainerOpponentA then return trainerId end return real16(s, a) end
  local function battleOf() return D.decode(json.encode(dto.build({ backend = {}, gameCode = "AGB-BPRE", state = "ok" }))).battle end
  local b = battleOf()
  assert(b.kind == "trainer" and b.trainer.id == 414 and b.trainer.className == "LEADER" and b.trainer.name == "BROCK",
    "trainer 414 = LEADER BROCK, got " .. tostring(b.trainer.className) .. " " .. tostring(b.trainer.name))
  trainerId = 326 -- the rival's first battle: the ROM says TERRY, the game shows the player's choice
  b = battleOf()
  assert(b.trainer.className == "RIVAL" and #b.trainer.name > 0 and b.trainer.name ~= "TERRY", "rival named from the save")
  emu.read32, emu.read16 = real32, real16
  assert(battleOf().trainer == D.NULL, "wild battle: no trainer")
  print("OK: trainer battles")
end

------------------------------------------------------------------------
-- Battle start: gBattleMons still holds the last battle's Pokemon (same
-- species, a rematch) → the battle is pending until it is the right one
------------------------------------------------------------------------
do
  local foeMon = ctx.addr.battleMons + 0x58 -- battler 1
  local real32 = emu.read32
  local function battleOf() return D.decode(json.encode(dto.build({ backend = {}, gameCode = "AGB-BPRE", state = "ok" }))).battle end
  emu.read32 = function(s, a) if a == foeMon + 0x48 then return real32(s, a) ~ 1 end return real32(s, a) end
  local b = battleOf()
  assert(b.pending == true and #b.active == 1 and b.active[1].side == "player", "stale opponent: pending, not on the field")
  emu.read32 = real32
  b = battleOf()
  assert(b.pending == false and #b.active == 2, "right opponent: on the field")
  print("OK: stale gBattleMons at the start of a battle")
end

------------------------------------------------------------------------
-- Nobody of the player's on the field: the Safari Zone (bit 7; the game zeroes
-- gBattleMons[0]) and the old man's lesson (bit 9; it holds the player's first
-- one, never sent out). Only the opponent's side is waited for
------------------------------------------------------------------------
do
  local a = ctx.addr
  local r16, r32 = emu.read16, emu.read32
  local flags, zeroed, stale
  emu.read16 = function(s, x) if zeroed and x == a.battleMons then return 0 end return r16(s, x) end
  emu.read32 = function(s, x)
    if x == a.battleTypeFlags then return flags end
    if x == a.battleStructPtr then return 0x02000010 end
    if zeroed and x == a.battleMons + 0x48 then return 0 end
    if stale and x == a.battleMons + 0x58 + 0x48 then return r32(s, x) ~ 1 end
    return r32(s, x)
  end
  local r8, bytes = emu.read8, { 6, 0, 5, 18 } -- rock, bait, escape, catch
  emu.read8 = function(s, x)
    if x == a.safariBalls then return 29 end
    return bytes[x - 0x02000010 - ctx.profile.safariBytes + 1] or r8(s, x)
  end
  local function battleOf() return D.decode(json.encode(dto.build({ backend = {}, gameCode = "AGB-BPRE", state = "ok" }))).battle end
  for _, c in ipairs({ { 0x84, true }, { 0x84, false }, { 0x204, false } }) do
    flags, zeroed, stale = c[1], c[2], false
    local b = battleOf()
    assert(b.kind == "wild" and not b.double and b.pending == false and #b.active == 1 and b.active[1].side == "opponent",
      ("flags 0x%x: the opponent alone on the field"):format(flags))
    local sf = b.safari
    if flags == 0x84 then
      assert(sf.balls == 29 and sf.angry == 6 and sf.eating == 0 and sf.flee == 5 and sf.catch == 18
        and sf.catchBase == r8(emu, a.baseStats + r16(emu, a.battleMons + 0x58) * 28 + 8) * 100 // 1275, "the Safari Zone's numbers")
    else assert(sf == nil, "not the Safari Zone") end
    stale = true
    b = battleOf()
    assert(b.pending == true and #b.active == 0, "the last battle's opponent: still pending")
  end
  flags, zeroed, stale = 4, true, false
  assert(battleOf().pending == true, "any other battle waits for the player's too")
  emu.read8, emu.read16, emu.read32 = r8, r16, r32
  print("OK: nobody of the player's on the field")
end

------------------------------------------------------------------------
-- The in-battle party menu reorders gPlayerParty while it is open (the
-- active Pokemon first): the field is still found (by personality) and the
-- party keeps its order; a read halfway through the swap is ignored
------------------------------------------------------------------------
do
  local P, SIZE = ctx.addr.playerParty, 100
  local r8, r16, r32 = emu.read8, emu.read16, emu.read32
  local mode = "normal"
  local function map(a)
    if mode == "normal" or a < P or a >= P + 2 * SIZE then return a end
    if mode == "torn" then return a < P + SIZE and a + SIZE or a end -- slot 1 = a copy of slot 2
    return a < P + SIZE and a + SIZE or a - SIZE -- slots 1 and 2 swapped
  end
  emu.read8 = function(e, a) return r8(e, map(a)) end
  emu.read16 = function(e, a) return r16(e, map(a)) end
  emu.read32 = function(e, a) return r32(e, map(a)) end
  local function snapNow() return D.decode(json.encode(dto.build({ backend = {}, gameCode = "AGB-BPRE", state = "ok" }))) end
  local function pids(sn) local t = {} for i, m in ipairs(sn.party) do t[i] = m.pid end return table.concat(t, ",") end
  local before = snapNow()
  assert(before.battle.pending == false, "fixture battle")
  mode = "swapped"
  local during = snapNow()
  assert(pids(during) == pids(before), "the party keeps the battle's order while the menu has it reordered")
  assert(during.battle.pending == false and #during.battle.active == 2 and during.battle.active[1].slot == 1,
    "the active Pokemon still found, at its slot in the reported order")
  mode = "torn"
  local torn = snapNow()
  assert(pids(torn) == pids(before) and torn.battle.pending == false, "a read halfway through the swap: the last good party")
  snapNow()
  local still = snapNow()
  assert(pids(still) ~= pids(before), "a party broken for more than 2 reads shows as it is (a real problem)")
  emu.read8, emu.read16, emu.read32 = r8, r16, r32
  print("OK: in-battle party menu (party reordered in RAM)")
end

------------------------------------------------------------------------
-- Status decoding (STATUS1)
------------------------------------------------------------------------
do
  local P = require("livelevels.gen3.pokemon")
  local function st(v) return table.concat({ tostring((P.status(v))), tostring(select(2, P.status(v))) }, ",") end
  assert(st(0) == "nil,0" and st(3) == "slp,3" and st(0x08) == "psn,0" and st(0x80) == "tox,0"
    and st(0x88) == "tox,0" and st(0x10) == "brn,0" and st(0x20) == "frz,0" and st(0x40) == "par,0", "status bits")
  print("OK: status decoding")
end

------------------------------------------------------------------------
-- Icons (/icon/<id>): party species and egg, read from the ROM tables
------------------------------------------------------------------------
do
  local first = M.readMon(ctx.addr.playerParty, true)
  for _, id in ipairs({ tostring(first.species), "egg" }) do
    local body = dto.icon(id)
    assert(body, "icon " .. id)
    local icon = D.decode(body)
    assert(icon.width == 32 and icon.height == 32, "icon size")
    assert(#icon.palette == 16, "16 colors")
    for _, c in ipairs(icon.palette) do assert(c:match("^#%x%x%x%x%x%x$"), "color " .. c) end
    assert(#icon.pixels == 32 * 32 and icon.pixels:match("^%x+$"), "one hex digit per pixel")
    local opaque = select(2, icon.pixels:gsub("[^0]", ""))
    assert(opaque > 100 and opaque < 900, "a drawing, not an empty/garbage image: " .. opaque)
  end
  local held = D.decode(dto.icon("item"))
  assert(held.width == 8 and held.height == 8 and #held.pixels == 64 and #held.palette == 16, "/icon/item: the held-item mark")
  assert(held.pixels:find("[^0]") and held.pixels:sub(1, 1) ~= nil, "the mark has pixels")
  assert(dto.icon("9999") == nil and dto.icon("abc") == nil and dto.icon("1e2") == nil
    and dto.icon("-1") == nil, "invalid ids")
  print("OK: icons")
end

------------------------------------------------------------------------
-- SSE server on mock sockets (same API as mGBA 0.10.5's socket wrapper)
------------------------------------------------------------------------
do
  local function newSock()
    local s = { cbs = {}, sent = "", closed = false, inbox = {}, sendLimit = nil }
    function s:add(ev, cb) self.cbs[ev] = cb; return 1 end
    function s:fire(ev) if self.cbs[ev] then self.cbs[ev](self) end end
    function s:receive() return table.remove(self.inbox, 1), "disconnected" end
    function s:send(data)
      local n = self.sendLimit and math.min(self.sendLimit, #data) or #data
      self.sent = self.sent .. data:sub(1, n)
      return n
    end
    function s:close() self.closed = true end
    return s
  end
  local listener = newSock()
  local pendingClients = {}
  function listener:listen() return 1 end
  function listener:accept() return table.remove(pendingClients, 1) end
  local bound
  socket = { bind = function(addr, port) bound = { addr, port }; return listener end }

  local function connect(request)
    local c = newSock()
    c.inbox[1] = request
    pendingClients[#pendingClients + 1] = c
    listener:fire("received") -- accept
    c:fire("received")        -- request
    return c
  end

  assert(server.start(8642), "server starts")
  assert(bound[1] == "127.0.0.1" and bound[2] == 8642, "binds to localhost only")
  assert(server.start(8642, { lan = true }) and bound[1] == "0.0.0.0", "lan: every interface")
  assert(server.start(8642, { lan = false }) and bound[1] == "127.0.0.1", "back to localhost")

  -- /snapshot before any data: 503
  local early = connect("GET /snapshot HTTP/1.1\r\nHost: x\r\n\r\n")
  assert(early.sent:find("^HTTP/1.1 503") and early.closed, "503 before the first snapshot")

  -- an SSE client, connected before the first snapshot
  local sse = connect("GET /events HTTP/1.1\r\nHost: x\r\nAccept: text/event-stream\r\n\r\n")
  assert(sse.sent:find("^HTTP/1.1 200 OK\r\nContent%-Type: text/event%-stream\r\n"), "SSE headers")
  assert(sse.sent:find("Access-Control-Allow-Origin: *", 1, true), "CORS header")
  assert(not sse.sent:find("event:", 1, true), "no event before the first snapshot")

  server.publish('{"type":"snapshot","n":1}', 1)
  assert(sse.sent:find('event: snapshot\nid: 1\ndata: {"type":"snapshot","n":1}\n\n', 1, true), "event sent")

  -- a client connecting later gets the latest snapshot right away
  local late = connect("GET /events?x=1 HTTP/1.1\r\n\r\n")
  assert(late.sent:find("id: 1\ndata: ", 1, true), "latest snapshot on connect")

  -- request split over two reads
  local split = newSock()
  split.inbox = { "GET /snap", "shot HTTP/1.1\r\n\r\n" }
  pendingClients[1] = split
  listener:fire("received"); split:fire("received")
  assert(split.sent == "", "no answer before the request is complete")
  split:fire("received")
  assert(split.sent:find("^HTTP/1.1 200 OK") and split.sent:find('{"type":"snapshot","n":1}$')
    and split.sent:find("Content-Length: 25", 1, true) and split.closed, "/snapshot")

  -- partial sends are completed by tick()
  sse.sendLimit = 7
  server.publish('{"type":"snapshot","n":2}', 2)
  for _ = 1, 20 do server.tick() end
  assert(sse.sent:find('id: 2\ndata: {"type":"snapshot","n":2}\n\n', 1, true), "partial sends flushed")
  sse.sendLimit = nil

  -- keep-alive ping every 900 frames
  local before = #sse.sent
  for _ = 1, 900 do server.tick() end
  assert(sse.sent:sub(before + 1):find(": ping\n\n", 1, true), "ping")

  -- other paths go to opts.handle (here: none) -> 404; see test_script.lua for /icon
  assert(connect("GET /nope HTTP/1.1\r\n\r\n").sent:find("^HTTP/1.1 404"), "404")
  server.stop()
  assert(server.start(8642, { handle = function(path)
    if path == "/x" then return "200 OK", "text/plain", "x" end
    if path == "/boom" then error("boom") end
  end }))
  sse = connect("GET /events HTTP/1.1\r\n\r\n")
  late = connect("GET /events HTTP/1.1\r\n\r\n")
  assert(connect("GET /x HTTP/1.1\r\n\r\n").sent:find("^HTTP/1.1 200 OK.*\r\n\r\nx$"), "handled path")
  assert(connect("GET /y HTTP/1.1\r\n\r\n").sent:find("^HTTP/1.1 404"), "unhandled path: 404")
  assert(connect("GET /boom HTTP/1.1\r\n\r\n").sent:find("^HTTP/1.1 500"), "handler error: 500")
  assert(connect("OPTIONS /events HTTP/1.1\r\n\r\n").sent:find("^HTTP/1.1 204"), "OPTIONS")

  -- a disconnected client is dropped; the others keep receiving
  local n = server.clientCount()
  late.inbox = {}
  late:fire("received")
  assert(server.clientCount() == n - 1 and late.closed, "disconnect drops the client")
  server.publish('{"n":3}', 3)
  assert(sse.sent:find("id: 3", 1, true), "remaining client still served")

  -- mGBA 0.10.5: a failed select() gives every socket an "error" event, and
  -- a connection closed by the peer reads as a stale errno (not
  -- "disconnected"). An /events client: "error" events never drop it (they
  -- hit healthy connections); "received" + a failed read on 3 frames in a
  -- row does (it's closed), 1-2 frames don't; sending: isolated failures
  -- keep it (the data is retried), 3 frames in a row drop it; output that
  -- doesn't move for ~10 s (a dead peer: sends "would block") drops it
  local flaky = connect("GET /events HTTP/1.1\r\n\r\n")
  local m = server.clientCount()
  flaky.receive = function() return nil, "temporary failure" end
  for _ = 1, 60 do flaky.cbs.error(flaky, "unknown error"); server.tick() end
  for _ = 1, 3 do
    flaky:fire("received"); server.tick()
    flaky:fire("received"); server.tick()
    server.tick() -- a quiet frame
  end
  assert(server.clientCount() == m and not flaky.closed, "error events, short read hiccups: kept")
  local realSend = flaky.send
  flaky.send = function() return nil, "unknown error" end
  server.publish('{"n":4}', 4)
  server.tick()
  flaky.send = realSend
  server.tick()
  assert(not flaky.closed and flaky.sent:find("id: 4", 1, true), "a failed send is retried: the snapshot arrives")
  flaky.send = function() return nil, "unknown error" end
  server.publish('{"n":5}', 5)
  server.tick(); server.tick()
  assert(server.clientCount() == m - 1 and flaky.closed, "sends failing on 3 frames in a row drop it")
  -- closed by the browser: the stale error on every frame
  local closed = connect("GET /events HTTP/1.1\r\n\r\n")
  closed.receive = function() return nil, "unknown error" end
  closed:fire("received"); server.tick()
  closed:fire("received"); server.tick()
  assert(not closed.closed, "not before 3 frames")
  closed:fire("received"); server.tick()
  assert(closed.closed, "readable + read errors on 3 frames in a row: closed, dropped")
  -- a peer that's gone without closing: every send would block
  local ghost = connect("GET /events HTTP/1.1\r\n\r\n")
  ghost.send = function() return nil, "temporary failure" end
  server.publish('{"n":6}', 6)
  for _ = 1, 590 do server.tick() end
  assert(not ghost.closed, "not dropped before ~10 s")
  for _ = 1, 20 do server.tick() end
  assert(ghost.closed, "output stalled for ~10 s: dropped")
  -- a plain request (not /events) with read errors on 3 frames in a row goes
  local slow = newSock()
  pendingClients[#pendingClients + 1] = slow
  listener:fire("received")
  slow.receive = function() return nil, "unknown error" end
  local before = server.clientCount()
  for _ = 1, 3 do slow:fire("received"); server.tick() end
  assert(server.clientCount() == before - 1 and slow.closed, "a request that keeps failing is dropped")

  -- mGBA 0.10.5's socket wrapper: close() + the destructor would close the
  -- descriptor twice (killing whichever connection got its number): client
  -- sockets are never closed by us, their callbacks go and the destructor
  -- closes them (a collection runs within ~0.5 s)
  local removedCb = {}
  callbacks = { remove = function(_, id) removedCb[#removedCb + 1] = id end }
  local wrapped = newSock()
  wrapped._s, wrapped._callbacks, wrapped._onframecb = {}, { received = {} }, 77
  pendingClients[#pendingClients + 1] = wrapped
  listener:fire("received")
  wrapped.inbox[1] = "GET /x HTTP/1.1\r\n\r\n"
  wrapped:fire("received")
  assert(wrapped.sent:find("^HTTP/1.1 200"), "answered")
  assert(not wrapped.closed, "not closed by us")
  assert(removedCb[1] == 77 and wrapped._onframecb == nil and next(wrapped._callbacks) == nil, "its callbacks removed")
  local runs = server.gcRuns()
  for _ = 1, 30 do server.tick() end
  assert(server.gcRuns() == runs + 1, "a collection closes it")
  for _ = 1, 30 do server.tick() end
  assert(server.gcRuns() == runs + 1, "no collection when nothing waits for it")
  callbacks = nil

  local lst = listener
  server.stop()
  assert(sse.closed and not server.running(), "stop closes everything")
  assert(lst.closed and LIVELEVELS_CLOSED_SOCKETS[#LIVELEVELS_CLOSED_SOCKETS] == lst, "the listener: closed and kept (no destructor)")
  socket = nil
  assert(not server.start(8642), "no socket API -> server not started")
  print("OK: SSE server")
end

------------------------------------------------------------------------
-- phone pairing: LAN addresses and the QR page
------------------------------------------------------------------------
do
  local net, pair = M.net, M.pair
  local fib = table.concat({
    "Main:", "  +-- 0.0.0.0/0 3 0 5", "     |-- 0.0.0.0", "        /0 universe UNICAST",
    "     +-- 10.0.0.0/16 2 0 2", "        |-- 10.0.0.7", "           /32 host LOCAL",
    "     +-- 127.0.0.0/8 2 0 2", "        |-- 127.0.0.1", "           /32 host LOCAL",
    "     +-- 192.168.1.0/24 2 0 2", "        |-- 192.168.1.0", "           /32 link UNICAST",
    "        |-- 192.168.1.20", "           /32 host LOCAL",
    "        |-- 192.168.1.255", "           /32 link BROADCAST",
    "Local:", "        |-- 192.168.1.20", "           /32 host LOCAL", "",
  }, "\n")
  local a = net.parseFibTrie(fib)
  assert(#a == 2 and a[1] == "192.168.1.20" and a[2] == "10.0.0.7",
    "fib_trie: local addresses, no loopback/broadcast/duplicates, 192.168 first: " .. table.concat(a, ","))
  local win = "Ethernet adapter:\r\n   IPv4 Address. . . . . . . . . . . : 192.168.0.5\r\n"
    .. "   Indirizzo IPv4. . . . . . . . . . : 172.20.1.2\r\n   Subnet Mask . . . : 255.255.255.0\r\n"
  local w = net.parseCommand(win)
  assert(#w == 2 and w[1] == "192.168.0.5" and w[2] == "172.20.1.2", "ipconfig parsed")
  local mac = net.parseCommand("lo0: flags\n\tinet 127.0.0.1 netmask 0xff000000\nen0: flags\n\tinet 192.168.1.9 netmask 0xffffff00 broadcast\n")
  assert(#mac == 1 and mac[1] == "192.168.1.9", "ifconfig parsed")
  assert(type(net.addresses()) == "table", "addresses() never fails")

  assert(pair.link("192.168.1.20", 8642) == "livelevels://connect?host=192.168.1.20&port=8642", "pairing link")
  local svg = assert(pair.svg(pair.link("192.168.1.20", 8642)))
  assert(svg:find("^<svg") and svg:find('viewBox="0 0 37 37"', 1, true), "QR SVG: version 3 (29 modules) + quiet zone")
  -- docs/dev/examples/pair-qr.svg is this exact output; gui/tests/pair.test.js decodes it with jsQR
  local example = assert(io.open("../../docs/dev/examples/pair-qr.svg")):read("a")
  assert(example == svg .. "\n", "QR SVG == docs/dev/examples/pair-qr.svg (decoded by the GUI tests)")
  local page = pair.page({ port = 8642, lan = true, addresses = { "192.168.1.20", "10.0.0.7" } })
  local _, codes = page:gsub("<figure><svg", "")
  assert(page:find('<svg class="wordmark"', 1, true), "the logo")
  assert(codes == 2 and page:find("192.168.1.20:8642", 1, true) and page:find("several addresses", 1, true),
    "one QR per address, with the address in plain text")
  assert(not page:find("src=", 1, true) and not page:find("<link", 1, true) and not page:find("<script", 1, true),
    "self-contained page")
  local closed = pair.page({ port = 8642, lan = false, addresses = { "192.168.1.20" } })
  assert(not closed:find("<figure>", 1, true) and closed:find("lan = true", 1, true), "lan off: how to open it, no QR")
  local none = pair.page({ port = 9000, lan = true, addresses = {} })
  assert(not none:find("<figure>", 1, true) and none:find("9000", 1, true), "no address found: enter it by hand")
  print("OK: phone pairing (addresses, QR page)")
end
