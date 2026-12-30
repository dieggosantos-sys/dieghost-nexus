
/**
 * DieGhost Nexus
 * Conditions System
 * Version: 1.0.0
 *
 * Sistema universal de condições de RPG.
 */

const CONDITION_TYPES = [
  "physical",
  "mental",
  "emotional",
  "magical",
  "elemental",
  "environmental",
  "custom"
];

const CONDITION_SEVERITIES = [
  "minor",
  "moderate",
  "severe",
  "critical"
];

const CONDITION_CONTROL = [
  "none",
  "restricted",
  "disabled",
  "controlled"
];

const DEFAULT_CONDITIONS = [
  {
    name: "Atordoado",
    type: "physical",
    severity: "moderate",
    control: "restricted",
    description: "Dificuldade para realizar ações.",
    tags: ["controle", "combate"]
  },
  {
    name: "Paralisado",
    type: "physical",
    severity: "severe",
    control: "disabled",
    description: "Não consegue movimentar o corpo.",
    tags: ["controle", "combate"]
  },
  {
    name: "Cego",
    type: "physical",
    severity: "severe",
    control: "restricted",
    description: "Perda temporária ou permanente da visão.",
    tags: ["sentidos"]
  },
  {
    name: "Surdo",
    type: "physical",
    severity: "moderate",
    control: "none",
    description: "Perda da capacidade auditiva.",
    tags: ["sentidos"]
  },
  {
    name: "Envenenado",
    type: "physical",
    severity: "moderate",
    control: "none",
    description: "Afetado por uma substância tóxica.",
    tags: ["veneno"]
  },
  {
    name: "Sangrando",
    type: "physical",
    severity: "moderate",
    control: "none",
    description: "Perda contínua de sangue.",
    tags: ["dano"]
  },
  {
    name: "Queimado",
    type: "physical",
    severity: "moderate",
    control: "none",
    description: "Ferimentos causados por calor ou fogo.",
    tags: ["fogo"]
  },
  {
    name: "Congelado",
    type: "elemental",
    severity: "severe",
    control: "restricted",
    description: "Movimentos prejudicados pelo frio extremo.",
    tags: ["gelo"]
  },
  {
    name: "Amedrontado",
    type: "emotional",
    severity: "moderate",
    control: "restricted",
    description: "Medo intenso prejudica suas decisões.",
    tags: ["medo", "mental"]
  },
  {
    name: "Confuso",
    type: "mental",
    severity: "moderate",
    control: "restricted",
    description: "Dificuldade de raciocínio e orientação.",
    tags: ["mental"]
  },
  {
    name: "Enlouquecido",
    type: "mental",
    severity: "severe",
    control: "none",
    description: "Percepções e pensamentos comprometidos.",
    tags: ["mental"]
  },
  {
    name: "Invisível",
    type: "magical",
    severity: "moderate",
    control: "none",
    description: "Não pode ser visto normalmente.",
    tags: ["ocultação"]
  },
  {
    name: "Silenciado",
    type: "magical",
    severity: "moderate",
    control: "restricted",
    description: "Impedido de produzir sons ou falar.",
    tags: ["magia"]
  },
  {
    name: "Enfraquecido",
    type: "physical",
    severity: "moderate",
    control: "none",
    description: "Capacidades físicas reduzidas.",
    tags: ["atributos"]
  },
  {
    name: "Inconsciente",
    type: "physical",
    severity: "critical",
    control: "disabled",
    description: "Perda completa da consciência.",
    tags: ["incapacitação"]
  }
];

const MAX_CONDITIONS = 200;
const MAX_DURATION = 100000;

/* =====================================================
   UTILITÁRIOS
===================================================== */

function createId() {
  return globalThis.crypto?.randomUUID?.() ||
    `condition_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function number(value, fallback = 0) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function clone(value) {
  return structuredClone(value);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

/* =====================================================
   CRIAÇÃO DE CONDIÇÕES
===================================================== */

export function createCondition(data = {}) {
  const duration = data.duration === "permanent"
    ? "permanent"
    : Math.min(
        MAX_DURATION,
        Math.max(0, Math.floor(number(data.duration, 1)))
      );

  return {
    id: data.id || createId(),

    name: String(data.name || "Condição personalizada").slice(0, 100),
    description: String(data.description || "").slice(0, 1000),

    type: CONDITION_TYPES.includes(data.type)
      ? data.type
      : "custom",

    severity: CONDITION_SEVERITIES.includes(data.severity)
      ? data.severity
      : "minor",

    control: CONDITION_CONTROL.includes(data.control)
      ? data.control
      : "none",

    duration,
    remainingDuration: data.remainingDuration ?? duration,

    source: data.source || null,

    effects: Array.isArray(data.effects)
      ? clone(data.effects)
      : [],

    resistances: Array.isArray(data.resistances)
      ? [...data.resistances]
      : [],

    immunities: Array.isArray(data.immunities)
      ? [...data.immunities]
      : [],

    tags: Array.isArray(data.tags)
      ? [...data.tags]
      : [],

    removable: data.removable !== false,
    active: data.active !== false,

    createdAt: data.createdAt || new Date().toISOString()
  };
}

/* =====================================================
   BIBLIOTECA PADRÃO
===================================================== */

export function getDefaultConditions() {
  return DEFAULT_CONDITIONS.map(condition =>
    createCondition(condition)
  );
}

export function createConditionFromTemplate(name, custom = {}) {
  const template = DEFAULT_CONDITIONS.find(condition =>
    condition.name.toLowerCase() === String(name).toLowerCase()
  );

  if (!template) {
    throw new Error("Condição padrão não encontrada.");
  }

  return createCondition({
    ...template,
    ...custom,
    id: undefined
  });
}

/* =====================================================
   RESISTÊNCIAS E IMUNIDADES
===================================================== */

export function isImmune(target, condition) {
  const immunities = target?.immunities || [];

  return immunities.includes(condition.name) ||
    immunities.includes(condition.type) ||
    immunities.includes("*");
}

export function getResistance(target, condition) {
  const resistances = target?.resistances || [];

  return resistances.find(resistance =>
    resistance.name === condition.name ||
    resistance.type === condition.type
  ) || null;
}

export function applyResistance(condition, resistance) {
  const result = clone(condition);

  if (!resistance) return result;

  if (resistance.durationMultiplier !== undefined) {
    if (result.remainingDuration !== "permanent") {
      result.remainingDuration = Math.max(
        0,
        Math.floor(
          result.remainingDuration *
          Math.max(0, number(resistance.durationMultiplier, 1))
        )
      );
    }
  }

  if (resistance.severityReduction) {
    const index = CONDITION_SEVERITIES.indexOf(result.severity);

    result.severity = CONDITION_SEVERITIES[
      Math.max(0, index - Math.max(
        0,
        Math.floor(number(resistance.severityReduction))
      ))
    ];
  }

  return result;
}

/* =====================================================
   APLICAR E REMOVER
===================================================== */

export function applyCondition(target, conditionData) {
  if (!target || typeof target !== "object") {
    throw new Error("Alvo inválido.");
  }

  target.conditions ||= [];

  if (target.conditions.length >= MAX_CONDITIONS) {
    throw new Error("Limite de condições atingido.");
  }

  const condition = createCondition(conditionData);

  if (isImmune(target, condition)) {
    return {
      applied: false,
      immune: true,
      condition
    };
  }

  const resistance = getResistance(target, condition);
  const finalCondition = applyResistance(condition, resistance);

  if (
    finalCondition.remainingDuration !== "permanent" &&
    finalCondition.remainingDuration <= 0
  ) {
    return {
      applied: false,
      resisted: true,
      condition: finalCondition
    };
  }

  const existing = target.conditions.find(item =>
    item.name === finalCondition.name && item.active
  );

  if (existing) {
    if (finalCondition.remainingDuration === "permanent") {
      existing.remainingDuration = "permanent";
    } else if (existing.remainingDuration !== "permanent") {
      existing.remainingDuration = Math.max(
        existing.remainingDuration,
        finalCondition.remainingDuration
      );
    }

    existing.severity = CONDITION_SEVERITIES[
      Math.max(
        CONDITION_SEVERITIES.indexOf(existing.severity),
        CONDITION_SEVERITIES.indexOf(finalCondition.severity)
      )
    ];

    return {
      applied: true,
      refreshed: true,
      condition: existing
    };
  }

  target.conditions.push(finalCondition);

  return {
    applied: true,
    refreshed: false,
    condition: finalCondition
  };
}

export function removeCondition(target, conditionId) {
  if (!target?.conditions) return false;

  const index = target.conditions.findIndex(
    condition => condition.id === conditionId
  );

  if (index === -1) return false;

  if (target.conditions[index].removable === false) {
    return false;
  }

  target.conditions.splice(index, 1);

  return true;
}

export function removeConditionByName(target, name) {
  if (!target?.conditions) return 0;

  const before = target.conditions.length;

  target.conditions = target.conditions.filter(condition =>
    condition.name !== name || condition.removable === false
  );

  return before - target.conditions.length;
}

export function clearConditions(target, includePermanent = false) {
  if (!target?.conditions) return 0;

  const before = target.conditions.length;

  target.conditions = target.conditions.filter(condition => {
    if (condition.removable === false) return true;

    if (
      condition.remainingDuration === "permanent" &&
      !includePermanent
    ) {
      return true;
    }

    return false;
  });

  return before - target.conditions.length;
}

/* =====================================================
   DURAÇÃO
===================================================== */

export function processConditions(target) {
  if (!target?.conditions) {
    return {
      expired: [],
      remaining: []
    };
  }

  const expired = [];

  for (const condition of target.conditions) {
    if (!condition.active) continue;

    if (condition.remainingDuration === "permanent") {
      continue;
    }

    condition.remainingDuration--;

    if (condition.remainingDuration <= 0) {
      expired.push(condition.id);
    }
  }

  target.conditions = target.conditions.filter(
    condition => !expired.includes(condition.id)
  );

  return {
    expired,
    remaining: target.conditions
  };
}

/* =====================================================
   CONSULTAS E REGRAS
===================================================== */

export function getActiveConditions(target) {
  return (target?.conditions || []).filter(
    condition => condition.active
  );
}

export function hasCondition(target, nameOrId) {
  return getActiveConditions(target).some(condition =>
    condition.name === nameOrId ||
    condition.id === nameOrId
  );
}

export function getConditionsByType(target, type) {
  return getActiveConditions(target).filter(
    condition => condition.type === type
  );
}

export function canPerformAction(target, actionType) {
  const conditions = getActiveConditions(target);

  if (conditions.some(condition =>
    condition.control === "disabled"
  )) {
    return {
      allowed: false,
      reason: "Personagem incapacitado por uma condição."
    };
  }

  const restrictions = {
    movement: ["Atordoado", "Paralisado", "Congelado"],
    speech: ["Silenciado"],
    vision: ["Cego"],
    hearing: ["Surdo"],
    concentration: ["Confuso", "Enlouquecido"]
  };

  const blocked = restrictions[actionType] || [];

  const restriction = conditions.find(condition =>
    blocked.includes(condition.name)
  );

  if (restriction) {
    return {
      allowed: false,
      reason: `Condição ativa: ${restriction.name}.`
    };
  }

  return {
    allowed: true,
    reason: null
  };
}

export function getConditionSummary(target) {
  const conditions = getActiveConditions(target);

  return {
    total: conditions.length,

    minor: conditions.filter(
      condition => condition.severity === "minor"
    ).length,

    moderate: conditions.filter(
      condition => condition.severity === "moderate"
    ).length,

    severe: conditions.filter(
      condition => condition.severity === "severe"
    ).length,

    critical: conditions.filter(
      condition => condition.severity === "critical"
    ).length,

    conditions
  };
}

/* =====================================================
   INTERFACE
===================================================== */

export function mountConditions({ container }) {
  if (!container) {
    throw new Error("Container não informado.");
  }

  let conditions = getDefaultConditions();

  container.innerHTML = `
    <section class="nexus-conditions">
      <style>
        .nexus-conditions {
          color:#e8e8f0;
          font-family:inherit;
        }

        .conditions-header {
          display:flex;
          justify-content:space-between;
          align-items:center;
          flex-wrap:wrap;
          gap:12px;
          margin-bottom:20px;
        }

        .conditions-header h2 {
          margin:0;
          font-size:23px;
        }

        .conditions-button {
          background:#7655dc;
          color:white;
          border:0;
          border-radius:8px;
          padding:10px 15px;
          cursor:pointer;
        }

        .conditions-grid {
          display:grid;
          grid-template-columns:repeat(auto-fill,minmax(240px,1fr));
          gap:13px;
        }

        .condition-card {
          background:#171722;
          border:1px solid #303044;
          border-radius:12px;
          padding:15px;
        }

        .condition-card h3 {
          margin:0 0 8px;
        }

        .condition-muted {
          color:#9292a8;
          font-size:13px;
        }

        .condition-form {
          display:grid;
          gap:10px;
          padding:16px;
          margin-bottom:18px;
          background:#171722;
          border:1px solid #303044;
          border-radius:12px;
        }

        .condition-form input,
        .condition-form textarea,
        .condition-form select {
          width:100%;
          box-sizing:border-box;
          padding:10px;
          border:1px solid #39394d;
          border-radius:8px;
          background:#101019;
          color:#eee;
        }

        .condition-actions {
          display:flex;
          flex-wrap:wrap;
          gap:8px;
          margin-top:12px;
        }

        .condition-actions button {
          background:#252536;
          color:#eee;
          border:1px solid #44445a;
          border-radius:7px;
          padding:8px 10px;
          cursor:pointer;
        }

        .condition-empty {
          padding:30px;
          text-align:center;
          color:#9292a8;
          background:#171722;
          border:1px dashed #39394d;
          border-radius:12px;
        }
      </style>

      <div class="conditions-header">
        <div>
          <h2>Condições</h2>
          <p class="condition-muted">
            Biblioteca de estados e limitações dos personagens.
          </p>
        </div>

        <button class="conditions-button" id="newCondition">
          + Nova condição
        </button>
      </div>

      <div id="conditionForm"></div>
      <div id="conditionsGrid" class="conditions-grid"></div>
    </section>
  `;

  const formArea = container.querySelector("#conditionForm");
  const grid = container.querySelector("#conditionsGrid");

  function render() {
    if (!conditions.length) {
      grid.innerHTML = `
        <div class="condition-empty">
          Nenhuma condição cadastrada.
        </div>
      `;
      return;
    }

    grid.innerHTML = conditions.map(condition => `
      <article class="condition-card">
        <h3>${escapeHTML(condition.name)}</h3>

        <p class="condition-muted">
          ${escapeHTML(condition.description)}
        </p>

        <p>Tipo: ${escapeHTML(condition.type)}</p>
        <p>Severidade: ${escapeHTML(condition.severity)}</p>

        <p>
          Duração:
          ${condition.remainingDuration === "permanent"
            ? "Permanente"
            : `${condition.remainingDuration} turno(s)`}
        </p>

        <div class="condition-actions">
          <button data-action="duplicate" data-id="${escapeHTML(condition.id)}">
            Duplicar
          </button>

          <button data-action="remove" data-id="${escapeHTML(condition.id)}">
            Excluir
          </button>
        </div>
      </article>
    `).join("");
  }

  function showForm() {
    formArea.innerHTML = `
      <form class="condition-form" id="newConditionForm">
        <strong>Criar condição</strong>

        <input name="name"
          placeholder="Nome"
          maxlength="100"
          required>

        <textarea name="description"
          placeholder="Descrição"
          maxlength="1000"></textarea>

        <select name="type">
          ${CONDITION_TYPES.map(type =>
            `<option value="${type}">${type}</option>`
          ).join("")}
        </select>

        <select name="severity">
          ${CONDITION_SEVERITIES.map(severity =>
            `<option value="${severity}">${severity}</option>`
          ).join("")}
        </select>

        <select name="control">
          ${CONDITION_CONTROL.map(control =>
            `<option value="${control}">${control}</option>`
          ).join("")}
        </select>

        <input name="duration"
          type="number"
          min="1"
          value="1"
          placeholder="Duração em turnos">

        <div class="condition-actions">
          <button class="conditions-button" type="submit">
            Salvar
          </button>

          <button type="button" id="cancelCondition">
            Cancelar
          </button>
        </div>
      </form>
    `;

    formArea.querySelector("#cancelCondition")
      .addEventListener("click", () => {
        formArea.innerHTML = "";
      });

    formArea.querySelector("#newConditionForm")
      .addEventListener("submit", event => {
        event.preventDefault();

        const form = new FormData(event.currentTarget);

        try {
          conditions.push(createCondition({
            name: String(form.get("name")).trim(),
            description: String(form.get("description")).trim(),
            type: form.get("type"),
            severity: form.get("severity"),
            control: form.get("control"),
            duration: Number(form.get("duration"))
          }));

          formArea.innerHTML = "";
          render();
        } catch (error) {
          alert(error.message);
        }
      });
  }

  grid.addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const condition = conditions.find(
      item => item.id === button.dataset.id
    );

    if (!condition) return;

    if (button.dataset.action === "remove") {
      conditions = conditions.filter(
        item => item.id !== condition.id
      );
    }

    if (button.dataset.action === "duplicate") {
      conditions.push(createCondition({
        ...clone(condition),
        id: undefined,
        name: `${condition.name} (cópia)`
      }));
    }

    render();
  });

  container.querySelector("#newCondition")
    .addEventListener("click", showForm);

  render();

  return {
    getConditions: () => clone(conditions),

    add(condition) {
      conditions.push(createCondition(condition));
      render();
    },

    destroy() {
      container.innerHTML = "";
    }
  };
}

/* =====================================================
   EXPORTAÇÃO CENTRAL
===================================================== */

export const ConditionsEngine = {
  types: CONDITION_TYPES,
  severities: CONDITION_SEVERITIES,
  controls: CONDITION_CONTROL,

  create: createCondition,
  defaults: getDefaultConditions,
  fromTemplate: createConditionFromTemplate,

  apply: applyCondition,
  remove: removeCondition,
  removeByName: removeConditionByName,
  clear: clearConditions,

  isImmune,
  getResistance,
  applyResistance,

  process: processConditions,

  getActive: getActiveConditions,
  has: hasCondition,
  getByType: getConditionsByType,

  canPerformAction,
  summary: getConditionSummary
};
