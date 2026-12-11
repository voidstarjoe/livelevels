-- Debug logs next to the script (so the output can be reviewed outside mGBA):
--   ivev-live.txt  what the panes show now (rewritten when it changes)
--   ivev-seen.log  full block of every Pokemon seen for the first time
--   ivev-trace.log every change of the party pane, timestamped (capped)
local logs = {}

local TRACE_MAX = 2 * 1024 * 1024 -- bytes; the trace restarts when it gets bigger

local L = { dir = nil, ok = false, seen = {}, traceSize = nil, warn = function() end }

function logs.init(dir, warn)
  L.dir, L.ok, L.seen, L.traceSize = dir, dir ~= nil, {}, nil
  L.warn = warn or L.warn
end

local function writeFile(name, mode, text)
  if not L.ok then return end
  local f, err = io.open(L.dir .. "/" .. name, mode)
  if not f then
    L.ok = false
    L.warn("ivev: logging disabled, cannot write " .. L.dir .. "/" .. name .. ": " .. tostring(err))
    return
  end
  f:write(text)
  f:close()
end

-- shown: { side, key, text } blocks from panes.lastShown()
function logs.changes(partyText, boxText, partyChanged, shown)
  if not L.ok then return end
  local now = os.date("%Y-%m-%d %H:%M:%S")
  writeFile("ivev-live.txt", "w", now .. "\n\n" .. partyText .. "\n\n" .. boxText .. "\n")
  if partyChanged and L.ok then
    if not L.traceSize then
      local f = io.open(L.dir .. "/ivev-trace.log", "r")
      L.traceSize = f and f:seek("end") or 0
      if f then f:close() end
    end
    local entry = "=== " .. now .. "\n" .. partyText .. "\n\n"
    local mode = "a"
    if L.traceSize + #entry > TRACE_MAX then mode, L.traceSize = "w", 0 end
    writeFile("ivev-trace.log", mode, entry)
    L.traceSize = L.traceSize + #entry
  end
  for _, m in ipairs(shown or {}) do
    local key = m.side .. ":" .. m.key
    if not L.seen[key] then
      L.seen[key] = true
      writeFile("ivev-seen.log", "a", string.format("--- %s  %s\n%s\n", now, m.side, m.text))
    end
  end
end

return logs
