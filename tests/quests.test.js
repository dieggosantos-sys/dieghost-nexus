import test from "node:test";
import assert from "node:assert/strict";
import {
  abandonQuest,
  canStartQuest,
  completeQuest,
  createQuest,
  getQuestProgress,
  getVisibleObjectives,
  startQuest,
  updateObjectiveProgress,
  validateQuest
} from "../src/quests/quests.js";

test("quest defaults and validation", () => {
  const quest = createQuest({ title: "Find the relic" });
  assert.equal(quest.status, "available");
  assert.equal(validateQuest(quest).valid, true);
});

test("quest prerequisites gate starting", () => {
  const quest = createQuest({ prerequisites: ["q1", "q2"] });
  assert.equal(canStartQuest(quest, ["q1"]), false);
  assert.equal(canStartQuest(quest, ["q1", "q2"]), true);
  assert.equal(startQuest(quest, ["q1", "q2"], 500).startedAt, 500);
});

test("objective progress is bounded and completion is calculated", () => {
  let quest = startQuest(createQuest({
    objectives: [{ id: "kill", title: "Defeat enemies", target: 3 }]
  }));
  quest = updateObjectiveProgress(quest, "kill", 2);
  assert.equal(quest.objectives[0].completed, false);
  quest = updateObjectiveProgress(quest, "kill", 5);
  assert.equal(quest.objectives[0].progress, 3);
  assert.equal(getQuestProgress(quest).readyToComplete, true);
});

test("required objectives gate quest completion but optional objectives do not", () => {
  let quest = startQuest(createQuest({
    objectives: [
      { id: "main", target: 1 },
      { id: "bonus", target: 1, optional: true }
    ]
  }));
  assert.throws(() => completeQuest(quest), /objetivos obrigatórios/);
  quest = updateObjectiveProgress(quest, quest.objectives[0].id, 1);
  const done = completeQuest(quest, 900);
  assert.equal(done.status, "completed");
  assert.equal(done.completedAt, 900);
});

test("hidden objectives are only visible to GM and owner", () => {
  const quest = createQuest({
    objectives: [{ id: "secret", hidden: true }, { id: "open", hidden: false }]
  });
  assert.deepEqual(getVisibleObjectives(quest, { role: "player" }).map(x => x.id), ["open"]);
  assert.equal(getVisibleObjectives(quest, { role: "gm" }).length, 2);
});

test("active quests can be abandoned", () => {
  const active = startQuest(createQuest());
  assert.equal(abandonQuest(active).status, "abandoned");
});

test("quest completion requires active state", () => {
  assert.throws(() => completeQuest(createQuest()), /não está ativa/);
});
