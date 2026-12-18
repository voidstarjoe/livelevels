-- PC storage (PokemonStorage): u8 currentBox at +0, then 14 boxes x 30
-- BoxPokemon (80B each) from +4, then the box names (14 x 9B). The struct
-- moves in EWRAM (gPokemonStoragePtr points to it).
local ctx = require("livelevels.ctx")
local text = require("livelevels.gen3.text")
local pokemon = require("livelevels.gen3.pokemon")

local S = {}

S.BOX_COUNT, S.BOX_SLOTS = 14, 30
local BOX_BYTES = S.BOX_SLOTS * 80
local NAMES = 4 + S.BOX_COUNT * BOX_BYTES -- 0x8344
local NAME_LEN = 9

-- base address of the struct, or nil while it isn't readable
function S.base()
  local ptr = ctx.r32(ctx.addr.pokemonStoragePtr)
  if ptr < 0x02000000 or ptr >= 0x02040000 then return nil end
  if ctx.r8(ptr) >= S.BOX_COUNT then return nil end
  return ptr
end

function S.current(ptr) return ctx.r8(ptr) end

-- the raw bytes of box n (0-based): its 30 slots and its name
function S.raw(ptr, n)
  return ctx.range(ptr + 4 + n * BOX_BYTES, BOX_BYTES) .. ctx.range(ptr + NAMES + n * NAME_LEN, NAME_LEN)
end

function S.name(ptr, n) return text.decode(ptr + NAMES + n * NAME_LEN, NAME_LEN) end

-- slot i (0-based) of box n: decoded Pokemon, or nil if empty
function S.mon(ptr, n, i) return pokemon.read(ptr + 4 + (n * S.BOX_SLOTS + i) * 80, false) end

return S
