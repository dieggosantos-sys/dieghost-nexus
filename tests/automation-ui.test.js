import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pathModule from "node:path";

const root = pathModule.resolve(pathModule.dirname(fileURLToPath(import.meta.url)), "..");
const dashboard = readFileSync(pathModule.join(root, "src/dashboard/dashboard.js"), "utf8");
const ui = readFileSync(pathModule.join(root, "src/automation/automation-ui.js"), "utf8");

test("automation editor is available from the dashboard navigation", () => {
  assert.match(dashboard, /id:"automation", label:"Automações"/);
  assert.match(dashboard, /automation:\{path:"\.\.\/automation\/automation-ui\.js",exportName:"mountAutomationUI"/);
  assert.match(ui, /export function mountAutomationUI/);
});

test("automation documents are queried and saved in the authenticated user's private scope", () => {
  assert.match(ui, /where\("ownerId",\s*"==",\s*user\.uid\)/);
  assert.match(ui, /ownerId:\s*user\.uid/);
  assert.match(ui, /visibility:\s*"private"/);
  assert.match(ui, /setDoc\(doc\(db, COLLECTION, rule\.id\), payload\)/);
});

test("automation simulation works on a cloned context and does not write simulation results", () => {
  assert.match(ui, /const context = structuredClone\(input\)/);
  assert.match(ui, /runAutomation\(row, context\)/);
  assert.match(ui, /A simulação trabalha com uma cópia local/);
  assert.doesNotMatch(ui, /updateDoc\([^)]*executionCount/);
  assert.doesNotMatch(ui, /setDoc\([^)]*context/);
});
