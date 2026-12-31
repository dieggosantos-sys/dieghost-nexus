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
