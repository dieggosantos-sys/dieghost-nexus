import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(new URL("../src/backup/backup-ui.js", import.meta.url), "utf8");
const engine = readFileSync(new URL("../src/backup/backup-engine.js", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../src/dashboard/dashboard.js", import.meta.url), "utf8");

test("campaign backup UI is connected to its own dashboard route", () => {
  assert.match(dashboard, /backups:\{path:"\.\.\/backup\/backup-ui\.js",exportName:"mountBackupUI"/);
  assert.match(ui, /export function mountBackupUI/);
  assert.match(ui, /listCampaignsForUser\(user\.uid\)/);
});

test("campaign export collects campaign records, general chat and storage manifest", () => {
  assert.match(ui, /createCampaignBackup\(/);
  assert.match(ui, /readVisibleCollection\(/);
  assert.match(ui, /storageManifest/);
  assert.match(ui, /collection\(db, "campaigns", campaign\.id, "files"\)/);
  assert.match(ui, /\.\.\.item\.data\(\),[\s\S]{0,100}campaignId: campaign\.id/);
});

test("backup import validates campaign backups and restores bounded batches", () => {
  assert.match(ui, /validateCampaignBackup\(/);
  assert.match(ui, /prepareCampaignRestore\(/);
  assert.match(ui, /getCampaignRestoreDocumentPath\(/);
  assert.match(ui, /index \+= 400/);
  assert.match(ui, /writeBatch\(db\)/);
  assert.match(ui, /Confirme que entende o efeito da restauração/);
});

test("nested campaign chat, NPC memories and session events use their parent paths", () => {
  assert.match(engine, /campaignMessages: \{ parentCollection: "campaigns", parentField: "campaignId" \}/);
  assert.match(engine, /sessionEvents: \{ parentCollection: "campaignSessions", parentField: "sessionId" \}/);
  assert.match(engine, /npcMemories: \{ parentCollection: "npcs", parentField: "npcId" \}/);
  assert.match(engine, /collectionName === "campaignMessages"/);
});

test("backup clearly documents that Storage binaries are not copied on restore", () => {
  assert.match(ui, /a restauração não copia imagens, áudio, vídeos ou documentos/);
  assert.match(ui, /Progresso individual de missões e mensagens privadas diretas não são exportados/);
});
