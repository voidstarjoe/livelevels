-- This device's IPv4 addresses on the local network, for the phone pairing page
-- (livelevels/pair.lua). mGBA's sockets can't tell them, so ask the system:
-- Linux: /proc/net/fib_trie (a plain file, readable from the mGBA flatpak);
-- Windows: `ipconfig`; macOS: `ifconfig`. Loopback addresses are left out.
local net = {}

local function isLoopback(ip) return ip:match("^127%.") ~= nil end

-- Private ranges first (192.168/16, 10/8, 172.16/12), others after.
local function rank(ip)
  local a, b = ip:match("^(%d+)%.(%d+)%.")
  a, b = tonumber(a), tonumber(b)
  if a == 192 and b == 168 then return 1 end
  if a == 10 then return 2 end
  if a == 172 and b >= 16 and b <= 31 then return 3 end
  return 4
end

local function finish(list)
  local seen, out = {}, {}
  for _, ip in ipairs(list) do
    if not seen[ip] and not isLoopback(ip) then seen[ip] = true; out[#out + 1] = ip end
  end
  table.sort(out, function(x, y)
    local rx, ry = rank(x), rank(y)
    if rx ~= ry then return rx < ry end
    return x < y
  end)
  return out
end

-- /proc/net/fib_trie lists each local address as "|-- a.b.c.d" followed by
-- a "/32 host LOCAL" line.
function net.parseFibTrie(text)
  local list, last = {}, nil
  for line in text:gmatch("[^\n]+") do
    local ip = line:match("|%-%- (%d+%.%d+%.%d+%.%d+)")
    if ip then last = ip
    elseif last and line:match("/32 host LOCAL") then list[#list + 1] = last; last = nil
    else last = nil end
  end
  return finish(list)
end

-- `ipconfig` (Windows, any language: the address lines read "IPv4 ... : a.b.c.d")
-- and `ifconfig` (macOS: "inet a.b.c.d netmask ...").
function net.parseCommand(text)
  local list = {}
  for line in text:gmatch("[^\r\n]+") do
    local ip = line:match("IPv4.-:%s*(%d+%.%d+%.%d+%.%d+)") or line:match("^%s*inet (%d+%.%d+%.%d+%.%d+)")
    if ip then list[#list + 1] = ip end
  end
  return finish(list)
end

local function readAll(f)
  if not f then return nil end
  local text = f:read("a")
  f:close()
  return text
end

-- The addresses, best first; {} when they can't be found.
function net.addresses()
  local text = readAll(io.open("/proc/net/fib_trie"))
  if text then return net.parseFibTrie(text) end
  if not io.popen then return {} end
  local windows = package.config:sub(1, 1) == "\\"
  local ok, out = pcall(function() return readAll(io.popen(windows and "ipconfig" or "ifconfig 2>/dev/null")) end)
  return ok and out and net.parseCommand(out) or {}
end

return net
