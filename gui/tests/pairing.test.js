// The pairing link (QR code) and the typed address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePairLink, parseAddress } from "../resources/js/lib/pairing.js";

test("pairing link → host and port", () => {
  assert.deepEqual(parsePairLink("ivev://connect?host=192.168.1.20&port=8642"), { host: "192.168.1.20", port: 8642 });
  assert.deepEqual(parsePairLink(" IVEV://connect?port=9000&host=pc.lan&token=x "), { host: "pc.lan", port: 9000 },
    "any order, extra parameters ignored");
});

test("anything else is not a pairing link", () => {
  for (const s of ["", null, "https://example.com", "ivev://connect?host=1.2.3.4", "ivev://connect?host=1.2.3.4&port=0",
    "ivev://connect?host=1.2.3.4&port=70000", "ivev://connect?host=a/b&port=1", "ivev://connect?host=-x&port=1",
    "ivev://other?host=1.2.3.4&port=1"]) {
    assert.equal(parsePairLink(s), null, String(s));
  }
});

test("typed address: with or without port and scheme", () => {
  assert.deepEqual(parseAddress("192.168.1.20", 8642), { host: "192.168.1.20", port: 8642 });
  assert.deepEqual(parseAddress(" 192.168.1.20:9000 ", 8642), { host: "192.168.1.20", port: 9000 }, "the typed port wins");
  assert.deepEqual(parseAddress("http://192.168.1.20:9000/events", 8642), { host: "192.168.1.20", port: 9000 });
  assert.equal(parseAddress("", 8642), null);
  assert.equal(parseAddress("192.168.1.20", 0), null);
  assert.equal(parseAddress("two words", 8642), null);
});
