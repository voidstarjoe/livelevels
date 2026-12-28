-- Prints the profiles as JSON: the RetroArch backend's copy (backends/retroarch/internal/gen3/
-- profiles.json, compared with these by tests/test_backend.lua). From backends/mgba:
--   lua tools/profiles.lua > ../retroarch/internal/gen3/profiles.json   (`mise run profiles`)
package.path = "./?.lua;" .. package.path
local json = require("livelevels.json")
local detect = require("livelevels.detect")

-- a JSON object needs text keys: { [81] = true } becomes the list of its keys
local function plain(v)
  if type(v) ~= "table" then return v end
  local out, set = {}, {}
  for k, x in pairs(v) do
    if x == true and type(k) == "number" then set[#set + 1] = k else out[k] = plain(x) end
  end
  if #set > 0 then table.sort(set); return json.array(set) end
  return out
end

-- one line per top-level field, to read the differences
local function lines(p)
  local keys, out = {}, {}
  for k in pairs(p) do keys[#keys + 1] = k end
  table.sort(keys)
  for i, k in ipairs(keys) do out[i] = '  "' .. k .. '": ' .. json.encode(plain(p[k])) end
  return "{\n" .. table.concat(out, ",\n") .. "\n}"
end

local all = {}
for i, name in ipairs(detect.PROFILES) do all[i] = lines(require(name)) end
local text = "[" .. table.concat(all, ",\n") .. "]\n"
if arg and arg[0] and arg[0]:find("profiles.lua", 1, true) then io.write(text) end
return text
