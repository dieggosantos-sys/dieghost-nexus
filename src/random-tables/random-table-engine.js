/**
 * DieGhost Nexus — Weighted random tables
 * Version: 1.0.0
 */

const clean = (value, max = 500) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  prefix + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);

export function createRandomEntry(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("entry"),
    result: clean(data.result, 2000),
    weight: Math.max(0, finite(data.weight, 1)),
    tags: Array.isArray(data.tags)
      ? [...new Set(data.tags.map(tag => clean(tag, 40)).filter(Boolean))].slice(0, 30)
      : [],
    nestedTableId: clean(data.nestedTableId, 160)
  };
}

export function createRandomTable(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("table"),
    name: clean(data.name, 140) || "Nova tabela",
    description: clean(data.description, 2000),
    drawMode: data.drawMode === "without-replacement" ? "without-replacement" : "with-replacement",
    entries: Array.isArray(data.entries) ? data.entries.map(createRandomEntry) : [],
    createdAt: finite(data.createdAt, Date.now()),
    updatedAt: Date.now()
  };
}

export function validateRandomTable(table) {
  const errors = [];
  if (!table || typeof table !== "object") return { valid: false, errors: ["Tabela inválida."] };
  if (!clean(table.name, 140)) errors.push("Nome da tabela obrigatório.");
  if (!Array.isArray(table.entries) || !table.entries.length) errors.push("Adicione pelo menos um resultado.");
  const ids = new Set();
  let positiveWeight = false;
  for (const entry of table.entries || []) {
    if (!clean(entry.id, 160) || ids.has(entry.id)) errors.push("ID de resultado ausente ou duplicado.");
    ids.add(entry.id);
    if (!clean(entry.result, 2000)) errors.push("Resultado vazio não é permitido.");
    if (!Number.isFinite(Number(entry.weight)) || Number(entry.weight) < 0) errors.push("Peso de resultado inválido.");
    if (Number(entry.weight) > 0) positiveWeight = true;
  }
  if (!positiveWeight) errors.push("Pelo menos um resultado precisa ter peso maior que zero.");
  return { valid: errors.length === 0, errors };
}

function randomUnit(rng) {
  const value = Number(rng());
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("Gerador aleatório precisa retornar um valor entre 0 e 1.");
  }
  return value;
}

export function drawRandomEntry(table, options = {}) {
  const validation = validateRandomTable(table);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  const rng = options.rng || Math.random;
  const candidates = (options.entries || table.entries).filter(entry => Number(entry.weight) > 0);
  const totalWeight = candidates.reduce((sum, entry) => sum + Number(entry.weight), 0);
  let cursor = randomUnit(rng) * totalWeight;
  for (const entry of candidates) {
    cursor -= Number(entry.weight);
    if (cursor < 0) return { entry: structuredClone(entry), totalWeight };
  }
  return { entry: structuredClone(candidates[candidates.length - 1]), totalWeight };
}

export function drawRandomTable(table, options = {}) {
  const count = Math.max(1, Math.min(100, Math.floor(finite(options.count, 1))));
  const withoutReplacement = options.withoutReplacement ?? table.drawMode === "without-replacement";
  const rng = options.rng || Math.random;
  let available = table.entries.filter(entry => Number(entry.weight) > 0);
  if (withoutReplacement && count > available.length) {
    throw new RangeError("Não existem resultados suficientes sem reposição.");
  }
  const results = [];
  for (let index = 0; index < count; index++) {
    const draw = drawRandomEntry(table, { rng, entries: available });
    results.push(draw.entry);
    if (withoutReplacement) available = available.filter(entry => entry.id !== draw.entry.id);
  }
  return results;
}

export function resolveNestedRandomResult(table, tableLibrary, options = {}) {
  const maxDepth = Math.max(1, Math.min(20, Math.floor(finite(options.maxDepth, 8))));
  const rng = options.rng || Math.random;
  const visited = new Set();
  function resolve(current, depth) {
    if (depth > maxDepth) throw new RangeError("Profundidade máxima de tabelas aninhadas atingida.");
    if (visited.has(current.id)) throw new Error("Ciclo detectado entre tabelas aleatórias.");
    visited.add(current.id);
    const draw = drawRandomEntry(current, { rng }).entry;
    if (!draw.nestedTableId) return { tableId: current.id, entry: draw, depth };
    const nested = tableLibrary[draw.nestedTableId];
    if (!nested) throw new Error("Tabela aninhada não encontrada.");
    return resolve(nested, depth + 1);
  }
  return resolve(table, 1);
}

export function exportRandomTable(table) {
  const validation = validateRandomTable(table);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  return JSON.stringify({
    format: "dieghost-nexus-random-table",
    version: 1,
    table: {
      name: table.name,
      description: table.description,
      drawMode: table.drawMode,
      entries: table.entries
    }
  }, null, 2);
}

export function importRandomTable(json) {
  let payload;
  try { payload = typeof json === "string" ? JSON.parse(json) : json; }
  catch { throw new TypeError("JSON da tabela está inválido."); }
  if (payload?.format !== "dieghost-nexus-random-table" || payload?.version !== 1 || !payload.table) {
    throw new TypeError("Formato de tabela incompatível.");
  }
  const table = createRandomTable(payload.table);
  const validation = validateRandomTable(table);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  return table;
}
