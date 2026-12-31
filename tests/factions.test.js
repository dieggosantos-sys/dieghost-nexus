import test from "node:test";
import assert from "node:assert/strict";
import {
  addFactionMember,
  adjustFactionRelation,
  changeFactionInfluence,
  createFaction,
  createFactionNetwork,
  getFactionRelation,
  getFactionStanding,
  removeFactionMember,
  setFactionRelation,
  validateFactionNetwork
} from "../src/factions/factions.js";

function setup() {
  return createFactionNetwork({
    factions: [
      createFaction({ id: "guild", name: "Guild", influence: 40 }),
      createFaction({ id: "crown", name: "Crown" })
    ]
  });
}

test("faction network creates and validates factions", () => {
  assert.equal(validateFactionNetwork(setup()).valid, true);
});

test("reputation score maps to standing tiers", () => {
  assert.equal(getFactionStanding(-80), "hostile");
  assert.equal(getFactionStanding(-20), "unfriendly");
  assert.equal(getFactionStanding(0), "neutral");
  assert.equal(getFactionStanding(40), "friendly");
  assert.equal(getFactionStanding(80), "allied");
});

test("faction relations can be set and adjusted within bounds", () => {
  let network = setFactionRelation(setup(), "guild", "crown", 60, "Treaty");
  assert.deepEqual(getFactionRelation(network, "guild", "crown"), {
    value: 60, standing: "allied", note: "Treaty"
  });
  network = adjustFactionRelation(network, "guild", "crown", 80);
  assert.equal(getFactionRelation(network, "guild", "crown").value, 100);
  assert.throws(() => setFactionRelation(network, "guild", "guild", 0), /consigo mesma/);
});

test("members can be added and removed with duplicate protection", () => {
  let network = addFactionMember(setup(), "guild", {
    id: "m1", name: "Hero", characterId: "hero-1"
  });
  assert.equal(network.factions[0].members.length, 1);
  assert.throws(() => addFactionMember(network, "guild", {
    id: "m2", characterId: "hero-1"
  }), /já pertence/);
  network = removeFactionMember(network, "guild", "m1");
  assert.equal(network.factions[0].members.length, 0);
});

test("faction influence is clamped between zero and one hundred", () => {
  let network = changeFactionInfluence(setup(), "guild", 90);
  assert.equal(network.factions[0].influence, 100);
  network = changeFactionInfluence(network, "guild", -500);
  assert.equal(network.factions[0].influence, 0);
});

test("unknown faction references are rejected", () => {
  assert.throws(() => setFactionRelation(setup(), "unknown", "crown", 10), /não encontrada/);
});
