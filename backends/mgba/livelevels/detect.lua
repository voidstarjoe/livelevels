-- Game detection: game code + ROM fingerprint -> profile.
local text = require("livelevels.gen3.text")

local PROFILES = { "livelevels.profiles.frlgplus", "livelevels.profiles.emerald" }

local detect = {}
detect.PROFILES = PROFILES

function detect.byId(id)
  for _, name in ipairs(PROFILES) do
    local p = require(name)
    if p.id == id then return p end
  end
end

-- Returns profile, or nil plus a reason ("no-game" / "unsupported ...").
function detect.run()
  if not emu then return nil, "no-game" end
  local code = emu:getGameCode()
  if not code or code == "" then return nil, "no-game" end
  for _, name in ipairs(PROFILES) do
    local p = require(name)
    if p.gameCode == code then
      local ok = true
      for _, f in ipairs(p.fingerprint) do
        if text.decode(f.addr, #f.text + 1) ~= f.text then ok = false; break end
      end
      if ok then return p end
    end
  end
  return nil, "unsupported game " .. tostring(code)
end

return detect
