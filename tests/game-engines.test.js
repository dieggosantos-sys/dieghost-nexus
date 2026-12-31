import test from "node:test";
import assert from "node:assert/strict";

import {
  createEffect,
  applyEffect,
  processEffects,
  calculateModifiers,
  getModifiedAttribute
} from "../src/effects/effects.js";

import {
  createCondition,
  applyCondition,
  processConditions,
  isImmune
} from "../src/conditions/conditions.js";

import {
  createStatus,
  changeResource,
  recoverAllResources,
  setResourceMaximum
} from "../src/status/status.js";

test("effects process only during their configured phase", () => {
  const target = { health: 20, effects: [] };
  applyEffect(target, {
    name: "Veneno",
    type: "damage",
    damagePerTurn: 3,
    duration: 2,
    tickPhase: "turn_start"
  });

  const end = processEffects(target, "turn_end");
  assert.equal(end.damage, 0);
  assert.equal(target.health, 20);
  assert.equal(target.effects[0].remainingDuration, 2);

  const start = processEffects(target, "turn_start");
  assert.equal(start.damage, 3);
  assert.equal(target.health, 17);
  assert.equal(target.effects[0].remainingDuration, 1);
});

test("effect modifier calculation ignores unsafe attribute keys", () => {
  const modifiers = calculateModifiers([{
    active: true,
    modifiers: [
      { attribute: "strength", operation: "add", value: 2 },
      { attribute: "__proto__", operation: "add", value: 999 },
      { attribute: "constructor", operation: "add", value: 999 }
    ]
  }]);
  assert.equal(getModifiedAttribute(3, "strength", [{
    active: true,
    modifiers: [{ attribute: "strength", operation: "add", value: 2 }]
  }]), 5);
  assert.equal(Object.hasOwn(modifiers, "__proto__"), false);
  assert.equal({}.polluted, undefined);
});

test("condition duration decreases once per processing call and expires", () => {
  const target = { conditions: [] };
  const applied = applyCondition(target, {
    name: "Atordoado",
    duration: 1
  });
  assert.equal(applied.applied, true);
  const result = processConditions(target);
  assert.deepEqual(result.expired, [applied.condition.id]);
  assert.equal(target.conditions.length, 0);
});

test("condition immunity prevents application", () => {
  const target = { conditions: [], immunities: ["physical"] };
  const result = applyCondition(target, {
    name: "Paralisado",
    type: "physical",
    duration: 2
  });
  assert.equal(isImmune(target, result.condition), true);
  assert.equal(result.applied, false);
  assert.equal(target.conditions.length, 0);
});

test("status resource changes remain within limits", () => {
  const status = createStatus();
  const health = status.resources.find(resource => resource.id === "health");
  changeResource(status, health.id, -150, "Dano");
  assert.equal(health.current, 0);
  changeResource(status, health.id, 25, "Cura");
  assert.equal(health.current, 25);
  setResourceMaximum(status, health.id, 20);
  assert.equal(health.current, 20);
});

test("percentage recovery sets resources to the configured percentage", () => {
  const status = createStatus();
  for (const resource of status.resources) resource.current = 10;
  recoverAllResources(status, 50);
  assert.ok(status.resources.every(resource => resource.current === resource.maximum / 2));
});
