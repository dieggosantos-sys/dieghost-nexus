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
  assert.match(ui, /A simulação continua local e não altera dados salvos/);
  assert.doesNotMatch(ui, /updateDoc\([^)]*executionCount/);
  assert.doesNotMatch(ui, /setDoc\([^)]*context/);
});

test("live automation runtime is mounted once with the dashboard and scopes rules to the signed-in user", () => {
  const runtime = readFileSync(pathModule.join(root, "src/automation/automation-runtime.js"), "utf8");
  assert.match(dashboard, /mountAutomationRuntime\(\{user\}\)/);
  assert.match(dashboard, /automationRuntime\?\.destroy\?\.\(\)/);
  assert.match(runtime, /where\("ownerId",\s*"==",\s*user\.uid\)/);
  assert.match(runtime, /onSnapshot\(/);
  assert.match(runtime, /runAutomation\(rule, context\)/);
  assert.match(runtime, /executionCount:\s*updatedRule\.executionCount/);
});

test("combat, progression, character creation and inventory emit supported gameplay triggers", () => {
  const modules = [
    ["src/combat/combat.js", ["combat_start", "turn_end", "turn_start", "damage_received", "healing_received", "status_applied", "status_removed", "combat_end"]],
    ["src/progression/progression.js", ["xp_gained", "level_up"]],
    ["src/characters/characters.js", ["character_created"]],
    ["src/economy/inventory-ui.js", ["item_acquired", "item_used"]],
    ["src/quests/quest-ui.js", ["quest_completed"]]
  ];

  for (const [file, triggers] of modules) {
    const source = readFileSync(pathModule.join(root, file), "utf8");
    assert.match(source, /emitAutomationEvent/);
    for (const trigger of triggers) {
      assert.ok(
        source.includes('"'+trigger+'"'),
        `${file} does not emit the ${trigger} trigger.`
      );
    }
  }
});
