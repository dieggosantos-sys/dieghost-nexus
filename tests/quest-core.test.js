import test from "node:test";
import assert from "node:assert/strict";
import {
  applyParticipantQuestProgress,
  initializeParticipantQuestProgress,
  questDefinitionChangesProgression,
  validateQuestDefinition,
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


test("quest definition validation bounds objective graphs and reward payloads", () => {
  const definition = validateQuestDefinition({
    title: "A new chapter",
    description: "A bounded quest definition.",
    category: "main",
    visibility: "campaign",
    prerequisites: ["quest-first"],
    objectives: [
      { id: "start", title: "Begin", type: "checkbox", target: 1 },
      { id: "finish", title: "Finish", type: "counter", target: 3, dependencies: ["start"] }
    ],
    rewards: [{ type: "xp", amount: 100, name: "Experience" }]
  }, "quest-next");
  assert.equal(definition.title, "A new chapter");
  assert.equal(definition.objectives.length, 2);
  assert.equal(definition.rewards[0].amount, 100);
  assert.equal(questDefinitionChangesProgression(definition, {
    ...definition,
    objectives: [{ id: "replacement", title: "Different", target: 1 }]
  }), true);
  assert.equal(questDefinitionChangesProgression(definition, {
    ...definition,
    title: "A renamed chapter"
  }), false);
});

test("quest definition validation rejects duplicate, cyclic and oversized dependencies", () => {
  assert.throws(() => validateQuestDefinition({
    title: "Duplicate",
    objectives: [
      { id: "same", title: "One" },
      { id: "same", title: "Two" }
    ],
    rewards: []
  }, "quest-bad"), /duplicados/);

  assert.throws(() => validateQuestDefinition({
    title: "Cycle",
    objectives: [
      { id: "a", title: "A", dependencies: ["b"] },
      { id: "b", title: "B", dependencies: ["a"] }
    ],
    rewards: []
  }, "quest-bad"), /ciclo/);

  assert.throws(() => validateQuestDefinition({
    title: "Too many",
    objectives: Array.from({ length: 51 }, (_, i) => ({
      id: `obj-${i}`,
      title: "Objective"
    })),
    rewards: []
  }, "quest-bad"), /1 a 50/);
});
