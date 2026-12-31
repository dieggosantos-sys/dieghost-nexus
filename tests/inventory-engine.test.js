import test from "node:test";
import assert from "node:assert/strict";
import {
  addInventoryItem, changeInventoryCurrency, createCraftingRecipe,
  createInventory, craftRecipe, getInventoryCapacity, getInventoryWeight,
  removeInventoryItem, transferInventoryItems, validateCraftingRecipe, validateInventory
} from "../src/economy/inventory-engine.js";

function bag(data = {}) {
  return createInventory({ maxWeight: 20, ...data });
}

test("inventory calculates weight and capacity", () => {
  const inventory = addInventoryItem(bag(), { itemId: "ore", name: "Ore", quantity: 3, weight: 2 });
  assert.equal(getInventoryWeight(inventory), 6);
  assert.equal(getInventoryCapacity(inventory).remaining, 14);
});

test("stackable items merge and split at the configured maximum", () => {
  const inventory = addInventoryItem(bag(), { itemId: "potion", quantity: 12, maxStack: 5 });
  assert.deepEqual(inventory.items.map(item => item.quantity), [5, 5, 2]);
  const merged = addInventoryItem(inventory, { itemId: "potion", quantity: 2, maxStack: 5 });
  assert.deepEqual(merged.items.map(item => item.quantity), [5, 5, 4]);
});

test("inventory does not merge distinct item variants and validates stacks", () => {
  let inventory = addInventoryItem(bag(), { itemId: "sword", quantity: 1, metadata: { quality: "fine" } });
  inventory = addInventoryItem(inventory, { itemId: "sword", quantity: 1, metadata: { quality: "common" } });
  assert.equal(inventory.items.length, 2);
  assert.equal(validateInventory(inventory).valid, true);
});
test("inventory rejects weight overflow and insufficient removal", () => {
  assert.throws(() => addInventoryItem(bag(), { itemId: "stone", quantity: 11, weight: 2 }), /Capacidade/);
  const inventory = addInventoryItem(bag(), { itemId: "gem", quantity: 2 });
  assert.throws(() => removeInventoryItem(inventory, "gem", 3), /insuficiente/);
});

test("item transfer is atomic and updates both inventories", () => {
  const source = addInventoryItem(bag({ ownerId: "a" }), { itemId: "herb", quantity: 5, weight: 1 });
  const target = bag({ ownerId: "b" });
  const moved = transferInventoryItems(source, target, "herb", 2);
  assert.equal(moved.source.items[0].quantity, 3);
  assert.equal(moved.target.items[0].quantity, 2);
  assert.throws(() => transferInventoryItems(source, bag({ maxWeight: 1 }), "herb", 2), /Capacidade/);
  assert.equal(source.items[0].quantity, 5);
});

test("currency changes cannot create a negative balance", () => {
  const inventory = changeInventoryCurrency(bag(), "gold", 20);
  assert.equal(inventory.currency.gold, 20);
  assert.throws(() => changeInventoryCurrency(inventory, "gold", -25), /Saldo insuficiente/);
});

test("crafting validates station, skill and ingredients before consuming", () => {
  const recipe = createCraftingRecipe({
    name: "Iron sword", station: "forge", minimumSkill: 2,
    ingredients: [{ itemId: "iron", quantity: 3 }, { itemId: "wood", quantity: 1 }],
    output: { itemId: "sword", name: "Iron sword", quantity: 1 }
  });
  assert.equal(validateCraftingRecipe(recipe).valid, true);
  let inventory = addInventoryItem(bag(), { itemId: "iron", quantity: 4 });
  inventory = addInventoryItem(inventory, { itemId: "wood", quantity: 2 });
  assert.throws(() => craftRecipe(inventory, recipe, { station: "camp", skillLevel: 5 }), /Estação/);
  assert.throws(() => craftRecipe(inventory, recipe, { station: "forge", skillLevel: 1 }), /perícia/);
  const crafted = craftRecipe(inventory, recipe, { station: "forge", skillLevel: 3 });
  assert.equal(crafted.items.find(item => item.itemId === "iron").quantity, 1);
  assert.equal(crafted.items.find(item => item.itemId === "sword").quantity, 1);
  assert.equal(inventory.items.find(item => item.itemId === "iron").quantity, 4);
});

test("crafting does not partially consume materials when requirements fail", () => {
  const recipe = createCraftingRecipe({
    name: "Shield",
    ingredients: [{ itemId: "wood", quantity: 5 }],
    output: { itemId: "shield", quantity: 1 }
  });
  const inventory = addInventoryItem(bag(), { itemId: "wood", quantity: 2 });
  assert.throws(() => craftRecipe(inventory, recipe), /Materiais insuficientes/);
  assert.equal(inventory.items[0].quantity, 2);
});


test("crafting aggregates repeated ingredient requirements before consuming", () => {
  const recipe = createCraftingRecipe({
    name: "Reinforced blade",
    ingredients: [
      { itemId: "iron", quantity: 2 },
      { itemId: "iron", quantity: 3 }
    ],
    output: { itemId: "blade", name: "Reinforced blade", quantity: 1 }
  });

  const insufficient = addInventoryItem(bag(), {
    itemId: "iron",
    quantity: 4
  });
  assert.throws(() => craftRecipe(insufficient, recipe), /iron \(1\)/);
  assert.equal(insufficient.items[0].quantity, 4);

  const sufficient = addInventoryItem(bag(), {
    itemId: "iron",
    quantity: 5
  });
  const crafted = craftRecipe(sufficient, recipe);
  assert.equal(crafted.items.some(item => item.itemId === "iron"), false);
  assert.equal(crafted.items.find(item => item.itemId === "blade").quantity, 1);
  assert.equal(sufficient.items[0].quantity, 5);
});
