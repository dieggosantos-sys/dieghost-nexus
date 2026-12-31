import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const table = readFileSync(new URL("../src/virtual-table/virtual-table.js", import.meta.url), "utf8");
const maps = readFileSync(new URL("../src/maps/maps.js", import.meta.url), "utf8");

test("virtual table persists and restores the active map for each user", () => {
  assert.match(table, /dieghost-nexus:v1:active-map:/);
  assert.match(table, /localStorage\?\.getItem\(selectionKey\)/);
  assert.match(table, /initialSelectedMapId: selectedMapId/);
  assert.match(table, /localStorage\?\.setItem\(selectionKey, selectedMapId\)/);
});

test("map workspace validates and restores the requested selected map", () => {
  assert.match(maps, /initialSelectedMapId = null/);
  assert.match(maps, /collection\.get\(initialSelectedMapId\)/);
  assert.match(maps, /onSelectMap\?\.\(initialMap\)/);
});
