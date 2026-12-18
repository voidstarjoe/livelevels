-- Phone pairing page (GET /pair, opened by typing pair() in mGBA's scripting
-- console): one QR code per LAN address of this device. The QR holds a link
-- `livelevels://connect?host=<ip>&port=<port>` (docs/dev/README.md, "Pairing"): the
-- phone's camera app opens the livelevels app with it, and the app's own scanner
-- reads the same link. Self-contained HTML (no external files).
local qrencode = require("livelevels.vendor.qrencode")

local pair = {}

local QUIET = 4 -- white modules around the code (the QR standard asks for 4)

function pair.link(host, port)
  return "livelevels://connect?host=" .. host .. "&port=" .. port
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

-- The long logo, "livelevels" ("iv" purple, "ev" blue), as outlines: the bold glyphs of
-- DejaVu Sans Mono (the app's font), so the page needs no font file. 2048 units per em.
local WORDMARK = '<svg class="wordmark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12074 1694" role="img" aria-label="livelevels"><path fill="#e6e8ec" d="M297 1198L297 334L0 334L0 109L590 109L590 1198Q590 1330 631 1385Q672 1440 770 1440L1004 1440L1004 1665L688 1665Q479 1665 388 1557Q297 1449 297 1198ZM4711 1610Q4609 1652 4503 1673Q4397 1694 4279 1694Q3998 1694 3849.5 1543.5Q3701 1393 3701 1110Q3701 836 3844 677Q3987 518 4234 518Q4483 518 4620.5 665.5Q4758 813 4758 1081L4758 1200L3999 1200Q4000 1332 4077 1397Q4154 1462 4307 1462Q4408 1462 4506 1433Q4604 1404 4711 1341L4711 1610ZM4463 980Q4461 864 4403.5 804.5Q4346 745 4234 745Q4133 745 4073 806.5Q4013 868 4002 981L4463 980ZM5229 1198L5229 334L4932 334L4932 109L5522 109L5522 1198Q5522 1330 5563 1385Q5604 1440 5702 1440L5936 1440L5936 1665L5620 1665Q5411 1665 5320 1557Q5229 1449 5229 1198ZM9643 1610Q9541 1652 9435 1673Q9329 1694 9211 1694Q8930 1694 8781.5 1543.5Q8633 1393 8633 1110Q8633 836 8776 677Q8919 518 9166 518Q9415 518 9552.5 665.5Q9690 813 9690 1081L9690 1200L8931 1200Q8932 1332 9009 1397Q9086 1462 9239 1462Q9340 1462 9438 1433Q9536 1404 9643 1341L9643 1610ZM9395 980Q9393 864 9335.5 804.5Q9278 745 9166 745Q9065 745 9005 806.5Q8945 868 8934 981L9395 980ZM10161 1198L10161 334L9864 334L9864 109L10454 109L10454 1198Q10454 1330 10495 1385Q10536 1440 10634 1440L10868 1440L10868 1665L10552 1665Q10343 1665 10252 1557Q10161 1449 10161 1198ZM11998 580L11998 836Q11917 784 11829.5 757.5Q11742 731 11654 731Q11556 731 11506 759.5Q11456 788 11456 844Q11456 924 11670 974L11681 977L11765 997Q11925 1035 11999.5 1119.5Q12074 1204 12074 1348Q12074 1521 11960.5 1607.5Q11847 1694 11619 1694Q11518 1694 11412 1676.5Q11306 1659 11197 1624L11197 1368Q11294 1423 11394.5 1452Q11495 1481 11589 1481Q11692 1481 11745 1451Q11798 1421 11798 1364Q11798 1308 11760.5 1278Q11723 1248 11582 1214L11501 1196Q11333 1158 11256 1077Q11179 996 11179 860Q11179 698 11296 608Q11413 518 11625 518Q11720 518 11814.5 533.5Q11909 549 11998 580Z"/><path fill="#cb7ef1" d="M1364 545L1944 545L1944 1440L2308 1440L2308 1665L1286 1665L1286 1440L1651 1440L1651 770L1364 770L1364 545ZM1651 0L1944 0L1944 342L1651 342L1651 0ZM3529 545L3173 1665L2812 1665L2456 545L2753 545L2992 1419L3232 545L3529 545Z"/><path fill="#6aa9ff" d="M7177 1610Q7075 1652 6969 1673Q6863 1694 6745 1694Q6464 1694 6315.5 1543.5Q6167 1393 6167 1110Q6167 836 6310 677Q6453 518 6700 518Q6949 518 7086.5 665.5Q7224 813 7224 1081L7224 1200L6465 1200Q6466 1332 6543 1397Q6620 1462 6773 1462Q6874 1462 6972 1433Q7070 1404 7177 1341L7177 1610ZM6929 980Q6927 864 6869.5 804.5Q6812 745 6700 745Q6599 745 6539 806.5Q6479 868 6468 981L6929 980ZM8461 545L8105 1665L7744 1665L7388 545L7685 545L7924 1419L8164 545L8461 545Z"/></svg>'

-- Like the app's "No host connected" panel: centered, the logo, a title, a muted line.
local STYLE = [[
:root { --bg: #16181d; --panel: #1f232b; --text: #e6e8ec; --muted: #8a93a3; --border: #2d323c;
  font-family: "DejaVu Sans Mono", Menlo, Consolas, monospace; font-size: 14px; color-scheme: dark; }
@media (min-width: 600px) { :root { font-size: 15px; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); min-height: 100vh; min-height: 100dvh;
  display: flex; flex-direction: column; justify-content: center; align-items: center;
  padding: 2rem 1rem; gap: 0.3rem; text-align: center; }
.wordmark { height: calc(2.3rem * 1694 / 2048); width: auto; margin: 0 0 1.4rem; }
h1 { font-size: 1.15rem; font-weight: 400; margin: 0 0 0.5rem; }
p { color: var(--muted); max-width: 24rem; margin: 0; line-height: 1.5; }
.after { margin-top: 1.2rem; }
.codes { display: flex; flex-wrap: wrap; justify-content: center; gap: 1.5rem; margin-top: 1.6rem; }
figure { margin: 0; }
figure svg { width: 15rem; height: 15rem; display: block; border-radius: 8px; }
figcaption { margin-top: 0.6rem; font-size: 1.05rem; font-weight: 700; }
code { background: var(--panel); border: 1px solid var(--border); padding: 0.05rem 0.35rem; border-radius: 4px;
  color: var(--text); }
]]

-- opts: { port, lan (server open to the network), addresses (best first) }
function pair.page(opts)
  local body = {}
  local function add(s) body[#body + 1] = s end
  add(WORDMARK)
  add("<h1>Pair a phone</h1>")
  if not opts.lan then
    add("<p>The server only accepts connections from this device.<br>"
      .. "To use a phone, set <code>lan = true</code> in <code>livelevels-config.lua</code> (next to "
      .. "<code>livelevels.lua</code>), reload the script and type <code>pair()</code> again.</p>")
  elseif #opts.addresses == 0 then
    add(("<p>This device's address on the local network could not be found.<br>"
      .. "Enter it by hand in the app, with port <code>%d</code>.</p>"):format(opts.port))
  else
    add("<p>Scan the code with the phone's camera or from the app.<br>"
      .. "The phone must be able to reach this device: usually, on the same Wi-Fi network.</p>")
    add("<div class=\"codes\">")
    for _, ip in ipairs(opts.addresses) do
      local svg = pair.svg(pair.link(ip, opts.port))
      if svg then add(("<figure>%s<figcaption>%s:%d</figcaption></figure>"):format(svg, ip, opts.port)) end
    end
    add("</div>")
    if #opts.addresses > 1 then
      add("<p class=\"after\">This device has several addresses: the first one usually works.</p>")
    end
  end
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    .. '<meta name="viewport" content="width=device-width, initial-scale=1">'
    .. "<title>livelevels: pair a phone</title><style>" .. STYLE .. "</style></head><body>"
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
