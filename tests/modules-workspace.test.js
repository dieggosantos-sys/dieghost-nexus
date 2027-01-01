import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/modules/modules.js", import.meta.url), "utf8");
const engine = source.slice(source.indexOf("export function mountCollectionModule"));
const scope = readFileSync(new URL("../src/modules/module-scope-engine.js", import.meta.url), "utf8");

test("collection workspaces support search, duplication and export", () => {
  assert.match(engine, /function filteredRows\(\)/);
  assert.match(engine, /data-act="duplicate"/);
  assert.match(engine, /function exportJSON\(\)/);
  assert.match(engine, /dieghost-nexus-collection/);
});

test("JSON import validates size, module identity and record limits", () => {
  assert.match(engine, /file\.size\s*>\s*2_000_000/);
  assert.match(engine, /payload\?\.format\s*!==\s*"dieghost-nexus-collection"/);
  assert.match(engine, /payload\?\.module\s*!==\s*moduleKey/);
  assert.match(engine, /payload\.records\.length\s*>\s*200/);
  assert.match(engine, /normalizeModuleRecordData\(record, fields\)/);
});

test("imported records use the selected personal or campaign ownership scope", () => {
  assert.match(engine, /buildModuleWriteMetadata\(\{\s*user,\s*campaign:\s*currentCampaign\(\)/);
  assert.match(engine, /createdAt:\s*serverTimestamp\(\)/);
  assert.match(engine, /updatedAt:\s*serverTimestamp\(\)/);
  assert.match(engine, /campaignId/);
  assert.match(engine, /createdBy/);
});

test("edits, duplicates and deletions verify scoped record permissions", () => {
  assert.match(engine, /const canEditRow = row => canEditModuleRecord/);
  assert.match(engine, /canEditModuleRecord\(row/);
  assert.match(engine, /if\s*\(!existing\s*\|\|\s*!canEditRow\(existing\)\)/);
  assert.match(engine, /if\s*\(!row\s*\|\|\s*!canEditRow\(row\)\)/);
  assert.match(scope, /role === "player" && record\.createdBy === userId/);
  assert.match(scope, /isModuleManager\(role\)/);
});

test("campaign workspaces filter by campaign identifier and allowed visibility", () => {
  assert.match(engine, /where\("campaignId",\s*"==",\s*campaign\.id\)/);
  assert.match(engine, /getModuleVisibilityValues\(campaign\.membershipRole\)/);
  assert.match(engine, /\.filter\(inScope\)/);
});
