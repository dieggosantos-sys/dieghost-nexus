import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKUP_COLLECTIONS,
  BACKUP_LIMITS,
  createCampaignBackup,
  getCampaignRestoreDocumentPath,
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
      campaignMessages: [
        { id: "message-1", campaignId: "campaign-1", senderId: "player-1", body: "We found the gate." }
      ],
      quests: [
        { id: "quest-first", campaignId: "campaign-1", ownerId: "owner-1", title: "First", prerequisites: [] },
        { id: "quest-next", campaignId: "campaign-1", ownerId: "owner-1", title: "Next", prerequisites: ["quest-first"] }
      ],
      factionNetworks: [
        { id: "campaign-1", campaignId: "campaign-1", ownerId: "owner-1", visibility: "campaign", payload: { factions: [] } }
      ],
      relationshipNetworks: [
        { id: "campaign-1", campaignId: "campaign-1", ownerId: "owner-1", visibility: "campaign", payload: { relationships: [] } }
      ],
      journalChapters: [
        { id: "chapter-1", campaignId: "campaign-1", ownerId: "owner-1", title: "Prologue", order: 0 }
      ],
      journalEntries: [
        { id: "journal-1", campaignId: "campaign-1", ownerId: "owner-1", title: "First clue", chapterId: "chapter-1", visibility: "participants" }
      ],
      journeys: [
        { id: "journey-1", campaignId: "campaign-1", ownerId: "owner-1", name: "Across the valley", status: "planned" }
      ]
    },
    exportedAt: "2026-12-31T12:00:00.000Z",
    storageManifest: [{ name: "map.webp", path: "campaigns/campaign-1/users/gm-1/maps/map.webp" }]
  });
}

test("campaign backup stores the supported collections and storage manifest", () => {
  const backup = sourceBackup();
  assert.equal(backup.format, "dieghost-nexus-campaign-backup");
  assert.equal(backup.schemaVersion, 1);
  assert.equal(backup.summary.recordCount, 16);
  assert.equal(backup.storage.binaryFilesIncluded, false);
  assert.equal(backup.collections.characters.length, 1);
  for (const name of [
    "quests", "journeys", "factionNetworks", "relationshipNetworks",
    "journalEntries", "journalChapters"
  ]) {
    assert.ok(BACKUP_COLLECTIONS.includes(name));
    assert.ok(Array.isArray(backup.collections[name]));
  }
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
  assert.equal(rows.length, 16);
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
  const restoredQuestFirst = rows.find(row =>
    row.collection === "quests" && row.data.title === "First"
  );
  const restoredQuestNext = rows.find(row =>
    row.collection === "quests" && row.data.title === "Next"
  );
  assert.equal(restoredQuestNext.data.prerequisites[0], restoredQuestFirst.id);

  const restoredJournalChapter = rows.find(row => row.collection === "journalChapters");
  const restoredJournalEntry = rows.find(row => row.collection === "journalEntries");
  assert.equal(restoredJournalEntry.data.chapterId, restoredJournalChapter.id);

  const restoredFactionNetwork = rows.find(row => row.collection === "factionNetworks");
  const restoredRelationshipNetwork = rows.find(row => row.collection === "relationshipNetworks");
  assert.equal(restoredFactionNetwork.id, "campaign-2");
  assert.equal(restoredFactionNetwork.data.campaignId, "campaign-2");
  assert.equal(restoredRelationshipNetwork.id, "campaign-2");
  assert.equal(restoredRelationshipNetwork.data.campaignId, "campaign-2");
  assert.equal(rows.some(row => row.collection === "journeys"), true);

  const restoredSession = rows.find(row => row.collection === "campaignSessions");
  const restoredEvent = rows.find(row => row.collection === "sessionEvents");
  assert.equal(restoredEvent.parentId, restoredSession.id);
  assert.equal(restoredEvent.data.sessionId, restoredSession.id);
  const restoredMessage = rows.find(row => row.collection === "campaignMessages");
  assert.equal(restoredMessage.parentId, "campaign-2");
  assert.equal(restoredMessage.data.campaignId, "campaign-2");
  assert.equal(rows.some(row => ["members", "invitations", "participants"].includes(row.collection)), false);
});

test("restore path resolver maps nested events and memories to their parent documents", () => {
  assert.equal(
    getCampaignRestoreDocumentPath({
      collection: "npcMemories",
      parentId: "npc-2",
      id: "memory-2"
    }),
    "npcs/npc-2/memories/memory-2"
  );
  assert.equal(
    getCampaignRestoreDocumentPath({
      collection: "sessionEvents",
      parentId: "session-2",
      id: "event-2"
    }),
    "campaignSessions/session-2/events/event-2"
  );
  assert.equal(
    getCampaignRestoreDocumentPath({
      collection: "campaignMessages",
      parentId: "campaign-2",
      id: "message-2"
    }),
    "campaigns/campaign-2/messages/message-2"
  );
  assert.equal(
    getCampaignRestoreDocumentPath({ collection: "quests", id: "quest-2" }),
    "quests/quest-2"
  );
  assert.throws(() => getCampaignRestoreDocumentPath({
    collection: "members", id: "admin"
  }), /não permitida/);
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
