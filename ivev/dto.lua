-- Builds the snapshot DTO of docs/contract.md (v1): facts only, no analysis.
local ctx = require("ivev.ctx")
local json = require("ivev.json")
local pokemon = require("ivev.gen3.pokemon")
local rom = require("ivev.gen3.rom")
local battle = require("ivev.gen3.battle")

local dto = {}

dto.VERSION = 1
local KEYS = { "hp", "atk", "def", "spe", "spa", "spd" }
local BOX_COUNT, BOX_SLOTS = 14, 30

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
    heldItemId = m.heldItem,
  }
  if m.stats then
    d.status = m.status or json.null
    d.sleepTurns = m.sleepTurns
    d.stats = stats6(m.stats)
    d.hp = { current = m.hpCurrent, max = m.stats[1] }
  end
  return d
end

local function readParty(base, count)
  local list, raw = json.array(), {}
  for i = 0, count - 1 do
    local m = pokemon.read(base + i * pokemon.PARTY_SIZE, true)
    if m then
      list[#list + 1] = monDto(m, i + 1)
      raw[i + 1] = m
    end
  end
  return list, raw
end

-- catalog: every referenced species + its evolution chain, and their abilities
local function buildCatalog(speciesIds)
  local species, abilities = {}, {}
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
  return { species = species, abilities = abilities, types = types }
end

local function readBattle(partyRaw, enemyRaw)
  if not battle.inBattle() then return json.null end
  local s = battle.state()
  local active = json.array()
  local sides = 0
  for _, side in ipairs({ { "player", s.player, partyRaw }, { "opponent", s.opponent, enemyRaw } }) do
    local found = false
    for slot, b in pairs(side[2]) do
      local m = side[3][slot]
      local bm = battle.mon(b)
      if m and not m.invalid and bm.species == m.species then
        local stages = stats5(bm.stages)
        stages.acc, stages.eva = bm.acc, bm.eva
        active[#active + 1] = { side = side[1], position = b, slot = slot,
          hp = { current = bm.hp, max = bm.maxHP }, stats = stats5(bm.stats), stages = stages,
          status = bm.status or json.null, sleepTurns = bm.sleepTurns }
        found = true
      end
    end
    if found then sides = sides + 1 end
  end
  table.sort(active, function(a, b) return a.position < b.position end)
  return { kind = s.kind, double = s.double, pending = sides < 2, active = active,
    trainer = s.kind == "trainer" and battle.trainer() or json.null }
end

local function readBox()
  local ptr = ctx.r32(ctx.addr.pokemonStoragePtr)
  if ptr < 0x02000000 or ptr >= 0x02040000 then return json.null end
  local box = ctx.r8(ptr)
  if box >= BOX_COUNT then return json.null end
  local mons = json.array()
  for i = 0, BOX_SLOTS - 1 do
    local m = pokemon.read(ptr + 4 + (box * BOX_SLOTS + i) * pokemon.BOX_MON_SIZE, false)
    if m then mons[#mons + 1] = monDto(m, i + 1) end
  end
  return { index = box, mons = mons }
end

-- exposed for tests/tools: catalog of the given species (+ evolution chains)
dto.catalog = buildCatalog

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
  if env.state ~= "ok" or not p then
    snap.game = { code = env.gameCode or json.null }
    return snap
  end
  snap.game = {
    code = env.gameCode or p.gameCode,
    profile = p.id,
    name = p.name,
    generation = p.generation,
    language = p.language,
    rules = {
      ivMax = p.rules.ivMax, evCapStat = p.rules.evCapStat, evCapTotal = p.rules.evCapTotal,
      maxLevel = p.rules.maxLevel, physicalSpecial = p.rules.physicalSpecial,
      natureBoost = json.array({ p.rules.natureBoost[1], p.rules.natureBoost[2] }),
    },
    settings = { ivCalc = json.null, evCalc = json.null },
  }
  local A = ctx.addr
  local count = ctx.r8(A.playerPartyCount)
  if count > 6 then
    snap.status = { state = "error", message = "invalid party count " .. count }
    return snap
  end
  local party, partyRaw = readParty(A.playerParty, count)
  local enemy, enemyRaw = readParty(A.enemyParty, 6)
  snap.party = party
  snap.opponent = { lastBattle = not battle.inBattle(), party = enemy }
  snap.battle = readBattle(partyRaw, enemyRaw)
  snap.box = readBox()

  local ids = {}
  for _, list in ipairs({ party, enemy, snap.box ~= json.null and snap.box.mons or {} }) do
    for _, m in ipairs(list) do if m.speciesId then ids[#ids + 1] = m.speciesId end end
  end
  snap.catalog = buildCatalog(ids)
  return snap
end

-- Icon of a species (`/icon/<id>`, docs/contract.md); id "egg" = the egg icon.
-- Returns the JSON body, or nil if there is no such icon.
function dto.icon(id)
  local sp = id == "egg" and rom.EGG or tonumber(id)
  if math.type(sp) ~= "integer" then return nil end
  local icon = rom.icon(sp)
  if not icon then return nil end
  return json.encode({ width = 32, height = 32, palette = icon.palette, pixels = icon.pixels })
end

return dto
