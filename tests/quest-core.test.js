import test from "node:test";
import assert from "node:assert/strict";
import {
  applyParticipantQuestProgress,
  initializeParticipantQuestProgress,
  validateQuestRewardClaim
} from "../functions/src/quest-core.js";

function baseQuest() {
  return {
    id: "quest-1",
    campaignId: "campaign-1",
    objectives: [
      { id: "clue", target: 1, dependencies: [], required: true },
      { id: "archive", target: 2, dependencies: ["clue"], required: true },
      { id: "optional", target: 1, dependencies: [], required: false }
    ],
    rewards: [
      { type: "xp", amount: 100, name: "XP" },
      { type: "currency", amount: 25, name: "Gold" }
    ]
  };
}

test("participant progress starts independently with the initial objective graph", () => {
  const progress = initializeParticipantQuestProgress(baseQuest(), "player-1", 100);
  assert.equal(progress.status, "active");
  assert.deepEqual(progress.completedObjectives, []);
  assert.deepEqual(progress.objectiveProgress, {
    clue: 0,
    archive: 0,
    optional: 0
  });
  assert.equal(progress.userId, "player-1");
});

test("initial objective completion resolves dependencies even when objectives are out of order", () => {
  const ordered = {
    ...baseQuest(),
    objectives: [
      { id: "third", target: 1, progress: 1, dependencies: ["second"], required: true },
      { id: "second", target: 1, progress: 1, dependencies: ["first"], required: true },
      { id: "first", target: 1, progress: 1, dependencies: [], required: true }
    ]
  };
  const progress = initializeParticipantQuestProgress(ordered, "player-1", 100);
  assert.deepEqual(new Set(progress.completedObjectives), new Set(["first", "second", "third"]));
});

test("objective progression enforces dependencies and completes the participant quest", () => {
  const quest = baseQuest();
  let progress = initializeParticipantQuestProgress(quest, "player-1", 100);
  assert.throws(() => applyParticipantQuestProgress(
    quest, progress, "archive", { mode: "increment" }, 200
  ), /bloqueado/);

  progress = applyParticipantQuestProgress(
    quest, progress, "clue", { mode: "complete" }, 300
  );
  assert.deepEqual(progress.completedObjectives, ["clue"]);
  progress = applyParticipantQuestProgress(
    quest, progress, "archive", { mode: "increment", amount: 1 }, 400
  );
  assert.equal(progress.status, "active");
  assert.equal(progress.objectiveProgress.archive, 1);
  progress = applyParticipantQuestProgress(
    quest, progress, "archive", { mode: "complete" }, 500
  );
  assert.equal(progress.status, "completed");
  assert.deepEqual(new Set(progress.completedObjectives), new Set(["clue", "archive"]));
});

test("objective progression rejects replay, backwards progress and oversized requests", () => {
  const quest = baseQuest();
  let progress = initializeParticipantQuestProgress(quest, "player-1");
  progress = applyParticipantQuestProgress(quest, progress, "clue", { mode: "complete" });
  assert.throws(() => applyParticipantQuestProgress(
    quest, progress, "clue", { mode: "complete" }
  ), /já foi concluído/);
  assert.throws(() => applyParticipantQuestProgress(
    quest, progress, "archive", { mode: "set", value: -1 }
  ), /só pode avançar/);
  assert.throws(() => applyParticipantQuestProgress(
    quest, progress, "archive", { mode: "increment", amount: 1000001 }
  ), /limitado/);
});

test("reward claims validate completed progress and limit each claim to one time", () => {
  const quest = baseQuest();
  const progress = {
    status: "completed",
    rewardClaimed: false
  };
  assert.equal(validateQuestRewardClaim(quest, progress).length, 2);
  assert.throws(() => validateQuestRewardClaim(quest, {
    ...progress,
    status: "active"
  }), /Conclua/);
  assert.throws(() => validateQuestRewardClaim(quest, {
    ...progress,
    rewardClaimed: true
  }), /já foram/);
});
