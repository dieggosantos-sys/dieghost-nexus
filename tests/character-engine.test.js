import test from "node:test";
import assert from "node:assert/strict";
import {
  createCharacterRecord,
  filterCharacters,
  normalizeCharacterInput,
  sanitizeSheetData,
  updateCharacterRecord,
  validateCharacterInput
} from "../src/characters/character-engine.js";

const campaigns = [{ id: "campaign-1", name: "A Crônica" }];

test("normalizes character fields and applies safe defaults", () => {
  const result = normalizeCharacterInput({ name: "  Kael  ", level: "" });
  assert.equal(result.name, "Kael");
  assert.equal(result.level, 1);
  assert.deepEqual(result.sheetData, {});
});

test("rejects missing owner, short names and unavailable campaigns", () => {
  assert.equal(validateCharacterInput({ name: "A" }, { ownerId: "" }).valid, false);
  assert.equal(validateCharacterInput({ name: "Kael", campaignId: "other" }, {
    ownerId: "user-1",
    campaigns
  }).valid, false);
});

test("creates an owner-scoped character with campaign metadata", () => {
  const record = createCharacterRecord({
    name: "Kael",
    campaignId: "campaign-1",
    sheetData: { hp: 20, tags: ["scout"] }
  }, { ownerId: "user-1", campaigns, now: "2026-12-31T12:00:00.000Z" });

  assert.equal(record.ownerId, "user-1");
  assert.equal(record.campaignName, "A Crônica");
  assert.equal(record.createdAt, "2026-12-31T12:00:00.000Z");
  assert.equal(record.sheetData.hp, 20);
});

test("preserves custom sheet data when profile updates omit it", () => {
  const existing = {
    ownerId: "user-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    name: "Kael",
    sheetData: { health: 24, attributes: { agility: 3 } }
  };

  const updated = updateCharacterRecord(existing, { name: "Kael Mirror" }, {
    ownerId: "user-1"
  });

  assert.deepEqual(updated.sheetData, existing.sheetData);
});

test("does not allow changing owner or creation timestamp during update", () => {
  const existing = {
    ownerId: "user-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    name: "Old"
  };
  const updated = updateCharacterRecord(existing, { name: "New" }, {
    ownerId: "user-1",
    now: "2026-12-31T12:00:00.000Z"
  });

  assert.equal(updated.ownerId, "user-1");
  assert.equal(updated.createdAt, existing.createdAt);
  assert.equal(updated.updatedAt, "2026-12-31T12:00:00.000Z");
  assert.throws(() => updateCharacterRecord(existing, { name: "New" }, {
    ownerId: "other"
  }), /não pertence/);
});

test("rejects unsafe objects, prototype keys and excessive nesting", () => {
  assert.throws(() => sanitizeSheetData(new Date()), /objeto/);
  const unsafe = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => sanitizeSheetData(unsafe), /não permitida/);

  let deep = {};
  let cursor = deep;
  for (let index = 0; index < 10; index += 1) {
    cursor.next = {};
    cursor = cursor.next;
  }
  assert.throws(() => sanitizeSheetData(deep), /profundidade/);
});

test("rejects invalid levels and non-finite sheet values", () => {
  assert.throws(() => normalizeCharacterInput({ name: "Kael", level: 1.5 }), /nível/);
  assert.throws(() => sanitizeSheetData({ hp: Number.POSITIVE_INFINITY }), /número inválido/);
});


test("filters characters by accent-insensitive profile text and campaign", () => {
  const items = [
    { id: "1", name: "Áurea", race: "Élfica", campaignId: "one" },
    { id: "2", name: "Kael", concept: "Investigador", campaignId: "two" },
    { id: "3", name: "Mira", className: "Guerreira", campaignId: "one" }
  ];

  assert.deepEqual(filterCharacters(items, { query: "aurea" }).map(item => item.id), ["1"]);
  assert.deepEqual(filterCharacters(items, { query: "investigador" }).map(item => item.id), ["2"]);
  assert.deepEqual(filterCharacters(items, { campaignId: "one" }).map(item => item.id), ["1", "3"]);
  assert.deepEqual(filterCharacters(items, { query: "guerreira", campaignId: "two" }), []);
  assert.equal(items.length, 3);
});

test("character profiles normalize automation progression, resources and statuses", () => {
  const record = createCharacterRecord({
    name: "Kael",
    level: 3,
    xp: 45,
    totalXP: 245,
    rank: "C",
    attributes: { strength: 4, agility: 3 },
    health: 18,
    maxHealth: 30,
    energy: 7,
    maxEnergy: 12,
    statuses: [{ id: "poison", name: "Veneno" }]
  }, { ownerId: "user-1", now: "2026-12-31T12:00:00.000Z" });

  assert.equal(record.level, 3);
  assert.equal(record.xp, 45);
  assert.equal(record.totalXP, 245);
  assert.equal(record.rank, "C");
  assert.equal(record.health, 18);
  assert.equal(record.maxHealth, 30);
  assert.equal(record.energy, 7);
  assert.equal(record.maxEnergy, 12);
  assert.deepEqual(record.attributes, { strength: 4, agility: 3 });
  assert.equal(record.statuses[0].name, "Veneno");
});

test("character profile updates preserve progression and resource state when omitted", () => {
  const existing = createCharacterRecord({
    name: "Kael",
    level: 5,
    xp: 25,
    totalXP: 500,
    rank: "B",
    health: 12,
    maxHealth: 30,
    energy: 4,
    maxEnergy: 10,
    attributes: { strength: 6 },
    statuses: [{ id: "burn", name: "Queimadura" }]
  }, { ownerId: "user-1", campaigns });

  const updated = updateCharacterRecord(existing, { name: "Kael Mirror" }, {
    ownerId: "user-1",
    campaigns
  });

  assert.equal(updated.level, 5);
  assert.equal(updated.xp, 25);
  assert.equal(updated.totalXP, 500);
  assert.equal(updated.rank, "B");
  assert.equal(updated.health, 12);
  assert.equal(updated.maxHealth, 30);
  assert.equal(updated.energy, 4);
  assert.equal(updated.maxEnergy, 10);
  assert.deepEqual(updated.attributes, { strength: 6 });
  assert.deepEqual(updated.statuses, [{ id: "burn", name: "Queimadura" }]);
});
