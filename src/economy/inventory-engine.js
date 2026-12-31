/**
 * DieGhost Nexus — Inventory and crafting engine
 * Version: 1.0.0
 * Immutable inventory operations and atomic recipe crafting.
 */

const clean = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  prefix + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);

export function createInventoryItem(data = {}) {
  const quantity = Math.max(0, Math.floor(finite(data.quantity, 1)));
  return {
    id: clean(data.id, 160) || makeId("stack"),
    itemId: clean(data.itemId, 160),
    name: clean(data.name, 140) || "Item",
    quantity,
    weight: Math.max(0, finite(data.weight, 0)),
    stackable: data.stackable !== false,
    maxStack: Math.max(1, Math.floor(finite(data.maxStack, 99))),
    equipped: Boolean(data.equipped),
    metadata: data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata)
      ? clone(data.metadata) : {}
  };
}

export function createInventory(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("inventory"),
    ownerId: clean(data.ownerId, 160),
    characterId: clean(data.characterId, 160),
    name: clean(data.name, 140) || "Inventário",
    maxWeight: data.maxWeight == null ? null : Math.max(0, finite(data.maxWeight, 0)),
    items: Array.isArray(data.items) ? data.items.map(createInventoryItem) : [],
    currency: data.currency && typeof data.currency === "object" && !Array.isArray(data.currency)
      ? Object.fromEntries(Object.entries(data.currency).map(([key, value]) => [clean(key, 60), Math.max(0, finite(value, 0))]))
      : {},
    updatedAt: Date.now()
  };
}

export function validateInventory(inventory) {
  const errors = [];
  if (!inventory || typeof inventory !== "object" || !Array.isArray(inventory.items)) {
    return { valid: false, errors: ["Inventário inválido."] };
  }
  const ids = new Set();
  for (const item of inventory.items) {
    if (!item.id || ids.has(item.id)) errors.push("Identificador de pilha ausente ou duplicado.");
    ids.add(item.id);
    if (!clean(item.itemId, 160)) errors.push("Item sem identificador de catálogo.");
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) errors.push("Quantidade de pilha inválida.");
    if (item.weight < 0 || !Number.isFinite(Number(item.weight))) errors.push("Peso de item inválido.");
    if (item.stackable && item.quantity > item.maxStack) errors.push("Pilha ultrapassa o limite máximo.");
  }
  if (inventory.maxWeight != null && getInventoryWeight(inventory) > inventory.maxWeight) {
    errors.push("Inventário ultrapassa a capacidade de peso.");
  }
  return { valid: errors.length === 0, errors };
}
export function getInventoryWeight(inventory) {
  return inventory.items.reduce((total, item) => total + item.weight * item.quantity, 0);
}

export function getInventoryCapacity(inventory) {
  const currentWeight = getInventoryWeight(inventory);
  const maxWeight = inventory.maxWeight;
  return {
    currentWeight,
    maxWeight,
    remaining: maxWeight == null ? null : Math.max(0, maxWeight - currentWeight),
    overloaded: maxWeight != null && currentWeight > maxWeight,
    percentage: maxWeight > 0 ? currentWeight / maxWeight * 100 : null
  };
}

export function addInventoryItem(inventory, itemData) {
  const result = clone(inventory);
  const incoming = createInventoryItem(itemData);
  if (!incoming.itemId) throw new TypeError("Item precisa ter um identificador de catálogo.");
  if (incoming.quantity <= 0) throw new RangeError("Quantidade precisa ser maior que zero.");
  const currentWeight = getInventoryWeight(result);
  if (result.maxWeight != null && currentWeight + incoming.weight * incoming.quantity > result.maxWeight) {
    throw new Error("Capacidade de peso excedida.");
  }
  let remaining = incoming.quantity;
  if (incoming.stackable) {
    for (const stack of result.items.filter(item =>
      item.itemId === incoming.itemId &&
      item.stackable &&
      !item.equipped &&
      JSON.stringify(item.metadata) === JSON.stringify(incoming.metadata)
    )) {
      const room = Math.max(0, stack.maxStack - stack.quantity);
      const moved = Math.min(room, remaining);
      stack.quantity += moved;
      remaining -= moved;
      if (!remaining) break;
    }
  }
  while (remaining > 0) {
    const amount = incoming.stackable ? Math.min(incoming.maxStack, remaining) : 1;
    result.items.push(createInventoryItem({ ...incoming, id: makeId("stack"), quantity: amount }));
    remaining -= amount;
  }
  result.updatedAt = Date.now();
  return result;
}

export function removeInventoryItem(inventory, itemId, quantity = 1) {
  const amount = Math.max(1, Math.floor(finite(quantity, 1)));
  const result = clone(inventory);
  const available = result.items.filter(item => item.itemId === itemId).reduce((sum, item) => sum + item.quantity, 0);
  if (available < amount) throw new Error("Quantidade insuficiente no inventário.");
  let remaining = amount;
  for (const stack of [...result.items].filter(item => item.itemId === itemId)) {
    const removed = Math.min(stack.quantity, remaining);
    stack.quantity -= removed;
    remaining -= removed;
    if (!remaining) break;
  }
  result.items = result.items.filter(item => item.quantity > 0);
  result.updatedAt = Date.now();
  return result;
}

export function transferInventoryItems(source, target, itemId, quantity = 1) {
  const amount = Math.max(1, Math.floor(finite(quantity, 1)));
  const sourceStack = source.items.find(item => item.itemId === itemId);
  if (!sourceStack) throw new Error("Item não encontrado no inventário de origem.");
  const available = source.items.filter(item => item.itemId === itemId).reduce((sum, item) => sum + item.quantity, 0);
  if (available < amount) throw new Error("Quantidade insuficiente para transferência.");
  const itemData = { ...sourceStack, quantity: amount, id: undefined };
  const nextSource = removeInventoryItem(source, itemId, amount);
  const nextTarget = addInventoryItem(target, itemData);
  return { source: nextSource, target: nextTarget };
}

export function changeInventoryCurrency(inventory, currencyId, amount) {
  const key = clean(currencyId, 60);
  if (!key) throw new TypeError("Moeda inválida.");
  const result = clone(inventory);
  const next = finite(result.currency[key], 0) + finite(amount, 0);
  if (next < 0) throw new Error("Saldo insuficiente.");
  result.currency[key] = next;
  result.updatedAt = Date.now();
  return result;
}

export function createCraftingRecipe(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("recipe"),
    name: clean(data.name, 140) || "Nova receita",
    station: clean(data.station, 100),
    ingredients: Array.isArray(data.ingredients) ? data.ingredients.map(item => ({
      itemId: clean(item.itemId, 160),
      quantity: Math.max(1, Math.floor(finite(item.quantity, 1)))
    })) : [],
    output: data.output ? createInventoryItem({ ...data.output, quantity: Math.max(1, Math.floor(finite(data.output.quantity, 1))) }) : null,
    skill: clean(data.skill, 100),
    minimumSkill: Math.max(0, finite(data.minimumSkill, 0)),
    description: clean(data.description, 2000)
  };
}

export function validateCraftingRecipe(recipe) {
  const errors = [];
  if (!recipe || typeof recipe !== "object") return { valid: false, errors: ["Receita inválida."] };
  if (!clean(recipe.name, 140)) errors.push("Nome da receita obrigatório.");
  if (!Array.isArray(recipe.ingredients) || !recipe.ingredients.length) errors.push("Receita precisa de ingredientes.");
  if (recipe.ingredients?.some(item => !clean(item.itemId, 160) || item.quantity <= 0)) errors.push("Ingrediente inválido.");
  if (!recipe.output?.itemId || recipe.output.quantity <= 0) errors.push("Resultado da receita inválido.");
  return { valid: errors.length === 0, errors };
}

export function craftRecipe(inventory, recipe, options = {}) {
  const validation = validateCraftingRecipe(recipe);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  if (recipe.station && options.station !== recipe.station) throw new Error("Estação de fabricação necessária: " + recipe.station + ".");
  if (finite(options.skillLevel, 0) < recipe.minimumSkill) throw new Error("Nível de perícia insuficiente.");
  const requirements = new Map();
  for (const ingredient of recipe.ingredients) {
    const itemId = clean(ingredient.itemId, 160);
    requirements.set(itemId, (requirements.get(itemId) || 0) + ingredient.quantity);
  }

  const missing = [...requirements].map(([itemId, required]) => {
    const available = inventory.items
      .filter(item => item.itemId === itemId)
      .reduce((sum, item) => sum + item.quantity, 0);
    return { itemId, available, missing: Math.max(0, required - available) };
  }).filter(item => item.missing > 0);

  if (missing.length) {
    throw new Error("Materiais insuficientes: " +
      missing.map(item => item.itemId + " (" + item.missing + ")").join(", ") + ".");
  }

  let result = clone(inventory);
  for (const [itemId, quantity] of requirements) {
    result = removeInventoryItem(result, itemId, quantity);
  }
  result = addInventoryItem(result, recipe.output);
  return result;
}
