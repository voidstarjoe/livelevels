-- Gen 3 ROM tables: species data, names, abilities, evolutions, EXP.
-- Addresses come from the active profile (ctx.addr).
local ctx = require("ivev.ctx")
local text = require("ivev.gen3.text")

local R = {}

R.MAX_SPECIES = 440 -- internal species IDs go up to 411
R.NUM_ABILITIES = 78
R.SHEDINJA = 303 -- internal ID; its HP is always 1
-- Gen 3 type names by ID (9 = the unused "???" type)
R.TYPE_NAMES = { [0] = "Normal", "Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost",
  "Steel", "???", "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark" }

local BASE_STATS_SIZE = 28
local SPECIES_NAME_SIZE = 11
local ABILITY_NAME_SIZE = 13
local EVO_ENTRY_SIZE, EVOS_PER_SPECIES = 8, 5 -- {u16 method, u16 param, u16 target, u16 pad}

function R.validSpecies(sp) return sp > 0 and sp < R.MAX_SPECIES end

local function entry(sp) return ctx.addr.baseStats + sp * BASE_STATS_SIZE end

-- base stats in memory order HP Atk Def Spe SpA SpD
function R.baseStats(sp)
  if not R.validSpecies(sp) then return nil end
  local e, b = entry(sp), {}
  for i = 0, 5 do b[i + 1] = ctx.r8(e + i) end
  return b
end

-- 1 or 2 type IDs
function R.types(sp)
  local e = entry(sp)
  local t1, t2 = ctx.r8(e + 6), ctx.r8(e + 7)
  return t1 == t2 and { t1 } or { t1, t2 }
end

function R.growthRate(sp) return ctx.r8(entry(sp) + 19) end

-- EVs given when knocked out: u16 bitfield at +10, 2 bits per stat (HP Atk Def Spe SpA SpD)
function R.evYield(sp)
  local bits, y = ctx.r16(entry(sp) + 10), {}
  for i = 0, 5 do y[i + 1] = (bits >> (2 * i)) & 3 end
  return y
end

-- the species' two ability IDs (0 = none)
function R.abilityIds(sp)
  local e = entry(sp)
  return { ctx.r8(e + 22), ctx.r8(e + 23) }
end

-- ability ID of a Pokemon: abilityNum picks one, falling back to the first if the second is empty
function R.abilityOf(sp, abilityNum)
  if not R.validSpecies(sp) then return 0 end
  local ids = R.abilityIds(sp)
  if abilityNum == 1 and ids[2] ~= 0 then return ids[2] end
  return ids[1]
end

function R.abilityName(id)
  if id <= 0 or id >= R.NUM_ABILITIES then return nil end
  return text.decode(ctx.addr.abilityNames + id * ABILITY_NAME_SIZE, ABILITY_NAME_SIZE)
end

function R.abilityDesc(id)
  if id <= 0 or id >= R.NUM_ABILITIES then return nil end
  local ptr = ctx.r32(ctx.addr.abilityDescs + id * 4)
  return (ptr >= 0x08000000 and ptr < 0x0A000000) and text.decode(ptr, 60) or ""
end

function R.speciesName(sp)
  return text.decode(ctx.addr.speciesNames + sp * SPECIES_NAME_SIZE, SPECIES_NAME_SIZE)
end

-- evolutions as { method, param, target } (method numbers as in the game)
function R.evolutions(sp)
  local out = {}
  if not R.validSpecies(sp) then return out end
  for k = 0, EVOS_PER_SPECIES - 1 do
    local e = ctx.addr.evolutions + (sp * EVOS_PER_SPECIES + k) * EVO_ENTRY_SIZE
    local method, param, target = ctx.r16(e), ctx.r16(e + 2), ctx.r16(e + 4)
    if method ~= 0 and R.validSpecies(target) then
      out[#out + 1] = { method = method, param = param, target = target }
    end
  end
  return out
end

-- Follows the evolution chain while it is linear. Returns the final species
-- and whether the chain branches (e.g. Eevee), in which case it stops there.
function R.finalForm(sp)
  for _ = 1, 3 do
    local targets, n = {}, 0
    for _, e in ipairs(R.evolutions(sp)) do
      if not targets[e.target] then targets[e.target] = true; n = n + 1 end
    end
    if n == 0 then return sp, false end
    if n > 1 then return sp, true end
    sp = next(targets)
  end
  return sp, false
end

-- EXP needed to reach `level` for a growth rate (0-5)
function R.expForLevel(growth, level)
  return ctx.r32(ctx.addr.expTables + (growth * 101 + level) * 4)
end

-- level reached with `exp` (for box Pokemon, which don't store their level)
function R.levelFromExp(sp, exp)
  local g = R.growthRate(sp)
  if g > 5 then return nil end
  local lv = 1
  while lv < 100 and R.expForLevel(g, lv + 1) <= exp do lv = lv + 1 end
  return lv
end

return R
