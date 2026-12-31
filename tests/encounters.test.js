import test from "node:test";
import assert from "node:assert/strict";
import {
  addCombatant,
  advanceEncounterTurn,
  createEncounter,
  getCurrentCombatant,
  getEncounterSummary,
  removeCombatant,
  rollInitiative,
  startEncounter,
  updateCombatantHealth,
  validateEncounter
} from "../src/encounters/encounters.js";

test("encounter defaults and validation", () => {
  const encounter = createEncounter({ name: "Ambush" });
  assert.equal(encounter.status, "draft");
  assert.equal(validateEncounter(encounter).valid, true);
});

test("combatants can be added and removed before combat", () => {
  let encounter = addCombatant(createEncounter(), { id: "a", name: "Hero" });
  encounter = addCombatant(encounter, { id: "b", name: "Goblin", team: "enemy" });
  assert.equal(encounter.combatants.length, 2);
  assert.throws(() => addCombatant(encounter, { id: "a" }), /duplicado/);
  assert.equal(removeCombatant(encounter, "a").combatants.length, 1);
});

test("initiative sorts combatants by roll and dexterity", () => {
  let encounter = createEncounter();
  encounter = addCombatant(encounter, { id: "a", name: "A", dexterity: 1 });
  encounter = addCombatant(encounter, { id: "b", name: "B", dexterity: 3 });
  encounter = rollInitiative(encounter, () => 0.5, 20);
  assert.equal(encounter.combatants[0].id, "b");
  assert.equal(encounter.combatants[0].initiative, 14);
});

test("encounter starts and advances turns and rounds", () => {
  let encounter = createEncounter();
  encounter = addCombatant(encounter, { id: "a", team: "ally" });
  encounter = addCombatant(encounter, { id: "b", team: "enemy" });
  encounter = startEncounter(encounter, 1000);
  assert.equal(encounter.status, "active");
  assert.equal(getCurrentCombatant(encounter).id, "a");
  encounter = advanceEncounterTurn(encounter);
  assert.equal(getCurrentCombatant(encounter).id, "b");
  encounter = advanceEncounterTurn(encounter);
  assert.equal(encounter.round, 2);
});

test("health changes clamp values and finish when a side is defeated", () => {
  let encounter = createEncounter();
  encounter = addCombatant(encounter, { id: "hero", team: "ally", maxHealth: 10 });
  encounter = addCombatant(encounter, { id: "enemy", team: "enemy", maxHealth: 5 });
  encounter = startEncounter(encounter);
  encounter = updateCombatantHealth(encounter, "enemy", -10);
  assert.equal(encounter.combatants[1].health, 0);
  assert.equal(encounter.status, "completed");
});

test("preparation health edits do not finish an encounter", () => {
  let encounter = createEncounter();
  encounter = addCombatant(encounter, { id: "hero", team: "ally", maxHealth: 10 });
  encounter = updateCombatantHealth(encounter, "hero", -2);
  assert.equal(encounter.status, "draft");
  assert.equal(encounter.combatants[0].health, 8);
});

test("encounter summary counts teams and defeated combatants", () => {
  let encounter = createEncounter();
  encounter = addCombatant(encounter, { id: "a", team: "ally" });
  encounter = addCombatant(encounter, { id: "b", team: "enemy", health: 0, maxHealth: 5 });
  const summary = getEncounterSummary(encounter);
  assert.equal(summary.allies, 1);
  assert.equal(summary.defeated, 1);
});

test("invalid random source and invalid encounter transitions are rejected", () => {
  const withCombatant = addCombatant(createEncounter(), { id: "test" });
  assert.throws(() => rollInitiative(withCombatant, () => 1), /Gerador/);
  assert.throws(() => advanceEncounterTurn(createEncounter()), /não está ativo/);
});
