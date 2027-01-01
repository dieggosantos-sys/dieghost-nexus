import test from "node:test";
import assert from "node:assert/strict";
import {
  CAMPAIGN_NETWORK_LIMITS,
  isCampaignNetworkManager,
  sanitizeCampaignNetworkPayload,
  validateCampaignNetworkAccess
} from "../src/campaigns/campaign-network-engine.js";

test("campaign network payload accepts structured JSON and returns isolated data", () => {
  const source = {
    campaignId: "campaign-1",
    factions: [{ id: "guild", name: "Guild", members: ["a", "b"] }],
    relationships: [{ fromId: "a", toId: "b", trust: 30 }]
  };
  const safe = sanitizeCampaignNetworkPayload(source);
  assert.deepEqual(safe, source);
  assert.notEqual(safe, source);
  assert.notEqual(safe.factions, source.factions);
});

test("campaign network sanitizer rejects prototype pollution and executable types", () => {
  const polluted = JSON.parse('{"__proto__":{"owner":true}}');
  assert.throws(() => sanitizeCampaignNetworkPayload(polluted), /chave insegura/);
  assert.throws(() => sanitizeCampaignNetworkPayload({ run() {} }), /JSON/);
  assert.throws(() => sanitizeCampaignNetworkPayload({ x: undefined }), /objeto JSON|JSON/);
});

test("campaign network sanitizer enforces depth, size and entry limits", () => {
  let deep = { value: true };
  for (let index = 0; index <= CAMPAIGN_NETWORK_LIMITS.maxDepth; index++) {
    deep = { child: deep };
  }
  assert.throws(() => sanitizeCampaignNetworkPayload(deep), /profundo/);
  const oversized = Object.fromEntries(
    Array.from({ length: 19 }, (_, index) => [
      `field_${index}`,
      "x".repeat(CAMPAIGN_NETWORK_LIMITS.maxString)
    ])
  );
  assert.throws(() => sanitizeCampaignNetworkPayload(oversized), /900 KB/);
  const many = Array.from({ length: CAMPAIGN_NETWORK_LIMITS.maxEntries + 1 }, () => 1);
  assert.throws(() => sanitizeCampaignNetworkPayload({ values: many }), /entradas demais/);
});

test("only campaign managers can write networks while participants can read", () => {
  for (const role of ["owner", "gm", "co_gm"]) {
    assert.equal(isCampaignNetworkManager(role), true);
    assert.equal(validateCampaignNetworkAccess(role, { write: true }).allowed, true);
  }
  for (const role of ["player", "spectator"]) {
    assert.equal(validateCampaignNetworkAccess(role).allowed, true);
    assert.equal(validateCampaignNetworkAccess(role, { write: true }).allowed, false);
  }
  assert.equal(validateCampaignNetworkAccess("unknown").allowed, false);
});
