-- Gen 3 Pokemon structs (BoxPokemon 80B, Pokemon 100B): decryption and decoding.
-- Shared by every Gen 3 game (RSE, FRLG and their hacks).
local ctx = require("livelevels.ctx")
local text = require("livelevels.gen3.text")

local P = {}

P.PARTY_SIZE = 100
P.BOX_MON_SIZE = 80

-- order of the 4 substructures, by pid % 24
local ORDERS = { "GAEM", "GAME", "GEAM", "GEMA", "GMAE", "GMEA", "AGEM", "AGME",
  "AEGM", "AEMG", "AMGE", "AMEG", "EGAM", "EGMA", "EAGM", "EAMG",
  "EMGA", "EMAG", "MGAE", "MGEA", "MAGE", "MAEG", "MEGA", "MEAG" }

-- Returns a table, nil for an empty slot, or {invalid=true} on bad checksum.
-- Per-stat arrays are in memory order HP Atk Def Spe SpA SpD.
-- Non-volatile status (STATUS1 u32: bits 0-2 sleep turns, 3 poison, 4 burn,
-- 5 freeze, 6 paralysis, 7 bad poison) -> "slp"|"psn"|"brn"|"frz"|"par"|"tox"
-- or nil, plus the sleep turns left.
function P.status(v)
  local sleep = v & 7
  if sleep > 0 then return "slp", sleep end
  if v & 0x80 ~= 0 then return "tox", 0 end
  if v & 0x08 ~= 0 then return "psn", 0 end
  if v & 0x10 ~= 0 then return "brn", 0 end
  if v & 0x20 ~= 0 then return "frz", 0 end
  if v & 0x40 ~= 0 then return "par", 0 end
  return nil, 0
end

function P.read(addr, isParty)
  local r8, r16, r32 = ctx.r8, ctx.r16, ctx.r32
  local pid, otid = r32(addr), r32(addr + 4)
  if pid == 0 and otid == 0 then return nil end
  local key = pid ~ otid

  -- decrypt the 48-byte substructure block into 12 words
  local words, sum = {}, 0
  for i = 0, 11 do
    local w = r32(addr + 32 + i * 4) ~ key
    words[i] = w
    sum = sum + (w & 0xFFFF) + (w >> 16)
  end
  if (sum & 0xFFFF) ~= r16(addr + 28) then return { invalid = true } end

  local order = ORDERS[pid % 24 + 1]
  local base = {}
  for i = 1, 4 do base[order:sub(i, i)] = (i - 1) * 3 end -- word index of each substruct
  local G, A, E, M = base.G, base.A, base.E, base.M

  local species = words[G] & 0xFFFF
  if species == 0 then return nil end

  local e0, e1 = words[E], words[E + 1]
  local evs = { e0 & 0xFF, (e0 >> 8) & 0xFF, (e0 >> 16) & 0xFF, (e0 >> 24) & 0xFF,
    e1 & 0xFF, (e1 >> 8) & 0xFF }
  local ivw = words[M + 1]
  local ivs = {}
  for i = 0, 5 do ivs[i + 1] = (ivw >> (5 * i)) & 31 end
  local pkrs = words[M] & 0xFF
  -- attacks: 4 move IDs (u16), then their PP (u8); PP Ups used: 2 bits per move
  local moves, pp, ppUps = {}, {}, words[G + 2] & 0xFF
  for i = 0, 3 do
    moves[i + 1] = (words[A + (i >> 1)] >> (16 * (i & 1))) & 0xFFFF
    pp[i + 1] = (words[A + 2] >> (8 * i)) & 0xFF
  end
  -- origin: u16 met level (7 bits), game (4), ball (4), OT gender (1)
  local origin = words[M] >> 16

  local mon = {
    pid = pid,
    otid = otid,
    name = text.decode(addr + 8, 10),
    nature = pid % 25,
    ivs = ivs,
    evs = evs,
    egg = ((ivw >> 30) & 1) == 1,
    species = species,
    heldItem = words[G] >> 16,
    exp = words[G + 1],
    abilityNum = (ivw >> 31) & 1, -- which of the species' two abilities
    -- Pokerus byte: high nibble = strain, low nibble = days left (0 = cured)
    pokerusStrain = pkrs >> 4,
    pokerusDays = pkrs & 0x0F,
    pokerus = (pkrs & 0x0F) ~= 0,
    pokerusCured = (pkrs & 0xF0) ~= 0 and (pkrs & 0x0F) == 0,
    moves = moves,
    pp = pp,
    ppUps = ppUps,
    friendship = (words[G + 2] >> 8) & 0xFF, -- an egg: the egg cycles left before it hatches
    otName = text.decode(addr + 20, 7),
    metLocation = (words[M] >> 8) & 0xFF,
    metLevel = origin & 0x7F, -- 0 = hatched from an egg
    metGame = (origin >> 7) & 0x0F,
    ball = (origin >> 11) & 0x0F,
    otFemale = (origin >> 15) == 1,
  }
  if isParty then
    mon.status, mon.sleepTurns = P.status(r32(addr + 80))
    mon.level = r8(addr + 84)
    mon.hpCurrent = r16(addr + 86)
    mon.stats = {}
    for i = 0, 5 do mon.stats[i + 1] = r16(addr + 88 + i * 2) end
  end
  return mon
end

return P
