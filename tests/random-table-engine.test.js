import test from "node:test";
import assert from "node:assert/strict";
import {
  createRandomTable, drawRandomEntry, drawRandomTable,
  exportRandomTable, importRandomTable, resolveNestedRandomResult,
  validateRandomTable
} from "../src/random-tables/random-table-engine.js";

function table() {
  return createRandomTable({
    id: "weather",
    name: "Weather",
    entries: [
      { id: "sun", result: "Sunny", weight: 1 },
      { id: "rain", result: "Rain", weight: 3 },
      { id: "storm", result: "Storm", weight: 0 }
    ]
  });
}

test("random table validates positive weighted entries", () => {
  assert.equal(validateRandomTable(table()).valid, true);
  assert.equal(validateRandomTable(createRandomTable({ name: "Empty" })).valid, false);
});

test("weighted drawing follows cumulative weights", () => {
  assert.equal(drawRandomEntry(table(), { rng: () => 0.1 }).entry.id, "sun");
  assert.equal(drawRandomEntry(table(), { rng: () => 0.5 }).entry.id, "rain");
  assert.equal(drawRandomEntry(table(), { rng: () => 0.999 }).entry.id, "rain");
});

test("drawing without replacement never repeats an entry", () => {
  const results = drawRandomTable(table(), {
    count: 2, withoutReplacement: true, rng: () => 0.5
  });
  assert.equal(new Set(results.map(item => item.id)).size, 2);
  assert.throws(() => drawRandomTable(table(), {
    count: 3, withoutReplacement: true
  }), /suficientes/);
});

test("invalid random generator values are rejected", () => {
  assert.throws(() => drawRandomEntry(table(), { rng: () => 1 }), /entre 0 e 1/);
});

test("nested random tables resolve and detect cycles", () => {
  const root = createRandomTable({
    id: "root", name: "Root",
    entries: [{ id: "go", result: "Roll nested", weight: 1, nestedTableId: "child" }]
  });
  const child = createRandomTable({
    id: "child", name: "Child",
    entries: [{ id: "done", result: "Resolved", weight: 1 }]
  });
  assert.equal(resolveNestedRandomResult(root, { child }, { rng: () => 0.1 }).entry.result, "Resolved");
  const cycle = createRandomTable({
    id: "cycle", name: "Cycle",
    entries: [{ id: "again", result: "Again", weight: 1, nestedTableId: "cycle" }]
  });
  assert.throws(() => resolveNestedRandomResult(cycle, { cycle }, { rng: () => 0.1 }), /Ciclo/);
});

test("random table exports and imports through a versioned JSON format", () => {
  const json = exportRandomTable(table());
  const imported = importRandomTable(json);
  assert.equal(imported.name, "Weather");
  assert.equal(imported.entries.length, 3);
  assert.throws(() => importRandomTable("{}"), /incompatível/);
});
