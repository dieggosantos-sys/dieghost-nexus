import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/modules/modules.js", import.meta.url), "utf8");
const engine = source.slice(source.indexOf("export function mountCollectionModule"));

test("collection workspaces support search, duplicate and export", () => {
  assert.match(engine, /function filteredRows\(\)/);
  assert.match(engine, /data-act="duplicate"/);
  assert.match(engine, /function exportJSON\(\)/);
  assert.match(engine, /dieghost-nexus-collection/);
});

test("JSON import validates size, module and record limits", () => {
  assert.match(engine, /file\.size>2_000_000/);
  assert.match(engine, /payload\?\.format!=="dieghost-nexus-collection"/);
  assert.match(engine, /payload\?\.module!==moduleKey/);
  assert.match(engine, /payload\.records\.length>200/);
});

test("imported records are restricted to schema fields and current owner", () => {
  assert.match(engine, /for\(const \[key,,type\] of fields\)/);
  assert.match(engine, /ownerId:user\.uid/);
  assert.match(engine, /createdAt:serverTimestamp\(\),updatedAt:serverTimestamp\(\)/);
});

test("edits and deletions verify record ownership before writing", () => {
  assert.match(engine, /existing\.ownerId!==user\.uid/);
  assert.match(engine, /row\.ownerId!==user\.uid/);
});
