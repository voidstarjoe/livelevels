-- Gen 3 battle state: who is on the field, battle type, BattlePokemon structs.
local ctx = require("livelevels.ctx")
local pokemon = require("livelevels.gen3.pokemon")
local text = require("livelevels.gen3.text")

local B = {}

local BATTLE_MON_SIZE = 0x58 -- struct BattlePokemon

function B.inBattle() return (ctx.r8(ctx.addr.gMainInBattle) & 2) ~= 0 end

-- { kind = "wild"|"trainer", double = bool, nobody = bool (no Pokemon of the player's on the
-- field: the Safari Zone…), player = {slot -> battler}, opponent = {...} }
-- Slots are 1-based party positions; battlers 0/2 are the player's, 1/3 the opponent's.
function B.state()
  local a = ctx.addr
  local flags = ctx.r32(a.battleTypeFlags)
  local n = ctx.r8(a.battlersCount)
  if n ~= 2 and n ~= 4 then n = 2 end
  local s = { kind = (flags & 8) ~= 0 and "trainer" or "wild", double = (flags & 1) ~= 0,
    nobody = (flags & ctx.profile.nobodyFlags) ~= 0, player = {}, opponent = {} }
  for b = 0, n - 1 do
    local slot = ctx.r16(a.battlerPartyIdx + b * 2) + 1
    if b % 2 == 0 then if not s.nobody then s.player[slot] = b end else s.opponent[slot] = b end
  end
  return s
end

-- A battle of the Safari Zone (bit 7): { balls, catch, catchBase, flee, angry, eating } (docs/dev/
-- README.md); empty where the profile doesn't say where they are. nil: another battle.
function B.safari(foeSpecies)
  local a, p = ctx.addr, ctx.profile
  if ctx.r32(a.battleTypeFlags) & 0x80 == 0 then return nil end
  local s = a.battleStructPtr and ctx.r32(a.battleStructPtr) or 0
  if s < 0x02000000 or s >= 0x02040000 - 0x200 then return {} end
  s = s + p.safariBytes
  return { balls = ctx.r8(a.safariBalls), angry = ctx.r8(s), eating = ctx.r8(s + 1), flee = ctx.r8(s + 2),
    catch = ctx.r8(s + 3), catchBase = ctx.r8(a.baseStats + foeSpecies * 28 + 8) * 100 // 1275 }
end

-- Battle copy of a Pokemon on the field. Stats/stages arrays are in the order
-- Atk Def Spe SpA SpD (index 1..5); stages are -6..+6. Acc/Eva separately.
function B.mon(battler)
  local bm = ctx.addr.battleMons + battler * BATTLE_MON_SIZE
  local m = { species = ctx.r16(bm), hp = ctx.r16(bm + 40), maxHP = ctx.r16(bm + 44),
    personality = ctx.r32(bm + 0x48), stats = {}, stages = {} }
  for i = 1, 5 do
    m.stats[i] = ctx.r16(bm + 2 * i)
    m.stages[i] = ctx.r8(bm + 24 + i) - 6 -- s8 statStages[8] at +24, 6 = neutral; [0] is HP (unused)
  end
  m.acc, m.eva = ctx.r8(bm + 30) - 6, ctx.r8(bm + 31) - 6
  m.status, m.sleepTurns = pokemon.status(ctx.r32(bm + 0x4C)) -- status1
  -- the moves as they are in the battle (Transform, Mimic… change them there
  -- only): u16 moves[4] @0x0C, u8 pp[4] @0x24, ppBonuses @0x3B (checked in the
  -- game: PP spent show here and, at once, in the party struct too)
  m.moves, m.pp, m.ppUps = {}, {}, ctx.r8(bm + 0x3B)
  for i = 1, 4 do
    m.moves[i] = ctx.r16(bm + 0x0C + 2 * (i - 1))
    m.pp[i] = ctx.r8(bm + 0x24 + i - 1)
  end
  return m
end

-- The trainer of a trainer battle: { id, classId, className, name }. Rivals
-- are named by the player: their name comes from the save, not the ROM table.
local TRAINER_SIZE, CLASS_NAME_SIZE = 40, 13
function B.trainer()
  local a, p = ctx.addr, ctx.profile
  local id = ctx.r16(a.trainerOpponentA)
  local e = a.trainers + id * TRAINER_SIZE
  local class = ctx.r8(e + 1)
  local name = text.decode(e + 4, 12)
  if p.rivalClasses and p.rivalClasses[class] then
    local sb1 = ctx.r32(a.saveBlock1Ptr)
    if sb1 >= 0x02000000 and sb1 < 0x02040000 then name = text.decode(sb1 + p.rivalNameOffset, 8) end
  end
  return { id = id, classId = class, className = text.decode(a.trainerClassNames + class * CLASS_NAME_SIZE, CLASS_NAME_SIZE),
    name = name }
end

-- Gen 3 gStatStageRatios, stage -6..+6
local STAGE_RATIO = { { 10, 40 }, { 10, 35 }, { 10, 30 }, { 10, 25 }, { 10, 20 }, { 10, 15 },
  { 10, 10 }, { 15, 10 }, { 20, 10 }, { 25, 10 }, { 30, 10 }, { 35, 10 }, { 40, 10 } }

function B.applyStage(stat, stage)
  local r = STAGE_RATIO[math.max(-6, math.min(6, stage)) + 7]
  return stat * r[1] // r[2]
end

return B
