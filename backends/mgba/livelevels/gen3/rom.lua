-- Gen 3 ROM tables: species data, names, abilities, evolutions, EXP.
-- Addresses come from the active profile (ctx.addr).
local ctx = require("livelevels.ctx")
local text = require("livelevels.gen3.text")

local R = {}

R.MAX_SPECIES = 440 -- internal species IDs go up to 411
R.NUM_ABILITIES = 78
R.SHEDINJA = 303 -- internal ID; its HP is always 1
R.EGG = 412 -- species slot of the egg graphics (icon)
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

-- 0 = always male, 254 = always female, 255 = genderless; otherwise a Pokemon
-- is female when (pid & 0xFF) < ratio
function R.genderRatio(sp) return ctx.r8(entry(sp) + 16) end

-- egg cycles to hatch (an egg's friendship byte counts them down, one per 256 steps)
function R.eggCycles(sp) return ctx.r8(entry(sp) + 17) end

-- the species' two egg groups (the same twice when it has one)
function R.eggGroups(sp)
  local e = entry(sp)
  return { ctx.r8(e + 20), ctx.r8(e + 21) }
end

-- National Pokedex number (nil for the unused "old Unown" slots 252-276 and
-- anything outside the table, e.g. the egg)
R.DEX_SPECIES = 411 -- the table covers internal species 1..411
R.NATIONAL_DEX_MAX = 386
function R.nationalDex(sp)
  if sp < 1 or sp > R.DEX_SPECIES then return nil end
  local n = ctx.r16(ctx.addr.nationalDex + (sp - 1) * 2)
  if n < 1 or n > R.NATIONAL_DEX_MAX then return nil end
  return n
end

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

-- Level-up moves: { {level, move}, ... } in the game's order (u16 entries
-- level << 9 | move, 0xFFFF at the end; gLevelUpLearnsets = u32 pointer per species).
local MAX_LEARNSET = 64
function R.learnset(sp)
  local out = {}
  if not R.validSpecies(sp) or not ctx.addr.levelUpLearnsets then return out end
  local ptr = ctx.r32(ctx.addr.levelUpLearnsets + sp * 4)
  if ptr < 0x08000000 or ptr >= 0x0A000000 then return out end
  for i = 0, MAX_LEARNSET - 1 do
    local v = ctx.r16(ptr + i * 2)
    if v == 0xFFFF then break end
    out[#out + 1] = { v >> 9, v & 0x1FF }
  end
  return out
end

-- Egg moves: { [species] = {move, ...} } (gEggMoves: u16 list, 20000 + species
-- before each species' moves, 0xFFFF at the end).
local EGG_MOVES_OFFSET, MAX_EGG_MOVE_ENTRIES = 20000, 4000
function R.eggMoves()
  local out, cur = {}, nil
  local base = ctx.addr.eggMoves
  if not base then return out end
  for i = 0, MAX_EGG_MOVE_ENTRIES - 1 do
    local v = ctx.r16(base + i * 2)
    if v == 0xFFFF then break end
    if v > EGG_MOVES_OFFSET then
      cur = {}
      out[v - EGG_MOVES_OFFSET] = cur
    elseif cur then
      cur[#cur + 1] = v
    end
  end
  return out
end

-- The moves of the TMs and HMs, in machine order (TM01 = 1): { move, ... }.
function R.machineMoves()
  local out, a = {}, ctx.addr
  if not a.machineMoves then return out end
  for i = 0, ctx.profile.machineCount - 1 do out[i + 1] = ctx.r16(a.machineMoves + i * 2) end
  return out
end

-- The machines a species can learn: { index, ... } (0 = TM01). FRLG+ keeps a
-- u8 list per species (0xFF at the end, a pointer per species); vanilla Gen 3
-- a 64-bit mask per species.
function R.machines(sp)
  local out, a = {}, ctx.addr
  if not R.validSpecies(sp) or not a.tmhmLearnsets then return out end
  local n = ctx.profile.machineCount
  if ctx.profile.tmhmFormat == "list" then
    local ptr = ctx.r32(a.tmhmLearnsets + sp * 4)
    if ptr < 0x08000000 or ptr >= 0x0A000000 then return out end
    for i = 0, n do
      local v = ctx.r8(ptr + i)
      if v == 0xFF or v >= n then break end
      out[#out + 1] = v
    end
  else
    local lo, hi = ctx.r32(a.tmhmLearnsets + sp * 8), ctx.r32(a.tmhmLearnsets + sp * 8 + 4)
    for i = 0, n - 1 do
      local w = i < 32 and lo or hi
      if (w >> (i % 32)) & 1 == 1 then out[#out + 1] = i end
    end
  end
  return out
end

-- The moves people teach (tutors): { move, ... }; the last ones are the profile's
-- extras, which the game keeps in its code.
function R.tutorMoves()
  local out, a = {}, ctx.addr
  if not a.tutorMoves then return out end
  for i = 0, ctx.profile.tutorCount - 1 do out[i + 1] = ctx.r16(a.tutorMoves + i * 2) end
  for _, e in ipairs(ctx.profile.tutorExtra or {}) do out[#out + 1] = e.move end
  return out
end

-- The tutor moves a species can learn: { index, ... } (0-based, in R.tutorMoves' order).
function R.tutors(sp)
  local out, a = {}, ctx.addr
  if not R.validSpecies(sp) or not a.tutorLearnsets then return out end
  local n, bytes = ctx.profile.tutorCount, ctx.profile.tutorBytes
  for i = 0, n - 1 do
    local word = ctx.r32(a.tutorLearnsets + sp * bytes + (i // 32) * 4)
    if (word >> (i % 32)) & 1 == 1 then out[#out + 1] = i end
  end
  for i, e in ipairs(ctx.profile.tutorExtra or {}) do
    if e.species == sp then out[#out + 1] = n + i - 1 end
  end
  return out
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

-- Party-menu icon of a species (first frame): { palette = 16 "#rrggbb" strings
-- (index 0 is transparent), pixels = 32x32 hex digits, one palette index per
-- pixel, row by row }. The ROM stores 4bpp 8x8 tiles, 4 tiles per row.
local HEX = "0123456789abcdef"
local function rgb(c) -- BGR555 -> "#rrggbb"
  local function ch(v) return (v << 3) | (v >> 2) end
  return string.format("#%02x%02x%02x", ch(c & 31), ch((c >> 5) & 31), ch((c >> 10) & 31))
end
local function romPtr(p) return p >= 0x08000000 and p < 0x0A000000 end

-- Item names: { [id] = name } for every item of gItems (44B entries, name
-- 14B @0, id u16 @14). Unused entries have id 0 ("????????"); the table ends
-- at the first entry that is neither.
local ITEM_SIZE, ITEM_NAME_SIZE, MAX_ITEMS = 44, 14, 1024
local UNUSED_ITEM = string.rep("?", 8)
function R.itemNames()
  local names, base = {}, ctx.addr.items
  for id = 1, MAX_ITEMS - 1 do
    local e = base + id * ITEM_SIZE
    local field, name = ctx.r16(e + 14), text.decode(e, ITEM_NAME_SIZE)
    if field == id then names[id] = name
    elseif not (field == 0 and name == UNUSED_ITEM) then break end
  end
  return names
end

-- Moves: { [id] = { name, type, power, accuracy, pp } } for IDs 1..moveCount-1
-- (gBattleMoves 12B entries; accuracy 0 = never misses, power 0 = no damage,
-- 1 = computed by the move, e.g. Hidden Power).
local MOVE_SIZE, MOVE_NAME_SIZE = 12, 13
function R.moves()
  local out = {}
  for id = 1, ctx.profile.moveCount - 1 do
    local e = ctx.addr.battleMoves + id * MOVE_SIZE
    out[id] = { name = text.decode(ctx.addr.moveNames + id * MOVE_NAME_SIZE, MOVE_NAME_SIZE),
      power = ctx.r8(e + 1), type = ctx.r8(e + 2), accuracy = ctx.r8(e + 3), pp = ctx.r8(e + 4) }
  end
  return out
end

-- A move's PP with `ups` PP Ups used (0-3): +20% of the base each (the game's
-- CalculatePPWithBonus); nil for an unknown move.
function R.maxPP(id, ups)
  if id <= 0 or id >= ctx.profile.moveCount then return nil end
  local base = ctx.r8(ctx.addr.battleMoves + id * MOVE_SIZE + 4)
  return base + base * ups // 5
end

-- Type effectiveness: { { attacker, defender, factor } } with factor 0, 0.5 or
-- 2 (pairs not listed: 1). The game's 0xFE marker (the Ghost immunities after
-- it are ignored under Foresight) is skipped.
function R.typeChart()
  local out, a = {}, ctx.addr.typeEffectiveness
  for _ = 1, 200 do
    local atk = ctx.r8(a)
    if atk == 0xFF then break end
    if atk ~= 0xFE then out[#out + 1] = { atk, ctx.r8(a + 1), ctx.r8(a + 2) / 10 } end
    a = a + 3
  end
  return out
end

-- Map section names (a Pokemon's met location): { [id] = name }. FRLG: a pointer per
-- section; Emerald: gRegionMapEntries (profile.mapNameStride, the pointer at mapNameOffset).
function R.locationNames()
  local out = {}
  local stride, at = ctx.profile.mapNameStride or 4, ctx.profile.mapNameOffset or 0
  for id = 0, ctx.profile.locationCount - 1 do
    local ptr = ctx.r32(ctx.addr.mapNames + id * stride + at)
    if romPtr(ptr) then out[id] = text.decode(ptr, 24) end
  end
  return out
end

-- Draws 4bpp 8x8 tiles (tilesWide x tilesHigh, row by row) with a palette:
-- { palette = 16 "#rrggbb", pixels = one hex digit per pixel, row by row }.
local function tiles(gfx, pal, tilesWide, tilesHigh)
  local palette = {}
  for i = 0, 15 do palette[i + 1] = rgb(ctx.r16(pal + i * 2)) end
  local rows = {}
  for y = 1, tilesHigh * 8 do rows[y] = {} end
  for t = 0, tilesWide * tilesHigh - 1 do
    local tx, ty = t % tilesWide, t // tilesWide
    for y = 0, 7 do
      local w, row = ctx.r32(gfx + t * 32 + y * 4), rows[ty * 8 + y + 1]
      for x = 0, 7 do
        local n = (w >> (4 * x)) & 15 -- low nibble = left pixel
        row[tx * 8 + x + 1] = HEX:sub(n + 1, n + 1)
      end
    end
  end
  for y = 1, tilesHigh * 8 do rows[y] = table.concat(rows[y]) end
  return { palette = palette, pixels = table.concat(rows) }
end

-- The mark the party menu draws over the icon of a Pokemon holding an item
-- (8x8; the second tile, the mail's, is not used).
function R.heldItemIcon()
  local a = ctx.addr
  if not a.heldItemIcon or not a.heldItemPal then return nil end
  return tiles(a.heldItemIcon, a.heldItemPal, 1, 1)
end

function R.icon(sp)
  if sp < 0 or sp >= R.MAX_SPECIES then return nil end
  local gfx = ctx.r32(ctx.addr.monIcons + sp * 4)
  local pal = ctx.r32(ctx.addr.monIconPals + ctx.r8(ctx.addr.monIconPalIdx + sp) * 8)
  if not romPtr(gfx) or not romPtr(pal) then return nil end
  return tiles(gfx, pal, 4, 4)
end

return R
