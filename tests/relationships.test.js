import test from "node:test";
import assert from "node:assert/strict";
import {
  adjustRelationship,
  createRelationshipNetwork,
  getRelationship,
  getRelationshipsFor,
  getRelationshipSummary,
  removeRelationship,
  setRelationship,
  validateRelationshipNetwork
} from "../src/relationships/relationships.js";

test("relationship network starts valid", () => {
  assert.equal(validateRelationshipNetwork(createRelationshipNetwork()).valid, true);
});

test("relationship records preserve display names for the campaign graph", () => {
  const network = setRelationship(createRelationshipNetwork(), {
    fromId: "character-1",
    toId: "npc-1",
    fromName: "Kael",
    toName: "The Archivist",
    trust: 25
  });
  const relation = getRelationship(network, "character-1", "npc-1");
  assert.equal(relation.fromName, "Kael");
  assert.equal(relation.toName, "The Archivist");
});

test("relationships are directional and can be updated", () => {
  let network = setRelationship(createRelationshipNetwork(), {
    id: "r1", fromId: "hero", toId: "npc", trust: 30, affection: 20
  });
  assert.equal(getRelationship(network, "hero", "npc").trust, 30);
  assert.equal(getRelationship(network, "npc", "hero"), null);
  network = adjustRelationship(network, "hero", "npc", { trust: 20, respect: 40 });
  assert.equal(getRelationship(network, "hero", "npc").trust, 50);
  assert.equal(getRelationship(network, "hero", "npc").respect, 40);
});

test("relationship values are clamped", () => {
  const network = setRelationship(createRelationshipNetwork(), {
    fromId: "a", toId: "b", trust: 500, fear: -5, respect: -500
  });
  const relation = getRelationship(network, "a", "b");
  assert.equal(relation.trust, 100);
  assert.equal(relation.fear, 0);
  assert.equal(relation.respect, -100);
});

test("relationship summary classifies social standing", () => {
  assert.equal(getRelationshipSummary({ trust: 90, affection: 90, respect: 90, fear: 0 }).status, "devoted");
  assert.equal(getRelationshipSummary({ trust: -90, affection: -90, respect: -90, fear: 90 }).status, "hostile");
});

test("relationship network can filter incoming and outgoing links", () => {
  let network = createRelationshipNetwork();
  network = setRelationship(network, { fromId: "a", toId: "b" });
  network = setRelationship(network, { fromId: "c", toId: "a" });
  assert.equal(getRelationshipsFor(network, "a", "outgoing").length, 1);
  assert.equal(getRelationshipsFor(network, "a", "incoming").length, 1);
  assert.equal(getRelationshipsFor(network, "a").length, 2);
});

test("self relationships are rejected and links can be removed", () => {
  assert.throws(() => setRelationship(createRelationshipNetwork(), {
    fromId: "a", toId: "a"
  }), /consigo mesmo/);
  let network = setRelationship(createRelationshipNetwork(), {
    id: "r", fromId: "a", toId: "b"
  });
  network = removeRelationship(network, "r");
  assert.equal(network.relationships.length, 0);
});
