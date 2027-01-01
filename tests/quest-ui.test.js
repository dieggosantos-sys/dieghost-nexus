import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(new URL("../src/quests/quest-ui.js", import.meta.url), "utf8");
const functions = readFileSync(new URL("../functions/src/index.js", import.meta.url), "utf8");
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../src/dashboard/dashboard.js", import.meta.url), "utf8");

test("campaign quest board is wired to the dashboard mission entry", () => {
  assert.match(dashboard, /missions:\{path:"\.\.\/quests\/quest-ui\.js",exportName:"mountQuestUI"/);
  assert.match(ui, /export function mountQuestUI/);
});

test("quest board filters the selected campaign and the member's visibility", () => {
  assert.match(ui, /where\("campaignId",\s*"==",\s*campaignId\)/);
  assert.match(ui, /where\("visibility",\s*"in",\s*visibility\)/);
  assert.match(ui, /getVisibleObjectives\(quest,\s*\{\s*role:/);
});

test("quest progression and reward claims use authenticated server functions", () => {
  assert.match(ui, /httpsCallable\(functions, "startCampaignQuest"\)/);
  assert.match(ui, /httpsCallable\(functions, "updateQuestObjectiveProgress"\)/);
  assert.match(ui, /httpsCallable\(functions, "claimQuestRewards"\)/);
  assert.match(functions, /export const startCampaignQuest = onCall/);
  assert.match(functions, /export const updateQuestObjectiveProgress = onCall/);
  assert.match(functions, /export const claimQuestRewards = onCall/);
  assert.match(functions, /transaction\.create\(claimRef/);
});

test("participant progress is not directly writable from browser clients", () => {
  assert.match(rules, /match \/participants\/{participantId}/);
  assert.match(rules, /allow create, update, delete: if false;/);
  assert.match(functions, /applyParticipantQuestProgress\(/);
});

test("quest definition changes preserve active participant progression", () => {
  assert.match(ui, /updateCampaignQuestDefinition/);
  assert.match(functions, /export const updateCampaignQuestDefinition = onCall/);
  assert.match(functions, /questDefinitionChangesProgression/);
  assert.match(functions, /participantes\. Objetivos, pré-requisitos e recompensas não podem ser alterados/);
});

test("quest completion emits one automation trigger only when a quest becomes completed", () => {
  assert.match(ui, /emitAutomationEvent\("quest_completed"/);
  assert.match(ui, /result\.status === "completed"/);
  assert.match(ui, /previousProgress\?\.status !== "completed"/);
  assert.match(ui, /questProgress:\s*\{ \.\.\.result \}/);
});
