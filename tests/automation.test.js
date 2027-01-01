import test from "node:test";
import assert from "node:assert/strict";

import {
  createCondition,
  createAction,
  createAutomation,
  emitAutomationEvent,
  evaluateCondition,
  executeAction,
  runAutomation,
  validateAutomation
} from "../src/automation/automation.js";

test("automation conditions read only own properties", () => {
  const context = { character: { level: 5 } };
  assert.equal(evaluateCondition({
    path: "character.level",
    operator: "greater_equal",
    value: 5
  }, context), true);
  assert.equal(evaluateCondition({
    path: "character.constructor",
    operator: "exists"
  }, context), false);
  assert.equal(evaluateCondition({
    path: "character.__proto__",
    operator: "exists"
  }, context), false);
});

test("condition creation rejects unsafe property paths", () => {
  assert.throws(() => createCondition("character.__proto__.polluted", "exists"), /Caminho/);
  assert.throws(() => createCondition("character.constructor", "exists"), /Caminho/);
  assert.equal(createCondition("character.level", "greater", 2).path, "character.level");
});

test("attribute automation rejects prototype-polluting names", () => {
  const context = { character: { attributes: {} } };
  assert.throws(() => executeAction(createAction("set_attribute", {
    name: "__proto__", value: { polluted: true }
  }), context), /propriedade inválido/i);
  assert.equal({}.polluted, undefined);
});

test("valid automation applies actions to campaign context", () => {
  const automation = createAutomation({
    name: "Recompensa por missão",
    trigger: "quest_completed",
    conditions: [{ path: "mission.rank", operator: "equals", value: "A" }],
    actions: [{ type: "add_xp", params: { amount: 50 } }]
  });
  const context = {
    trigger: "quest_completed",
    mission: { rank: "A" },
    character: { xp: 10 }
  };
  const result = runAutomation(automation, context);
  assert.equal(result.executed, true);
  assert.equal(context.character.xp, 60);
});

test("automation validation rejects unknown actions", () => {
  const result = validateAutomation({
    name: "Teste",
    trigger: "manual",
    conditions: [],
    actions: [{ type: "execute_code" }]
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes("Ação inválida")));
});

test("automation cooldown blocks repeats and allows execution at the deadline", () => {
  const automation = createAutomation({
    name: "Cooldown test",
    trigger: "manual",
    cooldown: 10,
    lastExecutedAt: 1000,
    actions: [{ type: "add_xp", params: { amount: 5 } }]
  });

  const blockedContext = {
    trigger: "manual",
    now: 5000,
    character: { xp: 10 }
  };
  const blocked = runAutomation(automation, blockedContext);
  assert.equal(blocked.executed, false);
  assert.equal(blocked.retryAfterMs, 6000);
  assert.equal(blockedContext.character.xp, 10);

  const availableContext = {
    trigger: "manual",
    now: 11000,
    character: { xp: 10 }
  };
  const available = runAutomation(automation, availableContext);
  assert.equal(available.executed, true);
  assert.equal(available.automation.lastExecutedAt, 11000);
  assert.equal(availableContext.character.xp, 15);
});

test("inventory automation supports structured and legacy array inventories", () => {
  const structured = { inventory: { items: [{ itemId: "potion", name: "Poção", quantity: 2 }] } };
  const added = executeAction(createAction("add_item", {
    itemId: "potion",
    name: "Poção",
    quantity: 3
  }), structured);
  assert.equal(added.success, true);
  assert.equal(structured.inventory.items.length, 1);
  assert.equal(structured.inventory.items[0].quantity, 5);

  const removed = executeAction(createAction("remove_item", {
    itemId: "potion",
    name: "Poção",
    quantity: 2
  }), structured);
  assert.equal(removed.success, true);
  assert.equal(structured.inventory.items[0].quantity, 3);

  const legacy = { inventory: [{ name: "Poção", quantity: 1 }] };
  executeAction(createAction("add_item", { name: "Ração", quantity: 2 }), legacy);
  assert.equal(legacy.inventory.length, 2);
  assert.equal(legacy.inventory[1].name, "Ração");
});


test("gameplay automation events validate known triggers and preserve mutable context", () => {
  const context = {
    state: { character: { health: 20 } },
    event: { damage: 5 }
  };
  const detail = emitAutomationEvent("damage_received", context);

  assert.equal(detail.trigger, "damage_received");
  assert.equal(detail.context, context);
  assert.equal(detail.context.state.character.health, 20);
  assert.ok(Number.isFinite(detail.occurredAt));
  assert.throws(
    () => emitAutomationEvent("unregistered_trigger", {}),
    /Gatilho de automação inválido/
  );
});

test("automation XP updates cumulative XP, level thresholds and rank", () => {
  const context = {
    state: {
      character: {
        level: 1,
        xp: 0,
        totalXP: 0,
        config: {
          maxLevel: 10,
          baseXP: 100,
          xpPerLevel: 50,
          ranks: [
            { name: "E", minLevel: 1 },
            { name: "D", minLevel: 2 },
            { name: "C", minLevel: 3 }
          ]
        }
      }
    }
  };

  const result = executeAction(createAction("add_xp", { amount: 250 }), context);
  assert.equal(result.success, true);
  assert.equal(result.totalXP, 250);
  assert.equal(result.level, 3);
  assert.equal(result.levelsGained, 2);
  assert.equal(context.state.character.xp, 0);
  assert.equal(context.state.character.rank, "C");
});

test("character-only automation actions reject events without a character context", () => {
  assert.throws(
    () => executeAction(createAction("add_xp", { amount: 10 }), { state: {} }),
    /precisa de um personagem no contexto/
  );
  assert.throws(
    () => executeAction(createAction("heal", { amount: 10 }), { state: { character: null } }),
    /precisa de um personagem no contexto/
  );
});
