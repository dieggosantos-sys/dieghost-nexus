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
