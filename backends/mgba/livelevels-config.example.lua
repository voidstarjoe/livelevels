-- Copy to livelevels-config.lua (next to livelevels.lua) to change the defaults.
-- livelevels-config.lua is gitignored: it is your local configuration.
return {
  port = 8642,     -- HTTP port for the GUI
  server = true,   -- false: no GUI server
  lan = true,      -- reachable from other devices on your network (a phone).
                   -- Anyone on the network can read the game data (read-only):
                   -- false keeps it to this PC only (e.g. on a public network).
}
