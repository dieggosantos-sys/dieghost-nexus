import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/economy/inventory-ui.js", import.meta.url), "utf8");

test("inventory and crafting workspaces load only user-owned records", () => {
  assert.match(source, /where\("ownerId","==",user\.uid\)/);
  assert.match(source, /collection\(db,"inventories"\)/);
  assert.match(source, /collection\(db,"craftingRecipes"\)/);
});

test("inventory workspace uses validated weight and item operations", () => {
  assert.match(source, /addInventoryItem\(/);
  assert.match(source, /removeInventoryItem\(/);
  assert.match(source, /changeInventoryCurrency\(/);
  assert.match(source, /validateInventory\(/);
});

test("crafting workspace checks station and skill before saving output", () => {
  assert.match(source, /craftRecipe\(/);
  assert.match(source, /Digite a estação de fabricação necessária/);
  assert.match(source, /Nível de perícia disponível/);
  assert.match(source, /updateDoc\(doc\(db,"inventories"/);
});

test("inventory exposes use only for consumables and emits the item_used trigger", () => {
  assert.match(source, /data-use=/);
  assert.match(source, /async function useItem\(/);
  assert.match(source, /item\.metadata\?\.consumable!==true/);
  assert.match(source, /removeInventoryItem\(current,itemId,1\)/);
  assert.match(source, /emitInventoryAutomation\("item_used"/);
  assert.match(source, /await persist\(next\)/);
});

test("inventory automation can persist profile changes caused by item actions", () => {
  assert.match(source, /progressionProfiles/);
  assert.match(source, /function emitInventoryAutomation/);
  assert.match(source, /state\.character = cloneAutomationProfile\(profile\)/);
  assert.match(source, /async function persistAutomationProfile/);
  assert.match(source, /updateDoc\(doc\(db, "progressionProfiles", profile\.id\)/);
  assert.match(source, /AUTOMATION_PROFILE_FIELDS/);
});
