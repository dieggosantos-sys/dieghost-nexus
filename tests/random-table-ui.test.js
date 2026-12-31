import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/random-tables/random-tables-ui.js", import.meta.url), "utf8");

test("random table workspace uses weighted draws and user-scoped Firestore", () => {
  assert.match(source, /drawRandomEntry/);
  assert.match(source, /where\("ownerId", "==", user\.uid\)/);
  assert.match(source, /collection\(db, "randomTables"\)/);
});

test("random table workspace supports weighted entries and both draw modes", () => {
  assert.match(source, /weight: parts\[1\]/);
  assert.match(source, /without-replacement/);
  assert.match(source, /drawnByTable/);
});

test("random table workspace supports editing, deleting and JSON export", () => {
  assert.match(source, /data-act="edit"/);
  assert.match(source, /data-act="delete"/);
  assert.match(source, /exportRandomTable/);
});
