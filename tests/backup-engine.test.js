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
  assert.equal(backup.summary.recordCount, 2);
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
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, "new-record-1");
  assert.equal(rows[0].data.campaignId, "campaign-2");
  assert.equal(rows[0].data.ownerId, "owner-2");
  assert.equal(rows[0].data.createdBy, "gm-2");
  assert.equal(rows[0].data.importedFromBackup.campaignId, "campaign-1");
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
