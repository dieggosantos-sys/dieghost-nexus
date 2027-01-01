import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(new URL("../src/journal/journal-ui.js", import.meta.url), "utf8");
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../src/dashboard/dashboard.js", import.meta.url), "utf8");

test("journal is connected to its dedicated campaign workspace", () => {
  assert.match(dashboard, /journal:\{path:"\.\.\/journal\/journal-ui\.js",exportName:"mountJournalUI"/);
  assert.match(ui, /export function mountJournalUI/);
  assert.match(ui, /listCampaignsForUser\(user\.uid\)/);
});

test("journal live queries separate shared, revealed and GM-only entries", () => {
  assert.match(ui, /where\("campaignId",\s*"==",\s*nextId\)/);
  assert.match(ui, /where\("visibility",\s*"in",\s*allowed\)/);
  assert.match(ui, /where\("visibility",\s*"==",\s*"revealed"\)/);
  assert.match(ui, /where\("revealed",\s*"==",\s*true\)/);
  assert.match(ui, /where\("revealed",\s*"==",\s*false\)/);
});

test("players cannot create hidden, revealed, pinned or archived journal content", () => {
  assert.match(rules, /campaignRole\(request\.resource\.data\.campaignId\) == 'player'/);
  assert.match(rules, /request\.resource\.data\.visibility == 'participants'/);
  assert.match(rules, /request\.resource\.data\.revealed == false/);
  assert.match(rules, /request\.resource\.data\.pinned == false/);
  assert.match(rules, /request\.resource\.data\.archived == false/);
});

test("player updates stay within their own participant notes", () => {
  assert.match(rules, /resource\.data\.createdBy == request\.auth\.uid/);
  assert.match(rules, /request\.resource\.data\.visibility == 'participants'/);
  assert.match(rules, /'title', 'content', 'type', 'chapterId', 'tags', 'links', 'updatedAt'/);
});

test("journal archival, reveal controls and chapter manager actions are wired", () => {
  assert.match(ui, /data-action="archive"/);
  assert.match(ui, /data-action="reveal"/);
  assert.match(ui, /data-action="new-chapter"/);
  assert.match(ui, /function createChapter\(\)/);
  assert.match(rules, /match \/journalChapters\/{chapterId}/);
  assert.match(rules, /allow create: if signedIn\(\)\s*&& isJournalManager/);
});
