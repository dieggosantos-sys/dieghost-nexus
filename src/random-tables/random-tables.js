/**
 * DieGhost Nexus
 * Universal Random Tables Engine
 * Version: 1.0.0
 *
 * Tabelas ponderadas para encontros, loot, nomes, eventos,
 * complicações, clima, rumores e conteúdo personalizado.
 */

const clean = (value, max = 200) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clone = value => structuredClone(value);
const randomUnit = () => {
  if (globalThis.crypto?.getRandomValues) {
    const buffer = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buffer);
    return buffer[0] / 4294967296;
  }
  return Math.random();
};

export function createRandomTableEntry(data = {}) {
  return {
    id: clean(data.id, 160) || `entry_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    label: clean(data.label, 160) || "Resultado",
    description: clean(data.description, 3000),
    value: data.value ?? null,
    weight: Math.max(0, finite(data.weight, 1)),
    enabled: data.enabled !== false,
    tags: Array.isArray(data.tags)
      ? [...new Set(data.tags.map(tag => clean(tag, 40)).filter(Boolean))].slice(0, 30)
      : []
  };
}

export function createRandomTable(data = {}) {
  return {
    id: clean(data.id, 160) || `table_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name: clean(data.name, 160) || "Nova tabela",
    description: clean(data.description, 3000),
    category: clean(data.category, 80) || "custom",
    drawMode: data.drawMode === "without_replacement" ? "without_replacement" : "with_replacement",
    entries: Array.isArray(data.entries) ? data.entries.map(createRandomTableEntry) : [],
    drawnEntryIds: Array.isArray(data.drawnEntryIds)
      ? [...new Set(data.drawnEntryIds.map(String))] : [],
    history: Array.isArray(data.history) ? data.history.slice(-200).map(item => ({
      entryId: clean(item.entryId, 160),
      label: clean(item.label, 160),
      timestamp: finite(item.timestamp, Date.now())
    })) : [],
    createdAt: finite(data.createdAt, Date.now()),
    updatedAt: Date.now()
  };
}

export function getTableProbability(table, entryId) {
  const entries = (table?.entries || []).filter(entry => entry.enabled && entry.weight > 0);
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const target = entries.find(entry => entry.id === entryId);
  return !target || total <= 0 ? 0 : target.weight / total;
}

export function drawRandomTable(tableData, random = randomUnit) {
  if (!tableData || !Array.isArray(tableData.entries)) {
    throw new TypeError("Tabela aleatória inválida.");
  }
  const table = createRandomTable(tableData);
  const available = table.entries.filter(entry =>
    entry.enabled && entry.weight > 0 &&
    (table.drawMode !== "without_replacement" || !table.drawnEntryIds.includes(entry.id))
  );
  const totalWeight = available.reduce((sum, entry) => sum + entry.weight, 0);
  if (!available.length || totalWeight <= 0) {
    return { success: false, reason: "empty_table", table };
  }

  const sample = Number(random());
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new RangeError("O gerador aleatório deve retornar um número entre 0 e 1.");
  }
  const target = sample * totalWeight;
  let cumulative = 0;
  let selected = available[available.length - 1];

  for (const entry of available) {
    cumulative += entry.weight;
    if (target < cumulative) {
      selected = entry;
      break;
    }
  }

  table.drawnEntryIds = table.drawMode === "without_replacement"
    ? [...table.drawnEntryIds, selected.id] : table.drawnEntryIds;
  table.history.push({
    entryId: selected.id,
    label: selected.label,
    timestamp: Date.now()
  });
  table.history = table.history.slice(-200);
  table.updatedAt = Date.now();

  return { success: true, result: clone(selected), table };
}

export function drawRandomTableMany(table, amount = 1, random = randomUnit) {
  const count = Math.max(0, Math.min(100, Math.floor(finite(amount, 1))));
  let current = createRandomTable(table);
  const results = [];
  for (let index = 0; index < count; index += 1) {
    const draw = drawRandomTable(current, random);
    current = draw.table;
    if (!draw.success) break;
    results.push(draw.result);
  }
  return { results, table: current, remaining: current.entries.filter(entry =>
    entry.enabled && entry.weight > 0 &&
    (current.drawMode !== "without_replacement" || !current.drawnEntryIds.includes(entry.id))
  ).length };
}

export function resetRandomTable(tableData) {
  const table = createRandomTable(tableData);
  table.drawnEntryIds = [];
  table.history = [];
  table.updatedAt = Date.now();
  return table;
}

export function validateRandomTable(tableData) {
  const errors = [];
  if (!tableData || typeof tableData !== "object") {
    return { valid: false, errors: ["Tabela inválida."] };
  }
  const table = createRandomTable(tableData);
  if (!table.name.trim()) errors.push("Nome obrigatório.");
  if (!table.entries.length) errors.push("Adicione pelo menos um resultado.");
  if (table.entries.some(entry => entry.weight < 0)) errors.push("Pesos não podem ser negativos.");
  if (!table.entries.some(entry => entry.enabled && entry.weight > 0)) {
    errors.push("É necessário um resultado ativo com peso maior que zero.");
  }
  if (new Set(table.entries.map(entry => entry.id)).size !== table.entries.length) {
    errors.push("Os IDs dos resultados devem ser únicos.");
  }
  return { valid: errors.length === 0, errors };
}
