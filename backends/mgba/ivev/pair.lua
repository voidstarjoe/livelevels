-- Phone pairing page (GET /pair, opened by typing pair() in mGBA's scripting
-- console): one QR code per LAN address of this device. The QR holds a link
-- `ivev://connect?host=<ip>&port=<port>` (docs/contract.md, "Pairing"): the
-- phone's camera app opens the ivev app with it, and the app's own scanner
-- reads the same link. Self-contained HTML (no external files).
local qrencode = require("ivev.vendor.qrencode")

local pair = {}

local QUIET = 4 -- white modules around the code (the QR standard asks for 4)

function pair.link(host, port)
  return "ivev://connect?host=" .. host .. "&port=" .. port
end

-- The QR code of `text` as an SVG (black modules on white), or nil.
-- qrencode returns matrix[x][y], positive = dark.
function pair.svg(text)
  local ok, m = qrencode.qrcode(text)
  if not ok then return nil end
  local n = #m
  local size = n + 2 * QUIET
  local path = {}
  for y = 1, n do
    local x = 1
    while x <= n do
      if m[x][y] > 0 then
        local run = 1
        while x + run <= n and m[x + run][y] > 0 do run = run + 1 end
        path[#path + 1] = ("M%d %dh%dv1h-%dz"):format(x - 1 + QUIET, y - 1 + QUIET, run, run)
        x = x + run
      else
        x = x + 1
      end
    end
  end
  return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" shape-rendering="crispEdges">'
    .. '<rect width="%d" height="%d" fill="#fff"/><path fill="#000" d="%s"/></svg>')
    :format(size, size, size, size, table.concat(path))
end

local STYLE = [[
body { background: #16181d; color: #e6e6e6; font: 16px/1.5 system-ui, sans-serif; margin: 0;
  padding: 2rem 1rem; text-align: center; }
h1 { font-size: 1.4rem; margin: 0 0 0.5rem; }
p { color: #a0a6b0; max-width: 34rem; margin: 0.5rem auto; }
.codes { display: flex; flex-wrap: wrap; justify-content: center; gap: 2rem; margin-top: 1.5rem; }
figure { margin: 0; }
figure svg { width: 260px; height: 260px; display: block; border-radius: 6px; }
figcaption { margin-top: 0.6rem; font: 600 1.2rem monospace; }
code { background: #1f232b; padding: 0.1rem 0.35rem; border-radius: 4px; }
]]

-- opts: { port, lan (server open to the network), addresses (best first) }
function pair.page(opts)
  local body = {}
  local function add(s) body[#body + 1] = s end
  add("<h1>Pair a phone</h1>")
  if not opts.lan then
    add("<p>The server only accepts connections from this device. To use a phone, set "
      .. "<code>lan = true</code> in <code>ivev-config.lua</code> (next to <code>ivev.lua</code>), "
      .. "reload the script and type <code>pair()</code> again.</p>")
  elseif #opts.addresses == 0 then
    add(("<p>This device's address on the local network could not be found. Enter it by hand in the "
      .. "app, with port <code>%d</code>.</p>"):format(opts.port))
  else
    add("<p>Scan the code with the phone's camera or from the app. The phone must be on the same "
      .. "network as this device.")
    if #opts.addresses > 1 then add(" This device has several addresses: the first one usually works.") end
    add("</p><div class=\"codes\">")
    for _, ip in ipairs(opts.addresses) do
      local svg = pair.svg(pair.link(ip, opts.port))
      if svg then add(("<figure>%s<figcaption>%s:%d</figcaption></figure>"):format(svg, ip, opts.port)) end
    end
    add("</div>")
  end
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    .. '<meta name="viewport" content="width=device-width, initial-scale=1">'
    .. "<title>ivev: pair a phone</title><style>" .. STYLE .. "</style></head><body>"
    .. table.concat(body) .. "</body></html>\n"
end

-- Opens `url` in the default browser; false if the command failed.
-- Flatpak mGBA: xdg-open goes through the desktop portal.
function pair.open(url)
  if not os.execute then return false end
  local cmd
  if package.config:sub(1, 1) == "\\" then cmd = 'start "" "' .. url .. '"'
  else cmd = "(xdg-open '" .. url .. "' || open '" .. url .. "') >/dev/null 2>&1 &" end
  local ok = os.execute(cmd)
  return ok == true or ok == 0
end

return pair
