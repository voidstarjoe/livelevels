-- Preview data from the test fixture (personal: written to the output folder,
-- never to the repo): snapshot, catalog, the 14 boxes, icons.
-- Run from backends/mgba: lua ../../tools/preview/dump.lua tests/fixtures/ram.lua OUT
package.path = "./?.lua;./tests/?.lua;" .. package.path
local regions = dofile(arg[1])
local out = arg[2]
local function byteAt(a)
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
LIVELEVELS_TEST = true
local M = dofile("livelevels.lua")
local ctx = require("livelevels.ctx")
local detect = require("livelevels.detect")
ctx.use(detect.run())
local json, dto = M.json, M.dto
local snap = dto.build({ backend = { name = "livelevels-mgba", version = "preview" }, gameCode = "AGB-BPRE", state = "ok" })
local function write(name, text) local f = assert(io.open(out .. "/" .. name, "w")); f:write(text); f:close() end
write("snap.json", json.encode(snap))
write("catalog.json", dto.catalogBody())
local boxes, ids = {}, { egg = true }
for n = 0, 13 do
  local b = dto.box(n) or "null"
  boxes[#boxes + 1] = b
  for id in b:gmatch('"speciesId":(%d+)') do ids[id] = true end
end
write("boxes.json", "[" .. table.concat(boxes, ",") .. "]")
for _, m in ipairs(snap.party or {}) do ids[tostring(m.speciesId)] = true end
local parts = {}
ids["item"] = true -- the held-item mark
for id in pairs(ids) do local b = dto.icon(id); if b then parts[#parts + 1] = string.format("%q:%s", id, b) end end
write("icons.json", "{" .. table.concat(parts, ",") .. "}")
