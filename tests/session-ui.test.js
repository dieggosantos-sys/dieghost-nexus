import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(new URL("../src/sessions/session-management.js", import.meta.url), "utf8");
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
const indexes = JSON.parse(readFileSync(new URL("../firestore.indexes.json", import.meta.url), "utf8"));

test("session manager migrates legacy campaign ownership and loads shared campaigns", () => {
  assert.match(ui, /ensureOwnerMembership\(item\.id,\s*user\.uid\)/);
  assert.match(ui, /listCampaignsForUser\(user\.uid\)/);
  assert.match(ui, /where\("campaignId",\s*"==",\s*campaignId\)/);
  assert.match(ui, /where\("visibility",\s*"in",\s*allowed\)/);
});

test("session manager uses server transitions and prevents client event edits", () => {
  assert.match(ui, /transitionSession\(/);
  assert.match(ui, /setAttendance\(/);
  assert.match(ui, /addDoc\(collection\(db,\s*"campaignSessions"/);
  assert.match(ui, /addDoc\(collection\(db,\s*"campaignSessions",\s*selected\.id,\s*"events"\)/);
  assert.match(rules, /match \/campaignSessions\/{sessionId}/);
  assert.match(rules, /allow update: if false;/);
});

test("session list composite index supports campaign and visibility filters", () => {
  assert.ok(indexes.indexes.some(index =>
    index.collectionGroup === "campaignSessions" &&
    index.fields.some(field => field.fieldPath === "campaignId") &&
    index.fields.some(field => field.fieldPath === "visibility")
  ));
});
