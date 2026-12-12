-- Shared state: the active game profile and the memory readers.
-- Reads go through the global `emu` at call time, so tests can mock it.
local ctx = { profile = nil, addr = nil }

local romIdCache = nil

function ctx.use(profile)
  ctx.profile = profile
  ctx.addr = profile and profile.addr or nil
  romIdCache = nil -- a new detection: maybe another ROM
end

function ctx.r8(a) return emu:read8(a) end
function ctx.r16(a) return emu:read16(a) end
function ctx.r32(a) return emu:read32(a) end

-- n bytes from address a as a string (one call with mGBA's readRange)
function ctx.range(a, n)
  if emu.readRange then return emu:readRange(a, n) end
  local t = {}
  for i = 0, n - 1 do t[i + 1] = string.char(emu:read8(a + i)) end
  return table.concat(t)
end

-- 32-bit FNV-1a over a string, as 8 hex digits (word-wise: fast in Lua)
function ctx.hash(s)
  local h = 0x811C9DC5
  local words = #s // 4
  for i = 0, words - 1 do
    h = ((h ~ string.unpack("<I4", s, i * 4 + 1)) * 0x01000193) & 0xFFFFFFFF
  end
  for i = words * 4 + 1, #s do h = ((h ~ s:byte(i)) * 0x01000193) & 0xFFFFFFFF end
  return string.format("%08x", h)
end

-- Identity of the loaded ROM: its CRC32 (mGBA's emu:checksum()), as 8 hex
-- digits; without that API, a hash of the ROM header ("h" prefix).
function ctx.romId()
  if romIdCache then return romIdCache end
  local ok, crc = pcall(function() return emu:checksum() end)
  if ok and type(crc) == "string" and #crc == 4 then
    romIdCache = string.format("%02x%02x%02x%02x", crc:byte(1, 4))
  else
    romIdCache = "h" .. ctx.hash(ctx.range(0x08000000, 0xC0))
  end
  return romIdCache
end

return ctx
