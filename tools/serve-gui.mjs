#!/usr/bin/env node
// Serves the GUI (gui/resources) to a normal browser, for development: e.g.
// the browser's responsive design mode to check the mobile layout. The page
// connects to the backend (livelevels.lua in mGBA) as the Neutralino app does.
//   node tools/serve-gui.mjs [--port 8650] [--lan]
// Listens on 127.0.0.1 only; with --lan on every interface, so a phone on the
// same network can open it (the page then looks for the backend on this PC,
// open to the network by default: not with `lan = false`). No dependencies.
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { readFile } from "node:fs/promises";
import { extname, normalize, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../gui/resources/", import.meta.url));
const i = process.argv.indexOf("--port");
const port = i > 0 ? Number(process.argv[i + 1]) : 8650;
const lan = process.argv.includes("--lan");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml" };

createServer(async (req, res) => {
  if (lan) console.log(`${req.socket.remoteAddress} ${req.method} ${req.url}`); // who reached us
  let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.endsWith("/")) path += "index.html";
  const file = normalize(join(root, path));
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    // no caching: edits show up on reload
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("not found\n");
  }
}).listen(port, lan ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`livelevels GUI on http://127.0.0.1:${port}/ (Ctrl+C to stop)`);
  if (!lan) {
    console.log("Mobile layout: open it in Firefox and press Ctrl+Shift+M (Chrome: Ctrl+Shift+M in DevTools).");
    return;
  }
  const addrs = Object.values(networkInterfaces()).flat()
    .filter((a) => a.family === "IPv4" && !a.internal).map((a) => a.address);
  console.log("On a phone in the same network, open:");
  for (const a of addrs) console.log(`  http://${a}:${port}/`);
  if (!addrs.length) console.log("  (no network address found)");
  console.log("The backend must accept it too: not `lan = false` in livelevels-config.lua.");
});
