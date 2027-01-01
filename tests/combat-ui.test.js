import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const combat = readFileSync(new URL("../src/combat/combat.js", import.meta.url), "utf8");

test("combat workspace is mounted from the combat engine and campaign picker uses user campaigns", () => {
  assert.match(combat, /export function mountCombat\(\{ container, user \}\)/);
  assert.match(combat, /listCampaignsForUser\(user\.uid\)/);
  assert.match(combat, /saveCombat\(user\.uid, combat\)/);
  assert.match(combat, /getCombats\(user\.uid\)/);
});

test("combat workspace supports participant setup and initiative", () => {
  assert.match(combat, /dnCombatParticipantForm/);
  assert.match(combat, /addParticipant\(combat/);
  assert.match(combat, /rollInitiative\(combat,roll\)/);
  assert.match(combat, /rollAllInitiatives/);
  assert.match(combat, /startCombat/);
});

test("combat workspace connects turns, attacks, healing, energy and status management", () => {
  assert.match(combat, /nextTurn/);
  assert.match(combat, /performAction\(combat/);
  assert.match(combat, /applyDamage/);
  assert.match(combat, /healParticipant/);
  assert.match(combat, /changeEnergy/);
  assert.match(combat, /applyStatus/);
  assert.match(combat, /removeStatus/);
  assert.match(combat, /finishCombat/);
});

test("combat mutations are saved to the combat session and rolled back on save failure", () => {
  assert.match(combat, /async function mutateSelected\(operation, successMessage\)/);
  assert.match(combat, /const snapshot = clone\(selectedCombat\)/);
  assert.match(combat, /await saveSelected\(successMessage\)/);
  assert.match(combat, /await updateCombat\(user\.uid, selectedCombat\.id, selectedCombat\)/);
  assert.match(combat, /selectedCombat = snapshot/);
});

test("combat engine emits live automation events for lifecycle and participant changes", () => {
  const triggers = [
    "combat_start", "combat_end", "turn_start", "turn_end",
    "damage_received", "healing_received", "status_applied", "status_removed"
  ];
  for (const trigger of triggers) {
    assert.ok(
      combat.includes('"'+trigger+'"'),
      `Combat engine is missing the ${trigger} event.`
    );
  }
  assert.match(combat, /character: participant \|\| \{\}/);
  assert.match(combat, /inventory: participant\?\.inventory/);
});

test("combat persistence identifies the creator and uses private or GM campaign visibility", () => {
  assert.match(combat, /visibility: cleanText\(data\.campaignId, 150\) \? "gm" : "private"/);
  assert.match(combat, /ownerId: userId,\s*createdBy: userId/);
  assert.match(combat, /collection\(db, COLLECTION\)/);
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /match \/combatSessions\/{combatId}/);
  assert.match(rules, /hasCampaignPermission\(request\.resource\.data\.campaignId, 'combat\.manage'\)/);
  assert.match(rules, /data\.visibility in \['private', 'gm'\]/);
});
