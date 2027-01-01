-- Builds the DTOs of docs/dev/README.md (v2): the snapshot (live data), the
-- catalog (static ROM data) and the PC boxes. Facts only, no analysis.
local ctx = require("livelevels.ctx")
local json = require("livelevels.json")
local pokemon = require("livelevels.gen3.pokemon")
local rom = require("livelevels.gen3.rom")
local battle = require("livelevels.gen3.battle")
local storage = require("livelevels.gen3.storage")
local text = require("livelevels.gen3.text")

local dto = {}

dto.VERSION = 2
-- The catalog's data version: raised whenever what the catalog holds or how it is read from
-- the ROM changes (a new field, a decoding fix), so a GUI keeping an older one fetches it again.
-- 1: everything up to the breeding data; 2: the full western character set (NIDORAN♀...).
dto.CATALOG_DATA = 3
local KEYS = { "hp", "atk", "def", "spe", "spa", "spd" }

local function stats6(a)
  local o = {}
  for i, k in ipairs(KEYS) do o[k] = a[i] end
  return o
end

-- Atk..SpD arrays (battle structs) -> object
local function stats5(a)
  local o = {}
  for i = 1, 5 do o[KEYS[i + 1]] = a[i] end
  return o
end

-- the known moves (empty slots left out): { id, pp, ppMax }
local function movesDto(ids, pp, ups)
  local out = json.array()
  for i = 1, 4 do
    local id = ids[i]
    if id ~= 0 then
      out[#out + 1] = { id = id, pp = pp[i], ppMax = rom.maxPP(id, (ups >> (2 * (i - 1))) & 3) or json.null }
    end
  end
  return out
end

local function monDto(m, slot)
  if m.invalid then return { slot = slot, invalid = true } end
  local sp = m.species
  local level = m.level or rom.levelFromExp(sp, m.exp)
  local g = rom.growthRate(sp)
  local known = level and g <= 5
  local d = {
    slot = slot,
    pid = m.pid,
    otId = m.otid,
    nickname = m.name,
    speciesId = sp,
    level = level or json.null,
    exp = {
      total = m.exp,
      levelStart = known and rom.expForLevel(g, level) or json.null,
      nextLevel = (known and level < 100) and rom.expForLevel(g, level + 1) or json.null,
    },
    natureId = m.nature,
    abilitySlot = m.abilityNum,
    ivs = stats6(m.ivs),
    evs = stats6(m.evs),
    pokerus = { strain = m.pokerusStrain, daysLeft = m.pokerusDays },
    isEgg = m.egg,
    -- an egg: the egg cycles left before it hatches
    friendship = m.friendship,
    heldItemId = m.heldItem,
    moves = movesDto(m.moves, m.pp, m.ppUps),
    origin = { otName = m.otName, otFemale = m.otFemale, metLocation = m.metLocation, metLevel = m.metLevel,
      game = m.metGame, ball = m.ball },
  }
  if m.stats then
    d.status = m.status or json.null
    d.sleepTurns = m.sleepTurns
    d.stats = stats6(m.stats)
    d.hp = { current = m.hpCurrent, max = m.stats[1] }
  end
  return d
end

local function readRaw(base, count)
  local raw = {}
  for i = 0, count - 1 do raw[#raw + 1] = pokemon.read(base + i * pokemon.PARTY_SIZE, true) end
  return raw
end
local function dtoList(raw)
  local list = json.array()
  for i, m in ipairs(raw) do list[i] = monDto(m, i) end
  return list
end
local function readParty(base, count)
  local raw = readRaw(base, count)
  return dtoList(raw), raw
end

-- During a battle the player's party keeps the order it had when the battle
-- started: the in-battle party menu reorders gPlayerParty while it is open
-- (the active Pokemon first) and puts it back when it closes; the cards
-- shouldn't shuffle meanwhile. A Pokemon that joins during the battle (a
-- catch) goes last. A read caught halfway through the reordering (a slot
-- that fails the checksum, or the same Pokemon twice) is ignored: the last
-- good one is used, for 2 reads at most. Not in a battle: the order as it is.
local inBattle = { order = nil, good = nil }
local function battleParty(base, count)
  local raw = readRaw(base, count)
  if not battle.inBattle() then
    inBattle.order, inBattle.good = nil, nil
    return raw
  end
  local byPid, broken = {}, false
  for _, m in ipairs(raw) do
    if m.invalid or byPid[m.pid] then broken = true else byPid[m.pid] = m end
  end
  if broken then -- (a slot that stays broken is a real problem: shown after 2 reads, ~1 s)
    inBattle.broken = (inBattle.broken or 0) + 1
    return inBattle.broken <= 2 and inBattle.good or raw
  end
  inBattle.broken = 0
  if not inBattle.order then
    inBattle.order = {}
    for i, m in ipairs(raw) do inBattle.order[i] = m.pid end
  end
  local out, used = {}, {}
  for _, pid in ipairs(inBattle.order) do
    if byPid[pid] then out[#out + 1] = byPid[pid]; used[pid] = true end
  end
  for _, m in ipairs(raw) do
    if not used[m.pid] then out[#out + 1] = m; inBattle.order[#inBattle.order + 1] = m.pid end
  end
  inBattle.good = out
  return out
end

-- catalog: every referenced species + its evolution chain, and their abilities
local function buildCatalog(speciesIds)
  local species, abilities = {}, {}
  local eggMoves = rom.eggMoves()
  local function add(sp)
    local key = tostring(sp)
    if species[key] or not rom.validSpecies(sp) then return end
    local evos = json.array()
    for _, e in ipairs(rom.evolutions(sp)) do
      evos[#evos + 1] = { method = e.method, param = e.param, target = e.target }
    end
    local ab = rom.abilityIds(sp)
    species[key] = {
      name = rom.speciesName(sp),
      baseStats = stats6(rom.baseStats(sp)),
      types = json.array(rom.types(sp)),
      growthRate = rom.growthRate(sp),
      genderRatio = rom.genderRatio(sp),
      nationalDex = rom.nationalDex(sp) or json.null,
      evYield = stats6(rom.evYield(sp)),
      abilities = json.array(ab),
      evolutions = evos,
      eggCycles = rom.eggCycles(sp),
      eggGroups = json.array(rom.eggGroups(sp)),
      learnset = json.array(rom.learnset(sp)),
      eggMoves = json.array(eggMoves[sp] or {}),
      machines = json.array(rom.machines(sp)),
      tutors = json.array(rom.tutors(sp)),
    }
    for _, id in ipairs(ab) do
      local name = rom.abilityName(id)
      if name then abilities[tostring(id)] = { name = name, description = rom.abilityDesc(id) } end
    end
    for _, e in ipairs(rom.evolutions(sp)) do add(e.target) end
  end
  for _, sp in ipairs(speciesIds) do add(sp) end
  local types = json.array()
  for id = 0, #rom.TYPE_NAMES do types[id + 1] = rom.TYPE_NAMES[id] end
  return { species = species, abilities = abilities, types = types, machines = json.array(rom.machineMoves()),
    tutors = json.array(rom.tutorMoves()) }
end

-- The Pokemon on the field, found by personality (not by party index: while
-- the in-battle party menu is open the game reorders gPlayerParty, the
-- active one first, and puts it back when the menu closes). The personality
-- also tells a stale gBattleMons apart: at the start of a battle the field
-- indexes are set a moment before gBattleMons, which still holds the last
-- battle's Pokemon (same species = a rematch); that side then isn't found
-- and the battle stays pending. Where the player has nobody on the field (the
-- Safari Zone…) only the opponent's side is waited for.
local function readBattle(partyRaw, enemyRaw)
  if not battle.inBattle() then return json.null end
  local s = battle.state()
  local active = json.array()
  local sides = s.nobody and 1 or 0
  for _, side in ipairs({ { "player", s.player, partyRaw }, { "opponent", s.opponent, enemyRaw } }) do
    local found = false
    for _, b in pairs(side[2]) do
      local bm = battle.mon(b)
      local slot, m
      for i = 1, 6 do
        local x = side[3][i]
        if x and not x.invalid and x.pid == bm.personality and x.species == bm.species then slot, m = i, x break end
      end
      if m then
        local stages = stats5(bm.stages)
        stages.acc, stages.eva = bm.acc, bm.eva
        active[#active + 1] = { side = side[1], position = b, slot = slot,
          hp = { current = bm.hp, max = bm.maxHP }, stats = stats5(bm.stats), stages = stages,
          status = bm.status or json.null, sleepTurns = bm.sleepTurns,
          moves = movesDto(bm.moves, bm.pp, bm.ppUps) }
        found = true
      end
    end
    if found then sides = sides + 1 end
  end
  table.sort(active, function(a, b) return a.position < b.position end)
  local safari = sides == 2 and battle.safari(ctx.r16(ctx.addr.battleMons + 0x58)) or nil
  if safari then
    for _, k in ipairs({ "balls", "catch", "catchBase", "flee", "angry", "eating" }) do safari[k] = safari[k] or json.null end
  end
  return { kind = s.kind, double = s.double, pending = sides < 2, active = active, safari = safari,
    trainer = s.kind == "trainer" and battle.trainer() or json.null }
end

-- Identity of the save (docs/dev/README.md: opaque to the GUI, unique within
-- game.family): the player's trainer ID (SaveBlock2 +0x0A, u32: TID + SID) as
-- 8 hex digits; nil before a game is loaded or started. Also the player's
-- name (SaveBlock2 +0, 7 characters + terminator) and the trainer ID the game
-- shows (the low 16 bits).
local function saveBlock2()
  local ptr = ctx.addr.saveBlock2Ptr and ctx.r32(ctx.addr.saveBlock2Ptr) or 0
  if ptr < 0x02000000 or ptr >= 0x02040000 then return nil end
  return ptr
end
local function saveId()
  local ptr = saveBlock2()
  if not ptr then return nil end
  local tid = ctx.r16(ptr + 0x0A) | (ctx.r16(ptr + 0x0C) << 16) -- 2-aligned only
  if tid == 0 then return nil end
  return string.format("%08x", tid)
end
local function saveInfo()
  local id = saveId()
  if not id then return json.null end
  local ptr = saveBlock2()
  -- (+8: the player's gender, 0 = boy, 1 = girl)
  return { id = id, playerName = text.decode(ptr, 8), playerFemale = ctx.r8(ptr + 8) == 1, trainerId = ctx.r16(ptr + 0x0A) }
end

-- The PC boxes in the snapshot: the current box and one hash per box (its
-- slots and name), so the GUI fetches /box/<n> only for the boxes that
-- changed. A box is hashed again only when its bytes change.
local boxRaw, boxHash = {}, {}
local function boxSummary()
  local ptr = storage.base()
  if not ptr then return json.null end
  local hashes = json.array()
  for n = 0, storage.BOX_COUNT - 1 do
    local raw = storage.raw(ptr, n)
    if raw ~= boxRaw[n] then boxRaw[n], boxHash[n] = raw, ctx.hash(raw) end
    hashes[n + 1] = boxHash[n]
  end
  return { current = storage.current(ptr), hashes = hashes }
end

-- The Day Cares (docs/dev/README.md `daycare`): only those with Pokemon. A Pokemon
-- there is kept as it was left: the game adds its steps to its EXP (1 per step,
-- up to the max level's) only when it is taken back, and levels it up then. It is
-- sent as it will be then (EXP, level), with `steps` and `levelLeft` (its level
-- when left: the fee is 100 + 100 per level gained).
local function daycareMon(addr, slot, dc)
  local m = pokemon.read(addr, false)
  if not m then return nil end
  if m.invalid then return monDto(m, slot) end
  local steps = ctx.r32(addr + dc.steps)
  local left = rom.levelFromExp(m.species, m.exp)
  local g = rom.growthRate(m.species)
  local then_ = {}
  for k, v in pairs(m) do then_[k] = v end
  if g <= 5 then then_.exp = math.max(m.exp, math.min(m.exp + steps, rom.expForLevel(g, 100))) end
  local d = monDto(then_, slot)
  d.steps = steps
  d.levelLeft = left or json.null
  return d
end
local function readDaycare()
  local dc = ctx.profile.daycare
  local sb1 = ctx.addr.saveBlock1Ptr and ctx.r32(ctx.addr.saveBlock1Ptr) or 0
  if not dc or sb1 < 0x02000000 or sb1 >= 0x02040000 then return json.null end
  local places = json.array()
  local function place(id, base, count, extra)
    local mons = json.array()
    for i = 0, count - 1 do
      local d = daycareMon(sb1 + base + i * dc.monSize, i + 1, dc)
      if d then mons[#mons + 1] = d end
    end
    if #mons == 0 then return end
    local p = { place = id, mons = mons }
    for k, v in pairs(extra or {}) do p[k] = v end
    places[#places + 1] = p
  end
  for _, pl in ipairs(dc.places) do
    local extra = nil
    if pl.eggPid then -- (a Day Care that breeds)
      local eggPid = ctx.r32(sb1 + pl.offset + pl.eggPid)
      extra = { eggReady = eggPid ~= 0, eggPid = eggPid ~= 0 and eggPid or json.null }
    end
    place(pl.id, pl.offset, pl.count, extra)
  end
  return places
end

-- The step counter of the eggs (0-255): every egg in the party loses a cycle
-- when it reaches 255 (one step later it starts again from 0).
local function eggSteps()
  local dc = ctx.profile.daycare
  local sb1 = ctx.addr.saveBlock1Ptr and ctx.r32(ctx.addr.saveBlock1Ptr) or 0
  if not dc or sb1 < 0x02000000 or sb1 >= 0x02040000 then return json.null end
  for _, pl in ipairs(dc.places) do
    if pl.eggSteps then return ctx.r8(sb1 + pl.offset + pl.eggSteps) end
  end
  return json.null
end

-- exposed for tests/tools: catalog of the given species (+ evolution chains)
dto.catalog = buildCatalog

-- The whole catalog of the loaded ROM (every species 1..411, the abilities
-- they use, the item names), built once per ROM: a table (logs) and its JSON (`/catalog`).
local full = { romId = nil, tbl = nil, text = nil }
local function fullCatalog()
  local id = ctx.romId()
  if full.romId ~= id then
    local ids = {}
    for sp = 1, rom.DEX_SPECIES do ids[#ids + 1] = sp end
    local c = buildCatalog(ids)
    full.romId, full.tbl = id, c
    c.items = {}
    for itemId, name in pairs(rom.itemNames()) do c.items[tostring(itemId)] = name end
    c.moves = {}
    for moveId, mv in pairs(rom.moves()) do c.moves[tostring(moveId)] = mv end
    c.typeChart = json.array()
    for i, e in ipairs(rom.typeChart()) do c.typeChart[i] = json.array(e) end
    c.locations = {}
    for loc, name in pairs(rom.locationNames()) do c.locations[tostring(loc)] = name end
    -- total EXP at Lv.100 per growth rate (index = a species' growthRate)
    c.expMax = json.array()
    for g = 0, 5 do c.expMax[g + 1] = rom.expForLevel(g, 100) end
    full.text = json.encode({ v = dto.VERSION, dataVersion = dto.CATALOG_DATA, romId = id, species = c.species, abilities = c.abilities, types = c.types,
      machines = c.machines, tutors = c.tutors, items = c.items, moves = c.moves, typeChart = c.typeChart, locations = c.locations, expMax = c.expMax })
  end
  return full
end
function dto.fullCatalog() return fullCatalog().tbl end
function dto.catalogBody() return fullCatalog().text end

-- `/box/<n>` (n 0-based): the box's name, hash and Pokemon; nil if there is no
-- such box or the PC data isn't readable.
function dto.box(n)
  n = tonumber(n)
  if math.type(n) ~= "integer" or n < 0 or n >= storage.BOX_COUNT then return nil end
  local ptr = storage.base()
  if not ptr then return nil end
  local mons = json.array()
  for i = 0, storage.BOX_SLOTS - 1 do
    local m = storage.mon(ptr, n, i)
    if m then mons[#mons + 1] = monDto(m, i + 1) end
  end
  return json.encode({ v = dto.VERSION, romId = ctx.romId(), save = saveId() or json.null, index = n,
    name = storage.name(ptr, n), hash = ctx.hash(storage.raw(ptr, n)), mons = mons })
end

-- env: { backend = {...}, gameCode = string|nil, state = "ok"|"no-game"|..., message = string|nil }
-- Returns the snapshot without seq/time (the caller adds them when publishing).
function dto.build(env)
  local snap = {
    type = "snapshot",
    v = dto.VERSION,
    backend = env.backend,
    status = { state = env.state, message = env.message or json.null },
  }
  local p = ctx.profile
  -- FRLG's Quest Log replays the last session's scenes when a save is loaded:
  -- meanwhile the game puts fake party/PC data in RAM (pokefirered
  -- QL_ResetPartyAndPC: Pokemon deleted, placeholder Rattata added) and
  -- reloads the real save at the end. Nothing of it is real: state "replay".
  if env.state == "ok" and p and p.addr.questLogState then
    local ql = ctx.r8(p.addr.questLogState)
    if ql == 2 or ql == 3 then
      snap.status = { state = "replay", message = json.null }
      snap.game = { code = env.gameCode or p.gameCode }
      return snap
    end
  end
  if env.state ~= "ok" or not p then
    snap.game = { code = env.gameCode or json.null }
    return snap
  end
  snap.game = {
    code = env.gameCode or p.gameCode,
    romId = ctx.romId(),
    profile = p.id,
    family = p.family,
    name = p.name,
    generation = p.generation,
    language = p.language,
    rules = {
      ivMax = p.rules.ivMax, evCapStat = p.rules.evCapStat, evCapTotal = p.rules.evCapTotal,
      maxLevel = p.rules.maxLevel, physicalSpecial = p.rules.physicalSpecial,
      natureBoost = json.array({ p.rules.natureBoost[1], p.rules.natureBoost[2] }),
      hatchAbilities = p.rules.hatchAbilities or false,
      timeEvolutions = p.rules.timeEvolutions or json.null,
    },
    settings = { ivCalc = json.null, evCalc = json.null },
  }
  local A = ctx.addr
  local count = ctx.r8(A.playerPartyCount)
  if count > 6 then
    snap.status = { state = "error", message = "invalid party count " .. count }
    return snap
  end
  local partyRaw = battleParty(A.playerParty, count)
  local party = dtoList(partyRaw)
  local enemy, enemyRaw = readParty(A.enemyParty, 6)
  snap.party = party
  snap.opponent = { lastBattle = not battle.inBattle(), party = enemy }
  snap.battle = readBattle(partyRaw, enemyRaw)
  snap.save = saveInfo()
  snap.boxes = boxSummary()
  snap.daycare = readDaycare()
  snap.eggSteps = eggSteps()
  return snap
end

-- Icon of a species (`/icon/<id>`, docs/dev/README.md); id "egg" = the egg icon.
-- Returns the JSON body, or nil if there is no such icon.
function dto.icon(id)
  if id == "item" then -- the held-item mark (8x8)
    local icon = rom.heldItemIcon()
    return icon and json.encode({ width = 8, height = 8, palette = icon.palette, pixels = icon.pixels })
  end
  local sp = id == "egg" and rom.EGG or tonumber(id)
  if math.type(sp) ~= "integer" then return nil end
  local icon = rom.icon(sp)
  if not icon then return nil end
  return json.encode({ width = 32, height = 32, palette = icon.palette, pixels = icon.pixels })
end

return dto
