import test from "node:test";
import assert from "node:assert/strict";

import {
  createAutomation,
  createAction,
  runAutomation,
  validateAutomation
} from "../src/automation/automation.js";
import {
  applyCondition,
  getActiveConditions
} from "../src/conditions/conditions.js";
import {
  applyEffect,
  getActiveEffects
} from "../src/effects/effects.js";
import {
  createStatus,
  changeResource,
  getResourcePercentage
} from "../src/status/status.js";
import {
  createDefaultRuleSet,
  addRule,
  evaluateRuleSet,
  exportRuleSet,
  importRuleSet
} from "../src/rules/rules.js";
import { createMapCollection, validateMap } from "../src/maps/maps.js";
import { createTokenCollection, validateToken } from "../src/tokens/tokens.js";

test("automation validates and applies an XP action", () => {
  const automation = createAutomation({
    name: "Recompensa de teste",
    trigger: "manual",
    actions: [createAction("add_xp", { amount: 25 })]
  });
  const validation = validateAutomation(automation);
  assert.equal(validation.valid, true);

  const state = { character: { xp: 10 } };
  const result = runAutomation(automation, { trigger: "manual", state });

  assert.equal(result.executed, true);
  assert.equal(state.character.xp, 35);
});

test("conditions can be applied and retrieved", () => {
  const target = { conditions: [] };
  const result = applyCondition(target, {
    name: "Atordoado",
    type: "custom",
    duration: 2
  });

  assert.equal(result.applied, true);
  assert.equal(getActiveConditions(target).length, 1);
});

test("effects can be applied and retrieved", () => {
  const target = { effects: [] };
  const result = applyEffect(target, {
    name: "Força ampliada",
    type: "buff",
    duration: 3
  });

  assert.equal(result.applied, true);
  assert.equal(getActiveEffects(target).length, 1);
});

test("resource changes respect their minimum and maximum", () => {
  const status = createStatus({
    resources: [{
      id: "health",
      name: "Vida",
      current: 80,
      maximum: 100
    }]
  });

  changeResource(status, "health", -30, "Dano de teste");
  assert.equal(status.resources[0].current, 50);
  assert.equal(getResourcePercentage(status.resources[0]), 50);

  changeResource(status, "health", -100, "Dano excessivo");
  assert.equal(status.resources[0].current, 0);
});




test("rule sets survive JSON export and import", () => {
  const initial = createDefaultRuleSet();
  const withRule = addRule(initial, {
    name: "Regra de teste",
    description: "Regra automatizada de validação"
  });
  const restored = importRuleSet(exportRuleSet(withRule));

  assert.equal(restored.rules.length, withRule.rules.length);
  assert.equal(restored.rules[0].name, "Regra de teste");

  const evaluation = evaluateRuleSet(restored, {});
  assert.deepEqual(evaluation.matchedRules, [restored.rules[0].id]);
});


test("maps can be created, updated and deleted in the map engine", () => {
  const maps = createMapCollection();
  const map = maps.create({ name: "Floresta de teste", ownerId: "user-1" });

  assert.equal(validateMap(map).valid, true);
  assert.equal(maps.getAll({ ownerId: "user-1" }).length, 1);

  const updated = maps.update(map.id, { name: "Floresta antiga" });
  assert.equal(updated.name, "Floresta antiga");
  assert.equal(maps.delete(map.id), true);
  assert.equal(maps.getAll().length, 0);
});

test("tokens can be created, updated and deleted in the token engine", () => {
  const tokens = createTokenCollection();
  const token = tokens.create({ name: "Guardião", ownerId: "user-1" });

  assert.equal(validateToken(token).valid, true);
  assert.equal(tokens.get(token.id).name, "Guardião");

  const updated = tokens.update(token.id, { name: "Guardião ancestral" });
  assert.equal(updated.name, "Guardião ancestral");
  assert.equal(tokens.delete(token.id), true);
  assert.equal(tokens.getAll().length, 0);
});
