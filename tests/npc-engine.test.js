import test from "node:test";
import assert from "node:assert/strict";
import {
  NPC_LIMITS,
  addNPCMemory,
  buildNPCContext,
  createNPCMemoryRecord,
  createNPCRecord,
  normalizeNPCRelationship,
  updateNPCRecord,
  updateNPCRelationship
} from "../src/npcs/npc-engine.js";

function npc() {
  return createNPCRecord({
    id: "npc-1",
    ownerId: "owner-1",
    createdBy: "owner-1",
    campaignId: "campaign-1",
    name: "Mira",
    role: "Informant",
    species: "Human",
    personality: ["curious", "cautious"],
    motivations: ["protect her family"],
    fears: ["fire"],
    biography: "A former cartographer.",
    relationships: [{
      targetId: "player-1", targetName: "Player", relation: "ally",
      affinity: 70, trust: 55
    }],
    memories: [{
      summary: "The party rescued her.",
      category: "event",
      visibility: "campaign"
    }]
  });
}

test("NPC profiles normalize identity, personality, motivations and limits", () => {
  const record = npc();
  assert.equal(record.name, "Mira");
  assert.deepEqual(record.personality, ["curious", "cautious"]);
  assert.equal(record.memories.length, 1);
  assert.throws(() => createNPCRecord({
    ownerId: "owner-1", createdBy: "owner-1", name: "x".repeat(NPC_LIMITS.name + 1)
  }));
});

test("NPC secrets and private memories cannot be embedded in campaign-visible profiles", () => {
  assert.throws(() => createNPCRecord({
    ownerId: "owner-1", createdBy: "owner-1", name: "Secretive NPC",
    visibility: "campaign", secrets: ["The king is an impostor."]
  }), /notas privadas|memórias privadas/);
  assert.throws(() => createNPCRecord({
    ownerId: "owner-1", createdBy: "owner-1", name: "Secretive NPC",
    memories: [{
      summary: "Secret pact",
      category: "secret",
      visibility: "gm"
    }]
  }), /registros separados/);
});

test("NPC secrets cannot be stored on the shared profile document", () => {
  for (const visibility of ["campaign", "gm", "private"]) {
    assert.throws(() => createNPCRecord({
      ownerId: "owner-1",
      createdBy: "gm-1",
      name: "Secret Keeper",
      visibility,
      secrets: ["The patron is a traitor."]
    }), /notas privadas em memórias separadas/);
  }
  const record = createNPCRecord({
    ownerId: "owner-1",
    createdBy: "gm-1",
    name: "Secret Keeper",
    visibility: "gm"
  });
  assert.equal(Object.hasOwn(record, "secrets"), false);
});
 
test("private NPC memory is a separate campaign-scoped record", () => {
  const record = npc();
  assert.throws(() => createNPCMemoryRecord({
    npc: record,
    createdBy: "player-1",
    memory: { summary: "Hidden pact", visibility: "gm", category: "secret" }
  }), /Somente mestres/);
  const secret = createNPCMemoryRecord({
    npc: record,
    createdBy: "gm-1",
    memory: { summary: "Hidden pact", visibility: "gm", category: "secret" },
    canWriteSecrets: true,
    now: 123
  });
  assert.equal(secret.npcId, "npc-1");
  assert.equal(secret.campaignId, "campaign-1");
  assert.equal(secret.visibility, "gm");
  assert.equal(secret.createdBy, "gm-1");
});

test("NPC relationship affinity and trust are bounded and update by target", () => {
  assert.throws(() => normalizeNPCRelationship({
    targetId: "player-1", affinity: 101
  }));
  assert.throws(() => normalizeNPCRelationship({
    targetId: "player-1", trust: -1
  }));
  const record = npc();
  const updated = updateNPCRelationship(record, {
    targetId: "player-1",
    targetName: "Player",
    relation: "rival",
    affinity: -80,
    trust: 10
  });
  assert.equal(updated.relationships.length, 1);
  assert.equal(updated.relationships[0].affinity, -80);
});

test("NPC memory history stays bounded and private details are hidden from player context", () => {
  const record = npc();
  const withSecret = createNPCMemoryRecord({
    npc: record,
    createdBy: "gm-1",
    memory: { summary: "The informant betrayed the duke.", visibility: "gm", category: "secret" },
    canWriteSecrets: true
  });
  const playerContext = JSON.parse(buildNPCContext(record, {
    memories: [withSecret],
    canReadSecrets: false
  }));
  assert.equal(playerContext.memories.length, 1);
  assert.equal(playerContext.memories.some(memory => memory.summary.includes("betrayed")), false);
  const gmContext = JSON.parse(buildNPCContext(record, {
    memories: [withSecret],
    canReadSecrets: true
  }));
  assert.equal(gmContext.memories.length, 2);
  assert.equal(updateNPCRecord(record, { name: "Mira Vale" }).createdBy, "owner-1");
});
