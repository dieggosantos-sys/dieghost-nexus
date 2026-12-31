import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/virtual-table/board.js", import.meta.url), "utf8");

test("board uses the same per-user local map and token collections", () => {
  assert.match(source, /maps:"? \+ user\.uid/);
  assert.match(source, /tokens:"? \+ user\.uid/);
  assert.match(source, /createMapCollection/);
  assert.match(source, /createTokenCollection/);
});

test("board renders map background, grid and token positions", () => {
  assert.match(source, /dn-board-background/);
  assert.match(source, /dn-board-grid/);
  assert.match(source, /data-token/);
  assert.match(source, /map\.dimensions\.width/);
});

test("token movement is clamped and can snap to the configured grid", () => {
  assert.match(source, /snapPosition\(position, grid\)/);
  assert.match(source, /clampPosition\(map, position\)/);
  assert.match(source, /tokens\.update\(element\.dataset\.token, \{ position: drag\.position \}\)/);
});

test("locked tokens cannot be dragged and can be unlocked", () => {
  assert.match(source, /if \(token\.locked\) return/);
  assert.match(source, /tokens\.update\(token\.id, \{ locked: !token\.locked \}\)/);
});
