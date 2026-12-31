import test from "node:test";
import assert from "node:assert/strict";
import {
  addItemStacks,
  canCraft,
  countItem,
  craftRecipe,
  createRecipe,
  createItemStack,
  consumeIngredients,
  validateRecipe
} from "../src/crafting/crafting.js";

const recipe = {
  id: "iron-sword", name: "Iron Sword",
  ingredients: [{ itemId: "iron", quantity: 3 }, { itemId: "wood", quantity: 1 }],
  outputs: [{ itemId: "sword", name: "Iron Sword", quantity: 1 }],
  currencyId: "gold", currencyCost: 5, requiredLevel: 2,
  requiredSkills: ["smithing"], craftingMinutes: 30
};
const inventory = [
  createItemStack({ itemId: "iron", quantity: 2 }),
  createItemStack({ itemId: "iron", quantity: 2 }),
  createItemStack({ itemId: "wood", quantity: 1 })
];

test("item stacks and recipes normalize bounded data", () => {
  assert.equal(createItemStack({ quantity: 99999999 }).quantity, 999999);
  assert.equal(createRecipe({ ingredients: [{ itemId: "ore", quantity: 2 }] }).ingredients.length, 1);
});

test("crafting checks ingredients, level, skills and currency", () => {
  const allowed = canCraft(recipe, inventory, { level: 3, skills: ["smithing"] }, { gold: 10 });
  assert.equal(allowed.canCraft, true);
  const denied = canCraft(recipe, inventory, { level: 1, skills: [] }, { gold: 1 });
  assert.equal(denied.canCraft, false);
  assert.ok(denied.reasons.length >= 3);
});

test("crafting consumes materials and charges currency without mutating inputs", () => {
  const wallet = { gold: 10 };
  const result = craftRecipe({
    recipe, inventory, character: { level: 3, skills: ["smithing"] }, wallet
  });
  assert.equal(result.success, true);
  assert.equal(countItem(result.inventory, "iron"), 1);
  assert.equal(countItem(result.inventory, "wood"), 0);
  assert.equal(countItem(result.inventory, "sword"), 1);
  assert.equal(result.wallet.gold, 5);
  assert.equal(wallet.gold, 10);
  assert.equal(countItem(inventory, "iron"), 4);
});

test("failed crafting does not change inventory or wallet", () => {
  const wallet = { gold: 0 };
  const result = craftRecipe({
    recipe, inventory, character: { level: 1, skills: [] }, wallet
  });
  assert.equal(result.success, false);
  assert.equal(wallet.gold, 0);
  assert.equal(countItem(inventory, "iron"), 4);
});

test("ingredient consumption handles multiple stacks and rejects shortages", () => {
  const next = consumeIngredients(inventory, [{ itemId: "iron", quantity: 3 }]);
  assert.equal(countItem(next, "iron"), 1);
  assert.throws(() => consumeIngredients(inventory, [
    { itemId: "iron", quantity: 9 }
  ]), /Material insuficiente/);
});

test("output stacks merge and overflow into additional stacks", () => {
  const result = addItemStacks(
    [createItemStack({ itemId: "gem", quantity: 999998 })],
    [{ itemId: "gem", quantity: 3 }]
  );
  assert.deepEqual(result.map(item => item.quantity), [999999, 2]);
});

test("recipe validation reports missing inputs and currency", () => {
  const result = validateRecipe({ name: "Broken", ingredients: [], outputs: [], currencyCost: 4 });
  assert.equal(result.valid, false);
  assert.ok(result.errors.length >= 3);
});
