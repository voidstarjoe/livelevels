-- Copy to ivev-config.lua (next to ivev.lua) to change the defaults.
-- ivev-config.lua is gitignored: it is your local configuration.
return {
  port = 8642,     -- HTTP port for the GUI
  server = true,   -- false: no GUI server
  lan = false,     -- true: also reachable from other devices on your network
                   -- (e.g. a phone: run `mise run gui-lan` on this PC and open
                   -- the address it prints). Anyone on the network can read the
                   -- game data (read-only); keep it false on public networks.
}
