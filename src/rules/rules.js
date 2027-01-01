
/**
 * DieGhost Nexus
 * Universal Rules Engine
 * Version: 1.0.0
 *
 * Motor universal de regras configuráveis.
 * Suporta regras personalizadas, sistemas híbridos,
 * composição de módulos e importação/exportação JSON.
 *
 * Segurança:
 * - Não executa código JavaScript importado.
 * - Regras são declarativas.
 * - Não depende diretamente do Firestore.
 */

export const RULE_CATEGORIES = [
  "dice",
  "attributes",
  "skills",
  "combat",
  "progression",
  "effects",
  "conditions",
  "inventory",
  "social",
  "exploration",
  "economy",
  "custom"
];

export const RULE_OPERATORS = [
  "equals",
  "not_equals",
  "greater",
  "greater_equal",
  "less",
  "less_equal",
  "contains",
  "not_contains",
  "includes",
  "not_includes",
  "exists",
  "not_exists"
];

export const MERGE_STRATEGIES = {
  APPEND: "append",
  OVERRIDE: "override",
  REJECT: "reject"
};

const ENGINE_VERSION = "1.0.0";
const MAX_RULES = 1000;
const MAX_MODULES = 100;
const MAX_IMPORT_SIZE = 2_000_000;

const now = () => Date.now();

const makeId = (prefix = "rule") =>
  `${prefix}_${globalThis.crypto?.randomUUID?.() || `${now()}_${Math.random().toString(36).slice(2, 10)}`}`;

const clone = value => {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value));
};

const isObject = value =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value);

const isValidString = (value, min = 1, max = 200) =>
  typeof value === "string" &&
  value.trim().length >= min &&
  value.length <= max;

const safeNumber = (value, fallback = 0) =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;

/* ======================================================
   RULE CONDITIONS
====================================================== */

export function createRuleCondition(data = {}) {
  const operator = RULE_OPERATORS.includes(data.operator)
    ? data.operator
    : "equals";

  return {
    id: data.id || makeId("condition"),
    path: String(data.path || ""),
    operator,
    value: data.value ?? null,
    enabled: data.enabled !== false
  };
}

function getPathValue(object, path) {
  if (!path || typeof path !== "string") return undefined;

  const blocked = [
    "__proto__",
    "prototype",
    "constructor"
  ];

  const parts = path.split(".");

  if (parts.some(part => blocked.includes(part))) {
    return undefined;
  }

  let current = object;

  for (const part of parts) {
    if (current == null || !Object.hasOwn(current, part)) {
      return undefined;
    }

    current = current[part];
  }

  return current;
}

export function evaluateRuleCondition(condition, context = {}) {
  if (!condition || condition.enabled === false) {
    return true;
  }

  const actual = getPathValue(context, condition.path);
  const expected = condition.value;

  switch (condition.operator) {
    case "equals":
      return actual === expected;

    case "not_equals":
      return actual !== expected;

    case "greater":
      return Number(actual) > Number(expected);

    case "greater_equal":
      return Number(actual) >= Number(expected);

    case "less":
      return Number(actual) < Number(expected);

    case "less_equal":
      return Number(actual) <= Number(expected);

    case "contains":
      return typeof actual === "string" &&
        actual.includes(String(expected));

    case "not_contains":
      return typeof actual === "string" &&
        !actual.includes(String(expected));

    case "includes":
      return Array.isArray(actual) &&
        actual.includes(expected);

    case "not_includes":
      return Array.isArray(actual) &&
        !actual.includes(expected);

    case "exists":
      return actual !== undefined && actual !== null;

    case "not_exists":
      return actual === undefined || actual === null;

    default:
      return false;
  }
}

export function evaluateRuleConditions(
  conditions = [],
  context = {},
  mode = "all"
) {
  const active = conditions.filter(item => item.enabled !== false);

  if (!active.length) return true;

  const results = active.map(condition =>
    evaluateRuleCondition(condition, context)
  );

  return mode === "any"
    ? results.some(Boolean)
    : results.every(Boolean);
}

/* ======================================================
   RULE ACTIONS
====================================================== */

export function createRuleAction(data = {}) {
  return {
    id: data.id || makeId("action"),
    type: String(data.type || "custom"),
    target: String(data.target || ""),
    parameters: isObject(data.parameters)
      ? clone(data.parameters)
      : {},
    enabled: data.enabled !== false,
    description: String(data.description || "")
  };
}

/**
 * As ações são retornadas como instruções.
 * A execução real será feita pelos módulos responsáveis,
 * como combate, progressão, efeitos e inventário.
 */

export function createRule(data = {}) {
  return {
    id: data.id || makeId("rule"),
    name: String(data.name || "Nova regra"),
    description: String(data.description || ""),
    category: RULE_CATEGORIES.includes(data.category)
      ? data.category
      : "custom",
    enabled: data.enabled !== false,
    priority: safeNumber(data.priority, 0),
    conditionMode: data.conditionMode === "any"
      ? "any"
      : "all",
    conditions: Array.isArray(data.conditions)
      ? data.conditions.map(createRuleCondition)
      : [],
    actions: Array.isArray(data.actions)
      ? data.actions.map(createRuleAction)
      : [],
    config: isObject(data.config)
      ? clone(data.config)
      : {},
    createdAt: data.createdAt || now(),
    updatedAt: now()
  };
}

/* ======================================================
   RULE MODULES
====================================================== */

export function createRuleModule(data = {}) {
  return {
    id: data.id || makeId("module"),
    name: String(data.name || "Novo módulo"),
    description: String(data.description || ""),
    category: RULE_CATEGORIES.includes(data.category)
      ? data.category
      : "custom",
    enabled: data.enabled !== false,
    priority: safeNumber(data.priority, 0),
    settings: isObject(data.settings)
      ? clone(data.settings)
      : {},
    ruleIds: Array.isArray(data.ruleIds)
      ? [...new Set(data.ruleIds.map(String))]
      : []
  };
}

export function setRuleModuleEnabled(ruleSet, moduleId, enabled) {
  const result = clone(ruleSet);
  const module = result.modules.find(item => item.id === moduleId);

  if (!module) {
    throw new Error("Módulo não encontrado.");
  }

  module.enabled = Boolean(enabled);
  result.updatedAt = now();

  return result;
}

export function getEnabledRules(ruleSet) {
  const enabledModules = ruleSet.modules
    .filter(module => module.enabled)
    .map(module => module.id);

  return ruleSet.rules
    .filter(rule => rule.enabled)
    .filter(rule => {
      const module = ruleSet.modules.find(item =>
        item.ruleIds.includes(rule.id)
      );

      return !module || enabledModules.includes(module.id);
    })
    .sort((a, b) => b.priority - a.priority);
}

/* ======================================================
   RULE SETS
====================================================== */

export function createRuleSet(data = {}) {
  return {
    id: data.id || makeId("ruleset"),
    name: String(data.name || "Novo sistema de regras"),
    description: String(data.description || ""),
    version: String(data.version || "1.0.0"),
    engineVersion: ENGINE_VERSION,
    category: RULE_CATEGORIES.includes(data.category)
      ? data.category
      : "custom",
    enabled: data.enabled !== false,

    settings: isObject(data.settings)
      ? clone(data.settings)
      : {},

    modules: Array.isArray(data.modules)
      ? data.modules.map(createRuleModule)
      : [],

    rules: Array.isArray(data.rules)
      ? data.rules.map(createRule)
      : [],

    metadata: isObject(data.metadata)
      ? clone(data.metadata)
      : {},

    createdAt: data.createdAt || now(),
    updatedAt: now()
  };
}

export function addRule(ruleSet, ruleData) {
  const result = clone(ruleSet);

  if (result.rules.length >= MAX_RULES) {
    throw new Error("Limite de regras atingido.");
  }

  const rule = createRule(ruleData);

  if (result.rules.some(item => item.id === rule.id)) {
    throw new Error("Já existe uma regra com esse ID.");
  }

  result.rules.push(rule);
  result.updatedAt = now();

  return result;
}

export function updateRule(ruleSet, ruleId, changes = {}) {
  const result = clone(ruleSet);
  const index = result.rules.findIndex(rule => rule.id === ruleId);

  if (index < 0) {
    throw new Error("Regra não encontrada.");
  }

  const previous = result.rules[index];

  result.rules[index] = createRule({
    ...previous,
    ...changes,
    id: previous.id,
    createdAt: previous.createdAt,
    updatedAt: now()
  });

  result.updatedAt = now();

  return result;
}

export function removeRule(ruleSet, ruleId) {
  const result = clone(ruleSet);

  result.rules = result.rules.filter(rule =>
    rule.id !== ruleId
  );

  result.modules = result.modules.map(module => ({
    ...module,
    ruleIds: module.ruleIds.filter(id => id !== ruleId)
  }));

  result.updatedAt = now();

  return result;
}

/* ======================================================
   EVALUATION
====================================================== */

export function evaluateRule(rule, context = {}) {
  if (!rule || rule.enabled === false) {
    return {
      matched: false,
      ruleId: rule?.id || null,
      actions: []
    };
  }

  const matched = evaluateRuleConditions(
    rule.conditions,
    context,
    rule.conditionMode
  );

  return {
    matched,
    ruleId: rule.id,
    category: rule.category,
    actions: matched
      ? rule.actions.filter(action => action.enabled)
      : []
  };
}

export function evaluateRuleSet(ruleSet, context = {}) {
  if (!ruleSet || ruleSet.enabled === false) {
    return {
      ruleSetId: ruleSet?.id || null,
      matchedRules: [],
      actions: []
    };
  }

  const results = getEnabledRules(ruleSet)
    .map(rule => evaluateRule(rule, context))
    .filter(result => result.matched);

  return {
    ruleSetId: ruleSet.id,
    matchedRules: results.map(result => result.ruleId),
    actions: results.flatMap(result =>
      result.actions.map(action => ({
        ...action,
        sourceRuleId: result.ruleId
      }))
    )
  };
}

/* ======================================================
   COMPOSITION / HYBRID SYSTEMS
====================================================== */

export function mergeRuleSets(
  base,
  additions = [],
  strategy = MERGE_STRATEGIES.APPEND
) {
  if (!Object.values(MERGE_STRATEGIES).includes(strategy)) {
    throw new Error("Estratégia de combinação inválida.");
  }

  const result = clone(base);

  for (const addition of additions) {
    if (!addition) continue;

    for (const rule of addition.rules || []) {
      const existingIndex = result.rules.findIndex(item =>
        item.id === rule.id
      );

      if (existingIndex >= 0) {
        if (strategy === MERGE_STRATEGIES.REJECT) {
          throw new Error(`Regra duplicada: ${rule.id}`);
        }

        if (strategy === MERGE_STRATEGIES.OVERRIDE) {
          result.rules[existingIndex] = clone(rule);
        }

        if (strategy === MERGE_STRATEGIES.APPEND) {
          const copy = clone(rule);
          copy.id = makeId("rule");
          result.rules.push(copy);
        }
      } else {
        result.rules.push(clone(rule));
      }
    }

    for (const module of addition.modules || []) {
      const exists = result.modules.some(item =>
        item.id === module.id
      );

      if (!exists) {
        result.modules.push(clone(module));
      } else if (strategy === MERGE_STRATEGIES.REJECT) {
        throw new Error(`Módulo duplicado: ${module.id}`);
      } else if (strategy === MERGE_STRATEGIES.OVERRIDE) {
        result.modules = result.modules.map(item =>
          item.id === module.id ? clone(module) : item
        );
      }
    }
  }

  if (result.rules.length > MAX_RULES) {
    throw new Error("Limite de regras excedido.");
  }

  if (result.modules.length > MAX_MODULES) {
    throw new Error("Limite de módulos excedido.");
  }

  result.updatedAt = now();

  return result;
}

export function resolveRuleSettings(defaults = {}, overrides = {}) {
  return {
    ...clone(defaults),
    ...clone(overrides)
  };
}

/* ======================================================
   VALIDATION
====================================================== */

export function validateRuleSet(ruleSet) {
  const errors = [];
  const warnings = [];

  if (!isObject(ruleSet)) {
    return {
      valid: false,
      errors: ["Conjunto de regras inválido."],
      warnings
    };
  }

  if (!isValidString(ruleSet.name, 3, 100)) {
    errors.push("O nome deve ter entre 3 e 100 caracteres.");
  }

  if (!Array.isArray(ruleSet.rules)) {
    errors.push("A lista de regras é inválida.");
  } else {
    if (ruleSet.rules.length > MAX_RULES) {
      errors.push("O limite de regras foi excedido.");
    }

    const ids = new Set();

    for (const rule of ruleSet.rules) {
      if (!isObject(rule)) {
        errors.push("Existe uma regra inválida.");
        continue;
      }

      if (!isValidString(rule.id, 1, 150)) {
        errors.push("Uma regra possui ID inválido.");
      } else if (ids.has(rule.id)) {
        errors.push(`ID duplicado: ${rule.id}`);
      } else {
        ids.add(rule.id);
      }

      if (!isValidString(rule.name, 1, 150)) {
        errors.push(`Nome inválido na regra ${rule.id}.`);
      }

      if (!RULE_CATEGORIES.includes(rule.category)) {
        errors.push(`Categoria inválida na regra ${rule.id}.`);
      }

      if (!Array.isArray(rule.conditions)) {
        errors.push(`Condições inválidas na regra ${rule.id}.`);
      }

      if (!Array.isArray(rule.actions)) {
        errors.push(`Ações inválidas na regra ${rule.id}.`);
      }

      for (const condition of rule.conditions || []) {
        if (!RULE_OPERATORS.includes(condition.operator)) {
          errors.push(`Operador inválido na regra ${rule.id}.`);
        }

        if (!isValidString(condition.path, 1, 300)) {
          errors.push(`Caminho inválido na regra ${rule.id}.`);
        }
      }

      for (const action of rule.actions || []) {
        if (!isValidString(action.type, 1, 100)) {
          errors.push(`Tipo de ação inválido na regra ${rule.id}.`);
        }
      }

      if (!rule.conditions?.length) {
        warnings.push(`A regra "${rule.name}" não possui condições.`);
      }

      if (!rule.actions?.length) {
        warnings.push(`A regra "${rule.name}" não possui ações.`);
      }
    }
  }

  if (!Array.isArray(ruleSet.modules)) {
    errors.push("A lista de módulos é inválida.");
  } else if (ruleSet.modules.length > MAX_MODULES) {
    errors.push("O limite de módulos foi excedido.");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

/* ======================================================
   IMPORT / EXPORT
====================================================== */

export function exportRuleSet(ruleSet, pretty = true) {
  const validation = validateRuleSet(ruleSet);

  if (!validation.valid) {
    throw new Error(
      `Não é possível exportar: ${validation.errors.join("; ")}`
    );
  }

  return JSON.stringify({
    format: "DieGhostNexus.RuleSet",
    formatVersion: "1.0.0",
    exportedAt: now(),
    data: ruleSet
  }, null, pretty ? 2 : 0);
}

export function importRuleSet(json) {
  if (typeof json !== "string") {
    throw new Error("O arquivo precisa ser um texto JSON.");
  }

  if (json.length > MAX_IMPORT_SIZE) {
    throw new Error("O arquivo ultrapassa o tamanho permitido.");
  }

  let parsed;

  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("O arquivo JSON está malformado.");
  }

  if (
    parsed.format !== "DieGhostNexus.RuleSet" ||
    !isObject(parsed.data)
  ) {
    throw new Error("Formato de arquivo incompatível.");
  }

  const ruleSet = createRuleSet(parsed.data);
  const validation = validateRuleSet(ruleSet);

  if (!validation.valid) {
    throw new Error(validation.errors.join("; "));
  }

  return ruleSet;
}

/* ======================================================
   DEFAULT SYSTEM
====================================================== */

export function createDefaultRuleSet() {
  return createRuleSet({
    name: "Sistema Universal DieGhost Nexus",
    description: "Base inicial para sistemas de RPG personalizados.",
    category: "custom",
    settings: {
      allowCustomRules: true,
      allowHybridSystems: true,
      automaticExecution: false,
      defaultConditionMode: "all"
    },
    modules: RULE_CATEGORIES.map(category => ({
      id: `module_${category}`,
      name: category.charAt(0).toUpperCase() + category.slice(1),
      category,
      enabled: true,
      ruleIds: []
    }))
  });
}

/* ======================================================
   USER INTERFACE
====================================================== */

export function mountRules({ container, user }) {
  if (!container) {
    throw new Error("Container não encontrado.");
  }

  let ruleSet = createDefaultRuleSet();
  let destroyed = false;
  let hydrating = true;
  let dataStore = null;

  container.innerHTML = `
    <section class="nexus-rules">
      <header>
        <h2>Motor de Regras</h2>
        <p>Crie, combine e gerencie sistemas de RPG.</p>
      </header>

      <div class="rules-toolbar">
        <button id="rules-add">+ Nova regra</button>
        <button id="rules-export">Exportar JSON</button>
        <button id="rules-import">Importar JSON</button>
        <input id="rules-file" type="file"
          accept=".json,application/json" hidden>
      </div>

      <div id="rules-summary"></div>
      <div id="rules-modules"></div>
      <div id="rules-list"></div>
      <div id="rules-message" role="status"></div>
    </section>
  `;

  const $ = selector => container.querySelector(selector);

  const escapeHTML = value =>
    String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);

  async function persistRuleSet() {
    if (!user?.uid || hydrating) return;
    try {
      if (!dataStore) return;
      await dataStore.saveRecord(user, "rules", "default", ruleSet);
      message("Alterações salvas.");
    } catch (error) {
      message(error.message || "Não foi possível salvar as regras.", true);
    }
  }

  async function hydrateRuleSet() {
    if (!user?.uid) {
      hydrating = false;
      render();
      return;
    }
    try {
      dataStore = await import("../data/store.js");
      const saved = await dataStore.listRecords(user, "rules");
      if (destroyed) return;
      const record = saved.find(item => item.id === "default");
      if (record) {
        delete record.ownerId;
        delete record.updatedAt;
        delete record.createdAt;
        const validation = validateRuleSet(record);
        if (validation.valid) ruleSet = record;
      }
    } catch (error) {
      message(error.message || "Não foi possível carregar as regras.", true);
    } finally {
      hydrating = false;
      if (!destroyed) render();
    }
  }

  const message = (text, error = false) => {
    $("#rules-message").textContent = text;
    $("#rules-message").style.color = error
      ? "#ff7777"
      : "#8ee6b0";
  };

  function render() {
    $("#rules-summary").innerHTML = `
      <div class="rules-card">
        <strong>${escapeHTML(ruleSet.name)}</strong>
        <p>${ruleSet.rules.length} regras cadastradas</p>
        <p>${ruleSet.modules.filter(m => m.enabled).length}
          módulos ativos</p>
      </div>
    `;

    $("#rules-modules").innerHTML = `
      <h3>Módulos do sistema</h3>
      <div class="rules-module-grid">
        ${ruleSet.modules.map(module => `
          <label class="rules-module">
            <input type="checkbox"
              data-module="${escapeHTML(module.id)}"
              ${module.enabled ? "checked" : ""}>
            ${escapeHTML(module.name)}
          </label>
        `).join("")}
      </div>
    `;

    $("#rules-list").innerHTML = `
      <h3>Regras cadastradas</h3>
      ${ruleSet.rules.length
        ? ruleSet.rules.map(rule => `
          <article class="rules-card">
            <strong>${escapeHTML(rule.name)}</strong>
            <p>${escapeHTML(rule.description)}</p>
            <small>
              ${escapeHTML(rule.category)}
              · Prioridade ${rule.priority}
              · ${rule.enabled ? "Ativa" : "Desativada"}
            </small>
            <div>
              <button data-toggle="${escapeHTML(rule.id)}">
                ${rule.enabled ? "Desativar" : "Ativar"}
              </button>
              <button data-delete="${escapeHTML(rule.id)}">
                Excluir
              </button>
            </div>
          </article>
        `).join("")
        : "<p>Nenhuma regra cadastrada.</p>"
      }
    `;
  }

  $("#rules-add").addEventListener("click", () => {
    const name = prompt("Nome da regra:");

    if (!name?.trim()) return;

    const description = prompt("Descrição da regra:") || "";

    const categoryInput = prompt(
      `Categoria: ${RULE_CATEGORIES.join(", ")}`,
      "custom"
    ) || "custom";

    const category = RULE_CATEGORIES.includes(categoryInput)
      ? categoryInput
      : "custom";

    const rule = createRule({
      name: name.trim(),
      description,
      category
    });

    ruleSet = addRule(ruleSet, rule);
    render();
    persistRuleSet();
    message("Regra criada. Para adicionar condições e ações avançadas, exporte o JSON, edite o conjunto e importe-o novamente.");
  });

  $("#rules-modules").addEventListener("change", event => {
    const id = event.target.dataset.module;
    if (!id) return;

    ruleSet = setRuleModuleEnabled(
      ruleSet,
      id,
      event.target.checked
    );

    render();
    persistRuleSet();
  });

  $("#rules-list").addEventListener("click", event => {
    const toggleId = event.target.dataset.toggle;
    const deleteId = event.target.dataset.delete;

    if (toggleId) {
      const rule = ruleSet.rules.find(item => item.id === toggleId);

      ruleSet = updateRule(ruleSet, toggleId, {
        enabled: !rule.enabled
      });

      render();
      persistRuleSet();
    }

    if (deleteId && confirm("Excluir esta regra?")) {
      ruleSet = removeRule(ruleSet, deleteId);
      render();
      persistRuleSet();
      message("Regra removida.");
    }
  });

  $("#rules-export").addEventListener("click", () => {
    try {
      const json = exportRuleSet(ruleSet);
      const blob = new Blob([json], {
        type: "application/json"
      });

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = url;
      link.download = "dieghost-ruleset.json";
      link.click();

      URL.revokeObjectURL(url);
      message("Sistema exportado.");
    } catch (error) {
      message(error.message, true);
    }
  });

  $("#rules-import").addEventListener("click", () => {
    $("#rules-file").click();
  });

  $("#rules-file").addEventListener("change", async event => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const json = await file.text();
      ruleSet = importRuleSet(json);
      render();
      await persistRuleSet();
      message("Sistema importado com sucesso.");
    } catch (error) {
      message(error.message, true);
    }

    event.target.value = "";
  });

  render();
  hydrateRuleSet();

  return {
    getRuleSet: () => clone(ruleSet),

    setRuleSet: value => {
      const validation = validateRuleSet(value);

      if (!validation.valid) {
        throw new Error(validation.errors.join("; "));
      }

      ruleSet = clone(value);
      render();
      persistRuleSet();
    },

    destroy() {
      destroyed = true;
      container.innerHTML = "";
    }
  };
}

/* ======================================================
   ENGINE FACADE
====================================================== */

export const RulesEngine = {
  createRule,
  createRuleCondition,
  createRuleAction,
  createRuleModule,
  createRuleSet,
  createDefaultRuleSet,

  addRule,
  updateRule,
  removeRule,

  evaluateRuleCondition,
  evaluateRuleConditions,
  evaluateRule,
  evaluateRuleSet,

  setRuleModuleEnabled,
  getEnabledRules,

  mergeRuleSets,
  resolveRuleSettings,

  validateRuleSet,
  exportRuleSet,
  importRuleSet,

  mountRules
};
