import test from "node:test";
import assert from "node:assert/strict";
import {
  createRandomTable,
  drawRandomTable,
  drawRandomTableMany,
  getTableProbability,
  resetRandomTable,
  validateRandomTable
} from "../src/random-tables/random-tables.js";

const table = {
  name: "Encounter table",
  entries: [
    { id: "common", label: "Common", weight: 8 },
    { id: "rare", label: "Rare", weight: 2 }
  ]
};

test("random tables normalize and validate entries", () => {
  assert.equal(createRandomTable(table).entries.length, 2);
  assert.equal(validateRandomTable(table).valid, true);
});

test("weighted probabilities are calculated from active entries", () => {
  assert.equal(getTableProbability(createRandomTable(table), "common"), 0.8);
  assert.equal(getTableProbability(createRandomTable(table), "rare"), 0.2);
});

test("weighted draw respects deterministic random input", () => {
  const common = drawRandomTable(table, () => 0.1);
  const rare = drawRandomTable(table, () => 0.9);
  assert.equal(common.result.id, "common");
  assert.equal(rare.result.id, "rare");
});

test("draw without replacement exhausts entries and can be reset", () => {
  const once = { ...table, drawMode: "without_replacement" };
  const first = drawRandomTable(once, () => 0.1);
  const second = drawRandomTable(first.table, () => 0.1);
  const third = drawRandomTable(second.table, () => 0.1);
  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.equal(third.success, false);
  assert.equal(resetRandomTable(second.table).drawnEntryIds.length, 0);
});

test("multiple draws stop when the table is exhausted", () => {
  const result = drawRandomTableMany({
    ...table, drawMode: "without_replacement"
  }, 5, () => 0.2);
  assert.equal(result.results.length, 2);
  assert.equal(result.remaining, 0);
});

test("random source outside the valid range is rejected", () => {
  assert.throws(() => drawRandomTable(table, () => 1), /entre 0 e 1/);
});

test("disabled and zero-weight entries cannot be selected", () => {
  const result = drawRandomTable({
    entries: [
      { id: "off", weight: 100, enabled: false },
      { id: "zero", weight: 0 },
      { id: "yes", weight: 1 }
    ]
  }, () => 0.5);
  assert.equal(result.result.id, "yes");
});
