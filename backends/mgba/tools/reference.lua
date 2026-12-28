-- What this backend sends for given memory images: the reference the RetroArch backend's
-- engine is compared with (backends/retroarch/internal/gen3/parity_test.go). From backends/mgba:
--   lua tools/reference.lua <rom.gba> <crc32> <out.json> <ram>...
-- A RAM image is EWRAM (256 KB) followed by IWRAM (32 KB); they are read in order, as moments
-- of the same game.
package.path = "./?.lua;" .. package.path
local function readFile(path) local f = assert(io.open(path, "rb")); local s = f:read("a"); f:close(); return s end
local rom, crc, ram = readFile(arg[1]), arg[2], ""

local function num(fmt, size, a)
  if a >= 0x08000000 and a + size <= 0x08000000 + #rom then return (string.unpack(fmt, rom, a - 0x08000000 + 1)) end
  if a >= 0x02000000 and a + size <= 0x02040000 then return (string.unpack(fmt, ram, a - 0x02000000 + 1)) end
  if a >= 0x03000000 and a + size <= 0x03008000 then return (string.unpack(fmt, ram, a - 0x03000000 + 0x40000 + 1)) end
  return 0
end
emu = {
  read8 = function(_, a) return num("<I1", 1, a) end,
  read16 = function(_, a) return num("<I2", 2, a) end,
  read32 = function(_, a) return num("<I4", 4, a) end,
  getGameCode = function() return "AGB-" .. rom:sub(0xAD, 0xB0) end,
  checksum = function() return (crc:gsub("%x%x", function(h) return string.char(tonumber(h, 16)) end)) end,
}
local ctx = require("livelevels.ctx")
local dto = require("livelevels.dto")
local json = require("livelevels.json")
local profile = assert(require("livelevels.detect").run())
ctx.use(profile)

local out = assert(io.open(arg[3], "w"))
out:write('{"catalog":', dto.catalogBody(), ',"icons":{')
local names = { "egg", "item" }
for sp = 0, 441 do names[#names + 1] = tostring(sp) end
for i, name in ipairs(names) do
  out:write(i > 1 and "," or "", '"', name, '":', dto.icon(name) or "null")
end
out:write('},"moments":[')
for i = 4, #arg do
  ram = readFile(arg[i])
  local snap = dto.build({ backend = json.null, gameCode = emu:getGameCode(), state = "ok" })
  out:write(i > 4 and "," or "", '{"snapshot":', json.encode(snap), ',"boxes":[')
  for n = 0, snap.boxes and snap.boxes ~= json.null and 13 or -1 do out:write(n > 0 and "," or "", dto.box(n)) end
  out:write("]}")
end
out:write("]}\n")
out:close()
