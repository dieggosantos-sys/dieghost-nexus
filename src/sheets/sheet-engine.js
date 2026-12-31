/**
 * DieGhost Nexus — Dynamic character sheet engine
 * Version: 1.0.0
 *
 * Declarative sheets only: no eval, Function constructor or arbitrary scripts.
 */

const SAFE_KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,49}$/;
const RESERVED = new Set(["__proto__", "prototype", "constructor"]);
const FIELD_TYPES = Object.freeze(["text", "textarea", "number", "checkbox", "select", "resource", "derived"]);
const FORMULA_OPS = Object.freeze(["sum", "average", "min", "max", "subtract", "multiply", "divide"]);
const clean = (value, max = 120) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

function assertKey(key) {
  if (!SAFE_KEY.test(key) || RESERVED.has(key)) throw new TypeError("Identificador de campo inválido.");
}

export function createSheetField(data = {}) {
  const key = clean(data.key, 50);
  assertKey(key);
  const type = FIELD_TYPES.includes(data.type) ? data.type : "text";
  const options = Array.isArray(data.options)
    ? [...new Set(data.options.map(value => clean(value, 100)).filter(Boolean))].slice(0, 100)
    : [];
  const formula = data.formula && typeof data.formula === "object" ? {
    op: FORMULA_OPS.includes(data.formula.op) ? data.formula.op : "sum",
    fields: Array.isArray(data.formula.fields)
      ? data.formula.fields.map(value => clean(value, 50)).filter(Boolean).slice(0, 30)
      : []
  } : null;
  return {
    id: clean(data.id, 160) || makeId("field"),
    key,
    label: clean(data.label, 100) || key,
    type,
    required: Boolean(data.required),
    sectionId: clean(data.sectionId, 160) || "main",
    min: data.min == null ? null : finite(data.min, 0),
    max: data.max == null ? null : finite(data.max, 0),
    options,
    defaultValue: type === "select" && !String(data.defaultValue ?? "").trim() ? options[0] ?? "" : data.defaultValue ?? (type === "checkbox" ? false : type === "number" || type === "derived" ? 0 : type === "resource" ? { current: 0, max: 0 } : type === "select" ? options[0] ?? "" : ""),
    formula,
    description: clean(data.description, 1000)
  };
}

export function createSheetSection(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("section"),
    title: clean(data.title, 100) || "Nova seção",
    description: clean(data.description, 500),
    order: finite(data.order, 0)
  };
}

export function createSheetTemplate(data = {}) {
  const sections = Array.isArray(data.sections) && data.sections.length
    ? data.sections.map(createSheetSection)
    : [createSheetSection({ id: "main", title: "Principal", order: 0 })];
  return {
    id: clean(data.id, 160) || makeId("sheet"),
    name: clean(data.name, 140) || "Nova ficha",
    description: clean(data.description, 2000),
    version: Math.max(1, Math.floor(finite(data.version, 1))),
    sections,
    fields: Array.isArray(data.fields) ? data.fields.map(field => createSheetField(field)) : [],
    createdAt: finite(data.createdAt, Date.now()),
    updatedAt: Date.now()
  };
}

export function addSheetField(template, fieldData) {
  const result = clone(template);
  const field = createSheetField(fieldData);
  if (result.fields.some(item => item.key === field.key || item.id === field.id)) {
    throw new Error("Já existe um campo com esse identificador.");
  }
  if (!result.sections.some(section => section.id === field.sectionId)) {
    throw new Error("A seção do campo não existe.");
  }
  result.fields.push(field);
  result.updatedAt = Date.now();
  return result;
}

export function updateSheetField(template, fieldId, changes = {}) {
  const result = clone(template);
  const index = result.fields.findIndex(field => field.id === fieldId);
  if (index < 0) throw new Error("Campo não encontrado.");
  const updated = createSheetField({ ...result.fields[index], ...changes, id: fieldId });
  if (result.fields.some((field, i) => i !== index && field.key === updated.key)) {
    throw new Error("Já existe um campo com esse identificador.");
  }
  if (!result.sections.some(section => section.id === updated.sectionId)) {
    throw new Error("A seção do campo não existe.");
  }
  result.fields[index] = updated;
  result.updatedAt = Date.now();
  return result;
}

export function removeSheetField(template, fieldId) {
  const result = clone(template);
  result.fields = result.fields.filter(field => field.id !== fieldId);
  result.updatedAt = Date.now();
  return result;
}

export function validateSheetTemplate(template) {
  const errors = [];
  if (!template || typeof template !== "object") return { valid: false, errors: ["Modelo de ficha inválido."] };
  if (!clean(template.name, 140)) errors.push("Nome da ficha obrigatório.");
  if (!Array.isArray(template.sections) || !template.sections.length) errors.push("A ficha precisa ter pelo menos uma seção.");
  if (!Array.isArray(template.fields)) errors.push("Lista de campos inválida.");
  const sectionIds = new Set((template.sections || []).map(section => section.id));
  const keys = new Set();
  for (const field of template.fields || []) {
    try { assertKey(field.key); } catch { errors.push(`Identificador inválido: ${field.key}`); }
    if (keys.has(field.key)) errors.push(`Campo duplicado: ${field.key}`);
    keys.add(field.key);
    if (!FIELD_TYPES.includes(field.type)) errors.push(`Tipo inválido: ${field.key}`);
    if (!sectionIds.has(field.sectionId)) errors.push(`Seção inexistente: ${field.key}`);
    if (field.type === "select" && !field.options?.length) errors.push(`Campo de seleção sem opções: ${field.key}`);
    if (field.type === "derived" && (!FORMULA_OPS.includes(field.formula?.op) || !field.formula?.fields?.length)) {
      errors.push(`Fórmula inválida: ${field.key}`);
    }
    if (field.min != null && field.max != null && field.min > field.max) errors.push(`Limites inválidos: ${field.key}`);
  }
  for (const field of template.fields || []) {
    if (field.type === "derived") {
      for (const dependency of field.formula?.fields || []) {
        if (!keys.has(dependency)) errors.push(`Dependência inexistente: ${field.key} → ${dependency}`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

function normalizeFieldValue(field, value) {
  switch (field.type) {
    case "number": {
      const number = Number(value);
      if (!Number.isFinite(number)) throw new TypeError(`${field.label} precisa ser numérico.`);
      if (field.min != null && number < field.min) throw new RangeError(`${field.label} está abaixo do mínimo.`);
      if (field.max != null && number > field.max) throw new RangeError(`${field.label} ultrapassa o máximo.`);
      return number;
    }
    case "checkbox":
      if (typeof value !== "boolean") throw new TypeError(`${field.label} precisa ser verdadeiro ou falso.`);
      return value;
    case "select":
      if (!field.options.includes(String(value))) throw new TypeError(`Opção inválida para ${field.label}.`);
      return String(value);
    case "resource": {
      const max = Math.max(0, finite(value?.max, finite(field.defaultValue?.max, 0)));
      return { max, current: clamp(finite(value?.current, max), 0, max) };
    }
    case "derived":
      return finite(value, 0);
    default:
      return String(value ?? "").slice(0, field.type === "textarea" ? 10000 : 500);
  }
}

export function createCharacterSheetData(template, initialValues = {}) {
  const validation = validateSheetTemplate(template);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  const values = {};
  for (const field of template.fields) {
    const value = Object.hasOwn(initialValues, field.key) ? initialValues[field.key] : field.defaultValue;
    values[field.key] = normalizeFieldValue(field, value);
  }
  return {
    templateId: template.id,
    templateVersion: template.version,
    values,
    updatedAt: Date.now()
  };
}

export function validateCharacterSheetData(template, sheetData) {
  const errors = [];
  if (!sheetData || typeof sheetData !== "object" || !sheetData.values) {
    return { valid: false, errors: ["Dados da ficha inválidos."] };
  }
  if (sheetData.templateId !== template.id) errors.push("Os dados pertencem a outro modelo de ficha.");
  for (const field of template.fields) {
    const value = sheetData.values[field.key];
    if (field.required && (value == null || (typeof value === "string" && !value.trim()))) {
      errors.push(`Campo obrigatório: ${field.label}.`);
    }
    if (field.type === "number" && (!Number.isFinite(Number(value)) ||
        (field.min != null && Number(value) < field.min) ||
        (field.max != null && Number(value) > field.max))) {
      errors.push(`Valor inválido: ${field.label}.`);
    }
    if (field.type === "select" && !field.options.includes(String(value))) {
      errors.push(`Seleção inválida: ${field.label}.`);
    }
  }
  return { valid: errors.length === 0, errors };
}
export function setSheetValue(template, sheetData, fieldKey, value) {
  const field = template.fields.find(item => item.key === fieldKey);
  if (!field) throw new Error("Campo não encontrado.");
  if (field.type === "derived") throw new Error("Campos calculados não podem ser editados diretamente.");
  const result = clone(sheetData);
  result.values[fieldKey] = normalizeFieldValue(field, value);
  result.updatedAt = Date.now();
  return result;
}

export function calculateDerivedFields(template, sheetData) {
  const result = clone(sheetData);
  const byKey = new Map(template.fields.map(field => [field.key, field]));
  const visiting = new Set();
  const calculated = new Set();
  function resolve(key) {
    const field = byKey.get(key);
    if (!field) throw new Error(`Campo de cálculo não encontrado: ${key}`);
    if (field.type !== "derived") return result.values[key];
    if (calculated.has(key)) return result.values[key];
    if (visiting.has(key)) throw new Error("Dependência circular entre campos calculados.");
    visiting.add(key);
    const values = field.formula.fields.map(resolve).map(value => {
      if (value && typeof value === "object" && "current" in value) return finite(value.current, 0);
      return finite(value, 0);
    });
    let computed;
    switch (field.formula.op) {
      case "sum": computed = values.reduce((sum, value) => sum + value, 0); break;
      case "average": computed = values.reduce((sum, value) => sum + value, 0) / values.length; break;
      case "min": computed = Math.min(...values); break;
      case "max": computed = Math.max(...values); break;
      case "subtract": computed = values.slice(1).reduce((value, next) => value - next, values[0]); break;
      case "multiply": computed = values.reduce((total, value) => total * value, 1); break;
      case "divide":
        if (values.slice(1).some(value => value === 0)) throw new RangeError("Divisão por zero em campo calculado.");
        computed = values.slice(1).reduce((value, next) => value / next, values[0]);
        break;
      default: throw new Error("Operação de cálculo desconhecida.");
    }
    if (!Number.isFinite(computed)) throw new RangeError("Resultado calculado inválido.");
    result.values[key] = computed;
    visiting.delete(key);
    calculated.add(key);
    return computed;
  }
  for (const field of template.fields) if (field.type === "derived") resolve(field.key);
  result.updatedAt = Date.now();
  return result;
}
