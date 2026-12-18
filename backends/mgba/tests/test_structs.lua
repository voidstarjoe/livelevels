-- Audit of the Gen 3 struct decoding (livelevels/gen3/pokemon.lua, storage.lua):
--   A. synthetic: Pokemon built and encrypted by this test's own encoder, for
--      all 24 substructure orders, edge-case IVs, egg/ability bits, corrupted
--      data, party (100B) and PC (80B) layouts;
--   B. the real save (fixture) against the independent Python decoder
--      (tools/livelevels_sav.py, written by sav2ram.py to tests/fixtures/expected.json);
--   C. stored party stats against the Gen 3 stat formula (computed here).
-- Usage (from backends/mgba, or `mise run test`):
--   lua tests/test_structs.lua tests/fixtures/ram.lua
package.path = "./?.lua;./tests/?.lua;" .. package.path
local D = require("json_decode")

-- fake memory: synthetic bytes first, then the fixture's regions
local mem = {}
local regions = dofile(arg[1])
local function byteAt(a)
  local b = mem[a]
  if b then return b end
  for _, r in ipairs(regions) do
    local base, blob = r[1], r[2]
    if a >= base and a < base + #blob then return blob:byte(a - base + 1) end
  end
  return 0
end
emu = {
  read8 = function(_, a) return byteAt(a) end,
  read16 = function(_, a) return byteAt(a) | (byteAt(a + 1) << 8) end,
  read32 = function(_, a) return byteAt(a) | (byteAt(a + 1) << 8) | (byteAt(a + 2) << 16) | (byteAt(a + 3) << 24) end,
  getGameCode = function() return "AGB-BPRE" end,
}
local function poke(addr, bytes) for i = 1, #bytes do mem[addr + i - 1] = bytes:byte(i) end end

local ctx = require("livelevels.ctx")
local P = require("livelevels.gen3.pokemon")
local detect = require("livelevels.detect")

------------------------------------------------------------------------
-- A. synthetic Pokemon
------------------------------------------------------------------------
-- The 24 orders, generated here (not copied from the decoder): permutations
-- of G, A, E, M in lexicographic order of that sequence, index = pid % 24.
local ORDERS = {}
local function permute(prefix, rest)
  if #rest == 0 then ORDERS[#ORDERS + 1] = prefix; return end
  for i = 1, #rest do permute(prefix .. rest:sub(i, i), rest:sub(1, i - 1) .. rest:sub(i + 1)) end
end
permute("", "GAEM")
assert(#ORDERS == 24 and ORDERS[1] == "GAEM" and ORDERS[24] == "MEAG", "24 orders")

-- Gen 3 text: A-Z, a-z, 0-9; 0xFF ends the string
local function encodeText(s, len)
  local out = {}
  for i = 1, len do
    local c = s:sub(i, i)
    local b = 0xFF
    if c:match("%u") then b = 0xBB + c:byte() - 65
    elseif c:match("%l") then b = 0xD5 + c:byte() - 97
    elseif c:match("%d") then b = 0xA1 + c:byte() - 48 end
    out[i] = string.char(b)
  end
  return table.concat(out)
end

-- m: { pid, otid, name, species, item, exp, ivs[6], evs[6], egg, ability,
--      pokerus, moves[4], pp[4], ppUps, friendship, metLocation, origin, otName,
--      party = { status, level, hp, stats[6] } or nil }
local function encode(m)
  m.moves, m.pp = m.moves or { 33, 45, 0, 0 }, m.pp or { 35, 40, 0, 0 }
  local ivw = 0
  for i = 1, 6 do ivw = ivw | (m.ivs[i] << (5 * (i - 1))) end
  if m.egg then ivw = ivw | (1 << 30) end
  if m.ability == 1 then ivw = ivw | (1 << 31) end
  local sub = {
    G = string.pack("<I2I2I4I1I1I2", m.species, m.item, m.exp, m.ppUps or 0, m.friendship or 70, 0),
    A = string.pack("<I2I2I2I2I1I1I1I1", m.moves[1], m.moves[2], m.moves[3], m.moves[4],
      m.pp[1], m.pp[2], m.pp[3], m.pp[4]),
    E = string.pack("<BBBBBBBBBBBB", m.evs[1], m.evs[2], m.evs[3], m.evs[4], m.evs[5], m.evs[6], 0, 0, 0, 0, 0, 0),
    M = string.pack("<I1I1I2I4I4", m.pokerus, m.metLocation or 88, m.origin or 0x0123, ivw, 0),
  }
  local order = ORDERS[m.pid % 24 + 1]
  local plain = sub[order:sub(1, 1)] .. sub[order:sub(2, 2)] .. sub[order:sub(3, 3)] .. sub[order:sub(4, 4)]
  local sum = 0
  for i = 1, 48, 2 do sum = sum + string.unpack("<I2", plain, i) end
  local key = m.pid ~ m.otid
  local enc = {}
  for i = 1, 48, 4 do enc[#enc + 1] = string.pack("<I4", string.unpack("<I4", plain, i) ~ key) end
  local box = string.pack("<I4I4", m.pid, m.otid) .. encodeText(m.name, 10) .. string.pack("<I1I1", 2, 2)
    .. encodeText(m.otName or "TEST", 7) .. "\0" .. string.pack("<I2I2", sum & 0xFFFF, 0) .. table.concat(enc)
  assert(#box == 80)
  if not m.party then return box end
  local p = m.party
  local tail = string.pack("<I4I1I1I2", p.status, p.level, 0, p.hp)
  for i = 1, 6 do tail = tail .. string.pack("<I2", p.stats[i]) end
  return box .. tail
end

local function sameList(a, b) for i = 1, 6 do if a[i] ~= b[i] then return false end end return true end

do
  local AT = 0x02010000
  local otid = 0xA5A51234 -- visible TID 0x1234, secret ID 0xA5A5 (must be part of the key)
  local orders = 0
  for k = 0, 23 do
    local pid = 0x7E3C1A00 - (0x7E3C1A00 % 24) + k + 24 * k * 1009 -- pid % 24 == k, varied high bits
    assert(pid % 24 == k)
    local ivs
    if k == 0 then ivs = { 31, 31, 31, 31, 31, 31 }
    elseif k == 1 then ivs = { 0, 0, 0, 0, 0, 0 }
    else ivs = {} for i = 1, 6 do ivs[i] = (k * 7 + i * 5) % 32 end end
    local m = { pid = pid, otid = otid, name = "Mon" .. k, species = 1 + k * 11, item = 13 + k, exp = 1000 + k * 77,
      ivs = ivs, evs = { k, 252 - k, 3 * k, 255, 0, k % 7 }, egg = k == 5, ability = k % 2, pokerus = k == 7 and 0x13 or 0,
      -- moves: distinct values in every half of the attack words; PP, PP Ups, origin bits per k
      moves = { 1 + k, 300 + k, k % 3 == 0 and 0 or 0x0155 - k, 354 - k }, pp = { k, 40 - k, 64 + k, 5 },
      ppUps = (k * 37) & 0xFF, friendship = 255 - k, metLocation = 0x58 + k,
      -- met level 0..23, game k % 16, ball (k * 3) % 16, OT female on odd k
      origin = k | ((k % 16) << 7) | (((k * 3) % 16) << 11) | ((k % 2) << 15), otName = "Ot" .. k,
      party = { status = k == 9 and 0x40 or 0, level = 10 + k, hp = 20 + k, stats = { 30 + k, 31, 32, 33, 34, 35 + k } } }
    local bytes = encode(m)
    poke(AT, bytes)
    for _, isParty in ipairs({ true, false }) do
      local d = P.read(AT, isParty)
      local what = "order " .. ORDERS[k + 1] .. (isParty and " (party)" or " (PC)")
      assert(d and not d.invalid, what .. ": decoded")
      assert(d.pid == pid and d.otid == otid and d.species == m.species and d.heldItem == m.item and d.exp == m.exp,
        what .. ": growth substructure")
      assert(sameList(d.ivs, ivs), what .. ": IVs")
      assert(sameList(d.evs, m.evs), what .. ": EVs")
      assert(d.egg == m.egg and d.abilityNum == m.ability, what .. ": egg/ability bits")
      assert(d.nature == pid % 25 and d.name == m.name, what .. ": nature, nickname")
      assert(d.pokerusStrain == (m.pokerus >> 4) and d.pokerusDays == (m.pokerus & 15), what .. ": Pokerus")
      for i = 1, 4 do assert(d.moves[i] == m.moves[i] and d.pp[i] == m.pp[i], what .. ": move " .. i .. " and its PP") end
      assert(d.ppUps == m.ppUps and d.friendship == m.friendship, what .. ": PP Ups, friendship")
      assert(d.metLocation == m.metLocation and d.metLevel == k and d.metGame == k % 16 and d.ball == (k * 3) % 16
        and d.otFemale == (k % 2 == 1) and d.otName == m.otName, what .. ": origin")
      if isParty then
        assert(d.level == m.party.level and d.hpCurrent == m.party.hp and sameList(d.stats, m.party.stats), what .. ": party fields")
        assert((d.status == "par") == (k == 9), what .. ": status")
      else
        assert(d.stats == nil and d.level == nil, what .. ": no party fields in the PC layout")
      end
    end
    orders = orders + 1
    -- corrupted: one byte of the encrypted block, then the checksum itself
    for _, off in ipairs({ 32 + (k * 2) % 48, 28 }) do
      local saved = mem[AT + off]
      mem[AT + off] = (saved + 1) & 0xFF
      local bad = P.read(AT, true)
      assert(bad and bad.invalid, "order " .. ORDERS[k + 1] .. ": corrupted byte at +" .. off .. " detected")
      mem[AT + off] = saved
    end
  end
  -- every IV value in every position survives the 5-bit packing
  for v = 0, 31 do
    local ivs = { v, (v + 5) % 32, (v + 10) % 32, (v + 15) % 32, (v + 20) % 32, (v + 25) % 32 }
    poke(AT, encode({ pid = 1000 + v, otid = otid, name = "IV", species = 25, item = 0, exp = 0, ivs = ivs,
      evs = { 0, 0, 0, 0, 0, 0 }, egg = true, ability = 1, pokerus = 0 }))
    local d = P.read(AT, false)
    assert(sameList(d.ivs, ivs) and d.egg and d.abilityNum == 1, "IV value " .. v .. " with egg + ability bits set")
  end
  -- empty slot
  poke(AT, string.rep("\0", 100))
  assert(P.read(AT, true) == nil, "empty slot")
  for a = AT, AT + 99 do mem[a] = nil end
  print("OK: synthetic structs (" .. orders .. " substructure orders, IV packing, egg/ability bits, corruption, party + PC)")
end

------------------------------------------------------------------------
-- B. the real save: Lua decoder vs the Python reference (livelevels_sav.py)
------------------------------------------------------------------------
local profile = assert(detect.run(), "fixture must be FRLG+")
ctx.use(profile)
local storage = require("livelevels.gen3.storage")
local fixtureDir = arg[1]:match("^(.*)/") or "."
local expectedFile = io.open(fixtureDir .. "/expected.json")
local seenOrders = {}
local party = {}
if not expectedFile then
  print("SKIP: real save vs Python decoder (no expected.json: rebuild the fixture with `mise run fixture`)")
else
  local expected = D.decode(expectedFile:read("a"))
  expectedFile:close()
  local A = ctx.addr
  local count = ctx.r8(A.playerPartyCount)
  assert(count == #expected.party, "party count")
  local function compare(d, e, what)
    assert(d and not d.invalid, what .. ": decoded with a valid checksum")
    assert(d.pid == e.pid and d.species == e.species and d.nature == e.nature and d.egg == e.egg, what .. ": identity")
    assert(sameList(d.ivs, e.ivs) and sameList(d.evs, e.evs), what .. ": IVs/EVs")
    for i = 1, 4 do assert(d.moves[i] == e.moves[i] and d.pp[i] == e.pp[i], what .. ": move " .. i) end
    assert(d.ppUps == e.ppUps and d.friendship == e.friendship, what .. ": PP Ups, friendship")
    assert(d.otName == e.otName and d.metLocation == e.metLocation and d.metLevel == e.origin & 0x7F
      and d.metGame == (e.origin >> 7) & 15 and d.ball == (e.origin >> 11) & 15
      and d.otFemale == (e.origin >> 15 == 1), what .. ": origin")
    seenOrders[d.pid % 24] = true
  end
  for i = 1, count do
    local d = P.read(A.playerParty + (i - 1) * P.PARTY_SIZE, true)
    local e = expected.party[i]
    compare(d, e, "party slot " .. i)
    assert(d.level == e.level and sameList(d.stats, e.stats), "party slot " .. i .. ": level/stats")
    party[i] = d
  end
  local ptr = assert(storage.base(), "PC storage readable")
  local boxMons = 0
  for b = 0, 13 do
    for s = 0, 29 do
      local d, e = storage.mon(ptr, b, s), expected.boxes[b + 1][s + 1]
      if e == D.NULL then
        assert(d == nil, "box " .. (b + 1) .. " slot " .. (s + 1) .. ": empty")
      else
        compare(d, e, "box " .. (b + 1) .. " slot " .. (s + 1))
        boxMons = boxMons + 1
      end
    end
  end
  local n = 0
  for _ in pairs(seenOrders) do n = n + 1 end
  print(("OK: real save = Python reference (%d party + %d PC Pokemon; %d of 24 substructure orders seen)")
    :format(count, boxMons, n))
end

------------------------------------------------------------------------
-- C. stored party stats vs the Gen 3 formula
------------------------------------------------------------------------
-- The game stores stats at its last recalculation (level up, PC withdrawal,
-- vitamins); EVs gained since then are pending. So for every stat:
--   formula(EVs = 0) <= stored <= formula(current EVs)
-- (EV-lowering berries could break the upper bound: not in this save). Exact
-- equality is expected when nothing is pending. FRLG+'s Key System "IV/EV
-- Calculation" settings other than the default would break this (backlog).
do
  local rom = require("livelevels.gen3.rom")
  local SHEDINJA = 303
  local LABEL = { "HP", "Atk", "Def", "Spe", "SpA", "SpD" }
  local function natureMult(nature, i) -- stat index 2..6 = Atk Def Spe SpA SpD
    local up, down = nature // 5 + 2, nature % 5 + 2
    if up == down then return 100 end
    return i == up and 110 or i == down and 90 or 100
  end
  local function formula(sp, ivs, evs, level, nature)
    local base, out = rom.baseStats(sp), {}
    for i = 1, 6 do
      local core = (2 * base[i] + ivs[i] + evs[i] // 4) * level // 100
      if i == 1 then out[i] = sp == SHEDINJA and 1 or core + level + 10
      else out[i] = (core + 5) * natureMult(nature, i) // 100 end
    end
    return out
  end
  if #party == 0 then
    print("SKIP: stat formula check (no party from the reference)")
  else
    local exact, pending = 0, {}
    for slot, m in ipairs(party) do
      if not m.egg then
        local low = formula(m.species, m.ivs, { 0, 0, 0, 0, 0, 0 }, m.level, m.nature)
        local high = formula(m.species, m.ivs, m.evs, m.level, m.nature)
        local same = true
        for i = 1, 6 do
          assert(low[i] <= m.stats[i] and m.stats[i] <= high[i], ("party slot %d (pid %08x, species %d): %s stored %d outside %d..%d")
            :format(slot, m.pid, m.species, LABEL[i], m.stats[i], low[i], high[i]))
          if m.stats[i] ~= high[i] then
            same = false
            pending[#pending + 1] = ("slot %d %s %d -> %d"):format(slot, LABEL[i], m.stats[i], high[i])
          end
        end
        if same then exact = exact + 1 end
      end
    end
    print(("OK: stored stats match the Gen 3 formula (%d exact, %d pending EV point(s)%s)")
      :format(exact, #pending, #pending > 0 and ": " .. table.concat(pending, ", ") or ""))
  end
end
