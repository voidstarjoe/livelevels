-- Debug logs next to the script, so the data can be reviewed outside mGBA
-- (tools/explain.mjs renders them with the GUI's logic):
--   livelevels-live.json  the latest snapshot (rewritten when it changes)
--   livelevels-catalog.json  the ROM's catalog (`/catalog`), written once per ROM
--   livelevels-seen.log   one JSON line per Pokemon seen for the first time (per side,
--                   per session): the Pokemon + the catalog entries it needs
--   livelevels-trace.log  one JSON line per changed snapshot, capped (see what
--                   happened *during* a battle)
--   livelevels-net.log    the GUI server's connections (accept, request, errors,
--                   drops) with the frame number, capped: debugging mGBA's sockets
local json = require("livelevels.json")

local logs = {}

local TRACE_MAX = 2 * 1024 * 1024 -- bytes; the trace restarts when it gets bigger
local NET_MAX = 1024 * 1024

local L = { dir = nil, ok = false, seen = {}, traceSize = nil, warn = function() end }

function logs.init(dir, warn)
  L.dir, L.ok, L.seen, L.traceSize, L.catalogRomId = dir, dir ~= nil, {}, nil, nil
  L.warn = warn or L.warn
end

local function writeFile(name, mode, text)
  if not L.ok then return end
  local f, err = io.open(L.dir .. "/" .. name, mode)
  if not f then
    L.ok = false
    L.warn("livelevels: logging disabled, cannot write " .. L.dir .. "/" .. name .. ": " .. tostring(err))
    return
  end
  f:write(text)
  f:close()
end

-- the catalog entries a Pokemon needs (species + evolution chain + abilities)
local function catalogFor(c, speciesId)
  local species, abilities = {}, {}
  local function add(id)
    local key = tostring(id)
    local sp = c.species[key]
    if not sp or species[key] then return end
    species[key] = sp
    for _, a in ipairs(sp.abilities) do
      if c.abilities[tostring(a)] then abilities[tostring(a)] = c.abilities[tostring(a)] end
    end
    for _, e in ipairs(sp.evolutions) do add(e.target) end
  end
  add(speciesId)
  return { species = species, abilities = abilities, types = c.types }
end

-- snap: the published snapshot (table); text: its JSON; dto: the DTO module
-- when a supported game is loaded (catalog)
function logs.snapshot(snap, text, dto)
  if not L.ok then return end
  writeFile("livelevels-live.json", "w", text .. "\n")
  if dto and snap.game.romId ~= L.catalogRomId then
    L.catalogRomId = snap.game.romId
    writeFile("livelevels-catalog.json", "w", dto.catalogBody() .. "\n")
  end

  if not L.traceSize then
    local f = io.open(L.dir .. "/livelevels-trace.log", "r")
    L.traceSize = f and f:seek("end") or 0
    if f then f:close() end
  end
  local mode = "a"
  if L.traceSize + #text + 1 > TRACE_MAX then mode, L.traceSize = "w", 0 end
  writeFile("livelevels-trace.log", mode, text .. "\n")
  L.traceSize = L.traceSize + #text + 1

  if snap.status.state ~= "ok" or not dto then return end
  local catalog = dto.fullCatalog()
  for _, side in ipairs({ { "party", snap.party }, { "opponent", snap.opponent.party } }) do
    for _, m in ipairs(side[2]) do
      if m.pid and m.speciesId then
        local key = side[1] .. ":" .. m.pid .. ":" .. m.speciesId
        if not L.seen[key] then
          L.seen[key] = true
          writeFile("livelevels-seen.log", "a", json.encode({
            time = snap.time, side = side[1], rules = snap.game.rules,
            mon = m, catalog = catalogFor(catalog, m.speciesId),
          }) .. "\n")
        end
      end
    end
  end
end

-- one line in livelevels-net.log (restarted past NET_MAX)
function logs.net(line)
  if not L.ok then return end
  if L.netSize == nil or L.netSize > NET_MAX then
    writeFile("livelevels-net.log", "w", "")
    L.netSize = 0
  end
  line = os.date("%H:%M:%S ") .. line .. "\n"
  L.netSize = L.netSize + #line
  writeFile("livelevels-net.log", "a", line)
end

return logs
