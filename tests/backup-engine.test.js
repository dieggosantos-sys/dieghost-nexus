import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKUP_COLLECTIONS,
  BACKUP_LIMITS,
  createCampaignBackup,
  prepareCampaignRestore,
  sanitizeBackupValue,
  validateCampaignBackup
} from "../src/backup/backup-engine.js";

function sourceBackup() {
  return createCampaignBackup({
    campaignId: "campaign-1",
    exportedBy: "gm-1",
    campaign: { id: "campaign-1", name: "The Lost City", ownerId: "owner-1" },
    collections: {
      characters: [
        { id: "character-1", campaignId: "campaign-1", ownerId: "owner-1", createdBy: "player-1", name: "Aria" }
      ],
      maps: [
        { id: "map-1", campaignId: "campaign-1", ownerId: "owner-1", title: "Old Ruins" }
      ],
      tokens: [
        { id: "token-1", campaignId: "campaign-1", ownerId: "owner-1", mapId: "map-1", name: "Hero" }
      ],
      sheets: [
        { id: "sheet-1", campaignId: "campaign-1", ownerId: "owner-1", name: "Fantasy Sheet" }
      ],
      npcs: [
        { id: "npc-1", campaignId: "campaign-1", ownerId: "owner-1", name: "Mira" }
      ],
      npcMemories: [
        { id: "memory-1", npcId: "npc-1", campaignId: "campaign-1", ownerId: "owner-1", summary: "The party met Mira." }
      ],
      campaignSessions: [
        { id: "session-1", campaignId: "campaign-1", ownerId: "owner-1", title: "Prologue" }
      ],
      sessionEvents: [
        { id: "event-1", sessionId: "session-1", campaignId: "campaign-1", ownerId: "owner-1", title: "The gate opened" }
      ],
      quests: []
    },
    exportedAt: "2026-12-31T12:00:00.000Z",
    storageManifest: [{ name: "map.webp", path: "campaigns/campaign-1/users/gm-1/maps/map.webp" }]
  });
}

test("campaign backup stores the supported collections and storage manifest", () => {
  const backup = sourceBackup();
  assert.equal(backup.format, "dieghost-nexus-campaign-backup");
  assert.equal(backup.schemaVersion, 1);
  assert.equal(backup.summary.recordCount, 7);
  assert.equal(backup.storage.binaryFilesIncluded, false);
  assert.equal(backup.collections.characters.length, 1);
  assert.ok(BACKUP_COLLECTIONS.includes("quests"));
});

test("backup validation rejects unsupported formats, campaign leakage and oversized content", () => {
  const backup = sourceBackup();
  assert.equal(validateCampaignBackup(backup).valid, true);
  assert.equal(validateCampaignBackup(backup, "other-campaign").valid, false);
  assert.equal(validateCampaignBackup({ ...backup, format: "unknown" }).valid, false);
  const leaked = structuredClone(backup);
  leaked.collections.maps[0].campaignId = "other";
  assert.equal(validateCampaignBackup(leaked).valid, false);
  assert.throws(() => sanitizeBackupValue({ text: "x".repeat(BACKUP_LIMITS.maxString + 1) }));
});

test("restore remaps campaign ownership and identities without importing membership or invitation records", () => {
  const backup = sourceBackup();
  let sequence = 0;
  const rows = prepareCampaignRestore(backup, {
    targetCampaignId: "campaign-2",
    targetOwnerId: "owner-2",
    importedBy: "gm-2",
    idFactory: () => `new-record-${++sequence}`
  });
  assert.equal(rows.length, 7);
  assert.equal(rows[0].id, "new-record-1");
  assert.equal(rows[0].data.campaignId, "campaign-2");
  assert.equal(rows[0].data.ownerId, "owner-2");
  assert.equal(rows[0].data.createdBy, "gm-2");
  const restoredMap = rows.find(row => row.collection === "maps");
  const restoredToken = rows.find(row => row.collection === "tokens");
  assert.equal(restoredToken.data.mapId, restoredMap.id);
  const restoredNPC = rows.find(row => row.collection === "npcs");
  const restoredMemory = rows.find(row => row.collection === "npcMemories");
  assert.equal(restoredMemory.parentId, restoredNPC.id);
  assert.equal(restoredMemory.data.npcId, restoredNPC.id);
  const restoredSession = rows.find(row => row.collection === "campaignSessions");
  const restoredEvent = rows.find(row => row.collection === "sessionEvents");
  assert.equal(restoredEvent.parentId, restoredSession.id);
  assert.equal(restoredEvent.data.sessionId, restoredSession.id);
  assert.equal(rows.some(row => ["members", "invitations", "participants"].includes(row.collection)), false);
});

test("restore refuses unsafe identifiers and records outside the original campaign", () => {
  const backup = sourceBackup();
  assert.throws(() => prepareCampaignRestore(backup, {
    targetCampaignId: "../other",
    targetOwnerId: "owner-2",
    importedBy: "gm-2"
  }));
  const leaked = structuredClone(backup);
  leaked.collections.characters[0].campaignId = "another-campaign";
  assert.throws(() => prepareCampaignRestore(leaked, {
    targetCampaignId: "campaign-2",
    targetOwnerId: "owner-2",
    importedBy: "gm-2"
  }));
});
