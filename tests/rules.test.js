import test from "node:test";
import assert from "node:assert/strict";
import {
  MERGE_STRATEGIES,
  addRule,
  createDefaultRuleSet,
  createRule,
  createRuleCondition,
  createRuleModule,
  createRuleSet,
  evaluateRule,
  evaluateRuleCondition,
  evaluateRuleSet,
  exportRuleSet,
  getEnabledRules,
  importRuleSet,
  mergeRuleSets,
  removeRule,
  setRuleModuleEnabled,
  updateRule,
  validateRuleSet
} from "../src/rules/rules.js";

test("rule conditions evaluate supported operators", () => {
  const context = { actor: { hp: 25, tags: ["boss", "undead"], title: "Warden" } };
  const cases = [
    ["equals", 25, true],
    ["greater", 20, true],
    ["greater_equal", 25, true],
    ["less", 30, true],
    ["less_equal", 25, true],
    ["contains", "Ward", true],
    ["includes", "undead", true],
    ["not_equals", 10, true],
    ["not_contains", "Knight", true],
    ["not_includes", "human", true],
    ["exists", null, true]
  ];
  for (const [operator, value, expected] of cases) {
    const path = operator === "contains" || operator === "not_contains"
      ? "actor.title"
      : operator === "includes" || operator === "not_includes"
        ? "actor.tags" : operator === "exists" ? "actor.hp" : "actor.hp";
    assert.equal(evaluateRuleCondition(
      createRuleCondition({ path, operator, value }), context
    ), expected, operator);
  }
});

test("rule path traversal blocks prototype-related properties", () => {
  assert.equal(evaluateRuleCondition({
    path: "actor.constructor.prototype", operator: "exists", enabled: true
  }, { actor: {} }), false);
});

test("disabled conditions do not prevent a rule from matching", () => {
  assert.equal(evaluateRuleCondition({
    path: "missing.value", operator: "equals", value: 1, enabled: false
  }, {}), true);
});

test("condition mode supports all and any", () => {
  const conditions = [
    { path: "hp", operator: "greater", value: 50, enabled: true },
    { path: "mana", operator: "greater", value: 10, enabled: true }
  ];
  assert.equal(evaluateRule({
    id: "r1", enabled: true, conditionMode: "all",
    conditions, actions: [{ type: "damage", enabled: true }]
  }, { hp: 40, mana: 20 }).matched, false);
  assert.equal(evaluateRule({
    id: "r2", enabled: true, conditionMode: "any",
    conditions, actions: [{ type: "damage", enabled: true }]
  }, { hp: 40, mana: 20 }).matched, true);
});

test("rule set evaluation respects enabled modules and priority", () => {
  const low = createRule({ id: "low", name: "Low", priority: 1,
    conditions: [], actions: [{ type: "heal" }] });
  const high = createRule({ id: "high", name: "High", priority: 10,
    conditions: [], actions: [{ type: "damage" }] });
  const disabled = createRule({ id: "off", name: "Off", enabled: false,
    conditions: [], actions: [{ type: "remove" }] });
  const module = createRuleModule({ id: "mod", ruleIds: ["high"], enabled: false });
  const set = createRuleSet({ name: "Test System", rules: [low, high, disabled], modules: [module] });
  assert.deepEqual(getEnabledRules(set).map(rule => rule.id), ["low"]);
  const activated = setRuleModuleEnabled(set, "mod", true);
  assert.deepEqual(getEnabledRules(activated).map(rule => rule.id), ["high", "low"]);
  assert.deepEqual(evaluateRuleSet(activated, {}).matchedRules, ["high", "low"]);
});

test("rule CRUD maintains references and rejects duplicate IDs", () => {
  const set = createRuleSet({ name: "My System" });
  const withRule = addRule(set, { id: "attack", name: "Attack" });
  assert.throws(() => addRule(withRule, { id: "attack", name: "Duplicate" }), /duplicada/);
  const changed = updateRule(withRule, "attack", { name: "Strong attack" });
  assert.equal(changed.rules[0].name, "Strong attack");
  const removed = removeRule(changed, "attack");
  assert.equal(removed.rules.length, 0);
});

test("rule set composition supports append, override and reject", () => {
  const base = createRuleSet({ name: "Base", rules: [{ id: "same", name: "Original" }] });
  const extra = createRuleSet({ name: "Extra", rules: [{ id: "same", name: "Replacement" }] });
  const appended = mergeRuleSets(base, [extra], MERGE_STRATEGIES.APPEND);
  assert.equal(appended.rules.length, 2);
  const overridden = mergeRuleSets(base, [extra], MERGE_STRATEGIES.OVERRIDE);
  assert.equal(overridden.rules[0].name, "Replacement");
  assert.throws(() => mergeRuleSets(base, [extra], MERGE_STRATEGIES.REJECT), /duplicada/);
});

test("rule sets validate and round-trip through JSON", () => {
  const set = createDefaultRuleSet();
  const validation = validateRuleSet(set);
  assert.equal(validation.valid, true, validation.errors.join("; "));
  const restored = importRuleSet(exportRuleSet(set));
  assert.equal(restored.name, set.name);
  assert.equal(restored.engineVersion, set.engineVersion);
});

test("invalid imported JSON is rejected", () => {
  assert.throws(() => importRuleSet("{invalid"), /JSON/);
});
