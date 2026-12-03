import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeApi, sanitizeSnapshot } from "./sanitize.mjs";

test("snapshot: unit addresses, conversations and key ports are removed, the rest is kept", () => {
  const out = JSON.parse(sanitizeSnapshot(JSON.stringify({
    type: "snapshot",
    sparks: [{ id: "a", online: true, group: "G", lanIp: "100.64.0.1", conversations: { x: 1 }, llmApiKeyPorts: [8888], ssh: { host: "h" }, metrics: { gpu: { usage: 3 } } }],
    refreshInterval: 10000,
  })));
  assert.deepEqual(Object.keys(out.sparks[0]).sort(), ["group", "id", "metrics", "online"]);
  assert.equal(out.refreshInterval, 10000);
  assert.equal(out.sparks[0].metrics.gpu.usage, 3);
});

test("snapshot: non-JSON is dropped and a message without sparks passes through", () => {
  assert.equal(sanitizeSnapshot("not json"), null);
  assert.equal(sanitizeSnapshot('{"type":"ping"}'), '{"type":"ping"}');
});

test("gateway list: urls and credential state are removed, counters are kept", () => {
  const body = JSON.stringify({ enabled: true, gateways: [{ id: "g", name: "N", url: "http://100.64.0.21:8200", tokenConfigured: true, source: "config", mode: "ops", requests: 5 }] });
  const out = JSON.parse(sanitizeApi("/api/site-gateways", body));
  assert.deepEqual(Object.keys(out.gateways[0]).sort(), ["id", "mode", "name", "requests"]);
});

test("other API bodies are untouched", () => {
  assert.equal(sanitizeApi("/api/events", '{"events":[]}'), '{"events":[]}');
});
