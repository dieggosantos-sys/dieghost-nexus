import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const board = readFileSync(new URL("../src/virtual-table/board.js", import.meta.url), "utf8");
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

test("campaign board loads active members to target individual fog exploration", () => {
  assert.match(board, /listCampaignParticipants\(campaign\.id, user\.uid\)/);
  assert.match(board, /campaignParticipantsById\.set\(campaign\.id, participants\)/);
  assert.match(board, /const fogTargets = map\.campaignId/);
  assert.match(board, /selectedFogUserId/);
});

test("board shows the selected player's fog view while players see only their own exploration", () => {
  assert.match(board, /getFogView\(fog, targetFogUserId, "player"\)/);
  assert.match(board, /getFogView\(fog, user\.uid, fogRole\)/);
  assert.match(board, /fogView\.revealed\.includes/);
  assert.match(board, /visibilityMode === "individual"/);
});

test("only campaign managers receive Fog of War editing controls", () => {
  assert.match(board, /const isFogManager = !map\.campaignId/);
  assert.match(board, /if \(isFogManager\) \{/);
  assert.match(board, /if \(!isFogManager\) return;/);
  assert.match(board, /dnFogVisibilityMode/);
  assert.match(board, /dnFogPlayer/);
});

test("individual fog painting changes only the selected player's state", () => {
  assert.match(board, /setFogCellForUser\(fogDraft\.state, fogDraft\.targetUserId/);
  assert.match(board, /revealFogAreaForUser\(fogDraft\.state, fogDraft\.targetUserId/);
  assert.match(board, /hideFogAreaForUser\(fogDraft\.state, fogDraft\.targetUserId/);
  assert.match(board, /resetFogForUser\(fog, targetFogUserId\)/);
  assert.match(board, /revealAllFogForUser\(fog, targetFogUserId\)/);
});

test("Firestore allows campaign map fog updates only to managers", () => {
  assert.match(rules, /match \/maps\/{mapId}/);
  assert.match(rules, /function fogMetadataIsManagerOnly/);
  assert.match(rules, /hasCampaignPermission\(oldData\.campaignId, 'maps\.edit'\)/);
  assert.match(rules, /function mapVisibilityIsManagerOnly/);
  assert.match(rules, /fogMetadataIsManagerOnly\(resource\.data, request\.resource\.data\)/);
});
