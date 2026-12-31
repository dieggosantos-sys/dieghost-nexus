/**
 * DieGhost Nexus
 * Universal Crafting Engine
 * Version: 1.0.0
 *
 * Receitas, materiais, custos, requisitos e fabricação.
 * Funções puras: recebem e devolvem inventário sem mutação.
 */

const MAX_STACK = 999999;
const MAX_RECIPE_ITEMS = 100;
const clean = (value, max = 120) => String(value ?? "").trim().slice(0, max);
const number = (value, fallback = 0) =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export function createItemStack(data = {}) {
  const quantity = Math.floor(number(data.quantity, 1));
  return {
    itemId: clean(data.itemId, 160),
    name: clean(data.name, 120) || "Item",
    quantity: Math.max(0, Math.min(MAX_STACK, quantity)),
    category: clean(data.category, 60) || "misc",
    weight: Math.max(0, number(data.weight, 0)),
    metadata: data.metadata && typeof data.metadata === "object" &&
      !Array.isArray(data.metadata) ? clone(data.metadata) : {}
  };
}

export function createRecipe(data = {}) {
  const normalizeIngredients = list => (Array.isArray(list) ? list : [])
    .slice(0, MAX_RECIPE_ITEMS)
    .map(item => ({
      itemId: clean(item?.itemId, 160),
      name: clean(item?.name, 120) || "Material",
      quantity: Math.max(1, Math.floor(number(item?.quantity, 1)))
    }))
    .filter(item => item.itemId);

  return {
    id: clean(data.id, 160) || makeId("recipe"),
    name: clean(data.name, 140) || "Nova receita",
    description: clean(data.description, 3000),
    category: clean(data.category, 60) || "general",
    ingredients: normalizeIngredients(data.ingredients),
    outputs: normalizeIngredients(data.outputs),
    currencyCost: Math.max(0, number(data.currencyCost, 0)),
    currencyId: clean(data.currencyId, 80),
    requiredLevel: Math.max(0, Math.floor(number(data.requiredLevel, 0))),
    requiredSkills: Array.isArray(data.requiredSkills)
      ? [...new Set(data.requiredSkills.map(value => clean(value, 80)).filter(Boolean))]
      : [],
    craftingMinutes: Math.max(0, Math.floor(number(data.craftingMinutes, 0))),
    enabled: data.enabled !== false
  };
}

export function countItem(inventory = [], itemId) {
  return inventory.reduce((total, stack) =>
    stack.itemId === itemId ? total + Math.max(0, number(stack.quantity, 0)) : total, 0);
}

export function canCraft(recipeData, inventory = [], character = {}, wallet = {}) {
  const recipe = createRecipe(recipeData);
  const missing = recipe.ingredients
    .map(item => ({
      ...item,
      available: countItem(inventory, item.itemId),
      missing: Math.max(0, item.quantity - countItem(inventory, item.itemId))
    }))
    .filter(item => item.missing > 0);

  const level = Math.max(0, number(character.level, 0));
  const skills = new Set(Array.isArray(character.skills) ? character.skills : []);
  const missingSkills = recipe.requiredSkills.filter(skill => !skills.has(skill));
  const balance = recipe.currencyId
    ? Math.max(0, number(wallet[recipe.currencyId], 0)) : 0;

  const reasons = [];
  if (!recipe.enabled) reasons.push("Receita desativada.");
  if (!recipe.outputs.length) reasons.push("Receita sem resultado configurado.");
  if (missing.length) reasons.push("Materiais insuficientes.");
  if (level < recipe.requiredLevel) reasons.push("Nível insuficiente.");
  if (missingSkills.length) reasons.push("Perícias obrigatórias ausentes.");
  if (recipe.currencyCost > balance) reasons.push("Moeda insuficiente.");

  return {
    canCraft: reasons.length === 0,
    reasons,
    missing,
    missingSkills,
    currency: {
      id: recipe.currencyId,
      required: recipe.currencyCost,
      available: balance
    }
  };
}

export function consumeIngredients(inventory = [], ingredients = []) {
  const result = inventory.map(createItemStack);
  for (const ingredient of ingredients) {
    let remaining = Math.max(0, Math.floor(number(ingredient.quantity, 0)));
    for (const stack of result) {
      if (stack.itemId !== ingredient.itemId || remaining <= 0) continue;
      const consumed = Math.min(stack.quantity, remaining);
      stack.quantity -= consumed;
      remaining -= consumed;
    }
    if (remaining > 0) throw new Error(`Material insuficiente: ${ingredient.itemId}`);
  }
  return result.filter(stack => stack.quantity > 0);
}

export function addItemStacks(inventory = [], additions = []) {
  const result = inventory.map(createItemStack);
  for (const raw of additions) {
    const incoming = createItemStack(raw);
    if (!incoming.itemId || incoming.quantity <= 0) {
      throw new TypeError("Item de saída inválido.");
    }
    let remaining = incoming.quantity;
    for (const stack of result) {
      if (stack.itemId !== incoming.itemId || remaining <= 0) continue;
      const room = MAX_STACK - stack.quantity;
      const added = Math.min(room, remaining);
      stack.quantity += added;
      remaining -= added;
    }
    while (remaining > 0) {
      const quantity = Math.min(MAX_STACK, remaining);
      result.push({ ...incoming, quantity });
      remaining -= quantity;
    }
  }
  return result;
}

export function craftRecipe({
  recipe: recipeData,
  inventory = [],
  character = {},
  wallet = {}
} = {}) {
  const recipe = createRecipe(recipeData);
  const check = canCraft(recipe, inventory, character, wallet);
  if (!check.canCraft) {
    return { success: false, reasons: check.reasons, missing: check.missing };
  }

  const nextInventory = consumeIngredients(inventory, recipe.ingredients);
  const finalInventory = addItemStacks(nextInventory, recipe.outputs);
  const nextWallet = { ...wallet };

  if (recipe.currencyId) {
    nextWallet[recipe.currencyId] =
      Math.max(0, number(nextWallet[recipe.currencyId], 0)) - recipe.currencyCost;
  }

  return {
    success: true,
    inventory: finalInventory,
    wallet: nextWallet,
    recipeId: recipe.id,
    crafted: recipe.outputs.map(item => ({ ...item })),
    craftingMinutes: recipe.craftingMinutes
  };
}

export function validateRecipe(recipeData) {
  const errors = [];
  const recipe = createRecipe(recipeData);
  if (!recipe.name || recipe.name === "Nova receita") errors.push("Nome da receita obrigatório.");
  if (!recipe.ingredients.length) errors.push("Adicione pelo menos um ingrediente.");
  if (!recipe.outputs.length) errors.push("Adicione pelo menos um resultado.");
  if (recipe.ingredients.some(item => item.quantity <= 0)) errors.push("Quantidade de ingrediente inválida.");
  if (recipe.outputs.some(item => item.quantity <= 0)) errors.push("Quantidade de resultado inválida.");
  if (recipe.currencyCost > 0 && !recipe.currencyId) errors.push("Defina a moeda do custo.");
  return { valid: errors.length === 0, errors };
}
