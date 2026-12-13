// Where the GUI looks for the backend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { backendBase } from "../resources/js/lib/connection.js";

test("backend on the host the page came from (a phone on the LAN)", () => {
  assert.equal(backendBase(8642, { protocol: "http:", hostname: "192.168.1.20" }), "http://192.168.1.20:8642");
});

test("the Neutralino app and pages without a host use 127.0.0.1", () => {
  assert.equal(backendBase(8642, { protocol: "http:", hostname: "localhost" }, true), "http://127.0.0.1:8642");
  assert.equal(backendBase(9000, undefined), "http://127.0.0.1:9000");
  assert.equal(backendBase(8642, { protocol: "file:", hostname: "" }), "http://127.0.0.1:8642");
});

test("the phone app uses the PC's address from the settings", () => {
  assert.equal(backendBase(8642, { protocol: "http:", hostname: "localhost" }, false, "192.168.1.20"), "http://192.168.1.20:8642");
  assert.equal(backendBase(9000, undefined, false, "pc.lan"), "http://pc.lan:9000");
});
