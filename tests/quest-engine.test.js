import test from "node:test";
import assert from "node:assert/strict";
import {
  claimQuestRewards,
  createQuest,
  failQuest,
  getVisibleObjectives,
  updateQuestObjective
} from "../src/quests/quest-engine.js";

function quest() {
  return createQuest({
    id: "quest-1",
    campaignId: "campaign-1",
    title: "Find the missing map",
    objectives: [
      { id: "clue", title: "Find a clue", type: "checkbox" },
      { id: "archive", title: "Search the archive", type: "counter", target: 2, dependencies: ["clue"] },
      { id: "return", title: "Return to the patron", type: "checkbox", dependencies: ["archive"] }
    ],
    rewards: [
      { type: "xp", amount: 200, name: "Experience" },
      { type: "currency", amount: 50, name: "Gold" }
    ]
  });
}

test("quest creation validates objective dependencies and unlocks only the first stage", () => {
  const record = quest();
  assert.equal(record.status, "available");
  assert.equal(record.objectives[0].status, "available");
  assert.equal(record.objectives[1].status, "locked");
  assert.equal(record.objectives[2].status, "locked");
});

test("quest records retain campaign-level prerequisites", () => {
  const record = createQuest({
    id: "quest-next",
    campaignId: "campaign-1",
    title: "The next chapter",
    prerequisites: ["quest-first", "quest-side"]
    ,
    objectives: [{ id: "start", title: "Begin" }]
  });
  assert.deepEqual(record.prerequisites, ["quest-first", "quest-side"]);
});

test("co-GMs can view hidden quest objectives with the other campaign managers", () => {
  const record = createQuest({
    id: "quest-secret",
    title: "Hidden route",
    objectives: [
      { id: "public", title: "Find the entrance" },
      { id: "secret", title: "Secret passage", hidden: true }
    ]
  });
  assert.equal(getVisibleObjectives(record, { role: "co_gm" }).length, 2);
  assert.equal(getVisibleObjectives(record, { role: "player" }).length, 1);
  const gmOnly = createQuest({
    id: "quest-gm",
    title: "GM mission",
    objectives: [{ id: "gm-secret", title: "Secret", visibility: "gm" }]
  });
  assert.equal(getVisibleObjectives(gmOnly, { role: "player" }).length, 0);
  assert.equal(getVisibleObjectives(gmOnly, { role: "co_gm" }).length, 1);
});

test("quest dependency graph rejects missing references and cycles", () => {
  assert.throws(() => createQuest({
    id: "quest-bad",
    title: "Bad quest",
    objectives: [
      { id: "a", title: "A", dependencies: ["missing"] }
    ]
  }), /referências inválidas/);
  assert.throws(() => createQuest({
    id: "quest-cycle",
    title: "Cycle",
    objectives: [
      { id: "a", title: "A", dependencies: ["b"] },
      { id: "b", title: "B", dependencies: ["a"] }
    ]
  }), /ciclo/);
});

test("progression respects locked objectives and unlocks dependent stages", () => {
  let record = quest();
  assert.throws(() => updateQuestObjective(record, "archive", { mode: "increment" }), /bloqueado/);
  record = updateQuestObjective(record, "clue", { mode: "complete" });
  assert.equal(record.objectives[1].status, "available");
  record = updateQuestObjective(record, "archive", { mode: "increment", amount: 1 });
  assert.equal(record.objectives[1].progress, 1);
  record = updateQuestObjective(record, "archive", { mode: "increment", amount: 5 });
  assert.equal(record.objectives[1].progress, 2);
  assert.equal(record.objectives[2].status, "available");
});

test("required objectives complete the quest and rewards can be claimed only once", () => {
  let record = quest();
  record = updateQuestObjective(record, "clue", { mode: "complete" });
  record = updateQuestObjective(record, "archive", { mode: "complete" });
  record = updateQuestObjective(record, "return", { mode: "complete" });
  assert.equal(record.status, "completed");
  const result = claimQuestRewards(record, { now: 999 });
  assert.equal(result.quest.rewardClaimed, true);
  assert.equal(result.rewards.length, 2);
  assert.throws(() => claimQuestRewards(result.quest), /já foram reivindicadas/);
});

test("failed quests reject future progress and reward claims", () => {
  const failed = failQuest(quest(), 123);
  assert.equal(failed.status, "failed");
  assert.throws(() => updateQuestObjective(failed, "clue", { mode: "complete" }));
  assert.throws(() => claimQuestRewards(failed));
});

test("quest objective and reward limits reject malformed values", () => {
  assert.throws(() => createQuest({
    id: "bad-target", title: "Invalid target",
    objectives: [{ id: "a", title: "A", target: -1 }]
  }));
  assert.throws(() => createQuest({
    id: "bad-reward", title: "Invalid reward",
    objectives: [{ id: "a", title: "A" }],
    rewards: [{ type: "xp", amount: -4 }]
  }));
});

test("imported progress cannot complete an objective before its prerequisites", () => {
  let record = createQuest({
    id: "quest-imported",
    title: "Imported dependency order",
    objectives: [
      {
        id: "follow-up",
        title: "Return the report",
        type: "checkbox",
        progress: 1,
        dependencies: ["first"]
      },
      {
        id: "first",
        title: "Find the evidence",
        type: "checkbox"
      }
    ]
  });
  assert.equal(record.objectives[0].status, "locked");
  record = updateQuestObjective(record, "first", { mode: "complete" });
  assert.equal(record.objectives[0].status, "completed");
});

test("quest reward definitions preserve currency, item and rank identifiers", () => {
  const record = createQuest({
    id: "quest-reward-metadata",
    title: "Reward metadata",
    objectives: [{ id: "complete", title: "Complete", type: "checkbox" }],
    rewards: [
      { type: "currency", currency: "silver", amount: 10, name: "Silver" },
      { type: "item", itemId: "moon-stone", amount: 2, name: "Moon Stone" },
      { type: "rank", rank: "Elite", amount: 0, name: "Elite Rank" }
    ]
  });
  assert.equal(record.rewards[0].currency, "silver");
  assert.equal(record.rewards[1].itemId, "moon-stone");
  assert.equal(record.rewards[2].rank, "Elite");
  assert.throws(() => createQuest({
    id: "bad-currency",
    title: "Invalid currency",
    objectives: [{ id: "complete", title: "Complete" }],
    rewards: [{ type: "currency", currency: "../gold", amount: 1 }]
  }));
});
