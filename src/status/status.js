
/**
 * DieGhost Nexus
 * Status System
 * Version: 1.0.0
 *
 * Gerenciamento universal de status dos personagens.
 */

const MAX_RESOURCES = 100;
const MAX_HISTORY = 200;

const DEFAULT_RESOURCES = [
  {
    id: "health",
    name: "Vida",
    abbreviation: "HP",
    current: 100,
    maximum: 100,
    color: "#e05262",
    recovery: 0,
    visible: true,
    protected: true
  },
  {
    id: "energy",
    name: "Energia",
    abbreviation: "EN",
    current: 100,
    maximum: 100,
    color: "#5b91f5",
    recovery: 0,
    visible: true
  },
  {
    id: "stamina",
    name: "Vigor",
    abbreviation: "VG",
    current: 100,
    maximum: 100,
    color: "#42bd88",
    recovery: 0,
    visible: true
  }
];

const STATUS_FLAGS = [
  "alive",
  "defeated",
  "unconscious",
  "incapacitated",
  "protected",
  "hidden",
  "invulnerable",
  "custom"
];

/* =====================================================
   UTILITÁRIOS
===================================================== */

function createId() {
  return globalThis.crypto?.randomUUID?.() ||
    `status_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function number(value, fallback = 0) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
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
   RECURSOS
===================================================== */

export function createResource(data = {}) {
  const maximum = Math.max(0, number(data.maximum, 100));

  return {
    id: data.id || createId(),
    name: String(data.name || "Recurso").slice(0, 70),
    abbreviation: String(data.abbreviation || "").slice(0, 8),

    current: clamp(number(data.current, maximum), 0, maximum),
    maximum,

    color: data.color || "#7655dc",
    recovery: number(data.recovery, 0),

    visible: data.visible !== false,
    protected: Boolean(data.protected),

    description: String(data.description || "").slice(0, 500)
  };
}

export function createStatus(data = {}) {
  const resources = Array.isArray(data.resources)
    ? data.resources.map(createResource)
    : DEFAULT_RESOURCES.map(createResource);

  return {
    id: data.id || createId(),

    characterId: data.characterId || "",
    characterName: data.characterName || "Personagem",

    resources,

    flags: Array.isArray(data.flags)
      ? [...new Set(data.flags.filter(flag =>
          STATUS_FLAGS.includes(flag)
        ))]
      : ["alive"],

    custom: data.custom && typeof data.custom === "object"
      ? clone(data.custom)
      : {},

    history: Array.isArray(data.history)
      ? data.history.slice(-MAX_HISTORY)
      : [],

    createdAt: data.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

/* =====================================================
   CONSULTA DE RECURSOS
===================================================== */

export function getResource(status, resourceId) {
  return status?.resources?.find(
    resource => resource.id === resourceId
  ) || null;
}

export function getResourcePercentage(resource) {
  if (!resource || resource.maximum <= 0) return 0;

  return Math.round(
    clamp(resource.current / resource.maximum * 100, 0, 100)
  );
}

export function getResourceState(resource) {
  if (!resource) return "unknown";

  const percentage = getResourcePercentage(resource);

  if (percentage <= 0) return "empty";
  if (percentage <= 25) return "critical";
  if (percentage <= 50) return "low";
  if (percentage <= 75) return "moderate";

  return "normal";
}

/* =====================================================
   MODIFICAÇÃO DE RECURSOS
===================================================== */

function recordHistory(status, entry) {
  status.history ||= [];

  status.history.push({
    id: createId(),
    ...entry,
    date: new Date().toISOString()
  });

  if (status.history.length > MAX_HISTORY) {
    status.history = status.history.slice(-MAX_HISTORY);
  }

  status.updatedAt = new Date().toISOString();
}

export function changeResource(status, resourceId, amount, reason = "Alteração") {
  const resource = getResource(status, resourceId);

  if (!resource) {
    throw new Error("Recurso não encontrado.");
  }

  if (resource.protected) {
    // Recursos protegidos impedem alterações no limite máximo,
    // mas permitem consumo e recuperação normalmente.
  }

  const value = number(amount);

  const previous = resource.current;

  resource.current = clamp(
    resource.current + value,
    0,
    resource.maximum
  );

  const difference = resource.current - previous;

  recordHistory(status, {
    type: difference >= 0 ? "recovery" : "consumption",
    resourceId,
    resourceName: resource.name,
    amount: difference,
    reason
  });

  return {
    resource,
    previous,
    current: resource.current,
    difference
  };
}

export function setResource(status, resourceId, value, reason = "Valor definido") {
  const resource = getResource(status, resourceId);

  if (!resource) {
    throw new Error("Recurso não encontrado.");
  }

  const previous = resource.current;

  resource.current = clamp(
    number(value),
    0,
    resource.maximum
  );

  recordHistory(status, {
    type: "set",
    resourceId,
    resourceName: resource.name,
    amount: resource.current - previous,
    reason
  });

  return resource;
}

export function setResourceMaximum(status, resourceId, maximum) {
  const resource = getResource(status, resourceId);

  if (!resource) {
    throw new Error("Recurso não encontrado.");
  }

  const previous = resource.maximum;

  resource.maximum = Math.max(0, number(maximum));
  resource.current = Math.min(resource.current, resource.maximum);

  recordHistory(status, {
    type: "maximum_changed",
    resourceId,
    previous,
    maximum: resource.maximum
  });

  return resource;
}

export function addResource(status, data) {
  status.resources ||= [];

  if (status.resources.length >= MAX_RESOURCES) {
    throw new Error("Limite de recursos atingido.");
  }

  const resource = createResource(data);

  if (status.resources.some(item => item.id === resource.id)) {
    throw new Error("Já existe um recurso com esse identificador.");
  }

  status.resources.push(resource);

  recordHistory(status, {
    type: "resource_added",
    resourceId: resource.id,
    resourceName: resource.name
  });

  return resource;
}

export function removeResource(status, resourceId) {
  const resource = getResource(status, resourceId);

  if (!resource) return false;

  if (resource.protected) {
    throw new Error("Este recurso não pode ser removido.");
  }

  status.resources = status.resources.filter(
    item => item.id !== resourceId
  );

  recordHistory(status, {
    type: "resource_removed",
    resourceId,
    resourceName: resource.name
  });

  return true;
}

/* =====================================================
   RECUPERAÇÃO AUTOMÁTICA
===================================================== */

export function recoverResources(status, multiplier = 1) {
  const results = [];

  for (const resource of status.resources || []) {
    if (resource.recovery === 0) continue;

    const amount = resource.recovery * number(multiplier, 1);

    results.push(
      changeResource(
        status,
        resource.id,
        amount,
        "Recuperação automática"
      )
    );
  }

  return results;
}

export function recoverAllResources(status, percentage = 100) {
  const results = [];

  for (const resource of status.resources || []) {
    const amount = resource.maximum * clamp(
      number(percentage),
      0,
      100
    ) / 100;

    results.push(
      setResource(
        status,
        resource.id,
        amount,
        "Recuperação percentual"
      )
    );
  }

  return results;
}

/* =====================================================
   ESTADOS DO PERSONAGEM
===================================================== */

export function setFlag(status, flag, active = true) {
  if (!STATUS_FLAGS.includes(flag)) {
    throw new Error("Estado inválido.");
  }

  status.flags ||= [];

  if (active && !status.flags.includes(flag)) {
    status.flags.push(flag);
  }

  if (!active) {
    status.flags = status.flags.filter(item => item !== flag);
  }

  status.updatedAt = new Date().toISOString();

  return status.flags;
}

export function hasFlag(status, flag) {
  return (status?.flags || []).includes(flag);
}

export function isAlive(status) {
  const health = getResource(status, "health");

  return Boolean(
    health &&
    health.current > 0 &&
    !hasFlag(status, "defeated")
  );
}

export function checkStatus(status) {
  const health = getResource(status, "health");

  if (!health) {
    return {
      alive: true,
      defeated: false,
      health: null
    };
  }

  const defeated = health.current <= 0;

  setFlag(status, "defeated", defeated);
  setFlag(status, "alive", !defeated);

  return {
    alive: !defeated,
    defeated,
    health: health.current
  };
}

/* =====================================================
   DADOS PERSONALIZADOS
===================================================== */

export function setCustomStatus(status, key, value) {
  if (!key || typeof key !== "string") {
    throw new Error("Identificador inválido.");
  }

  status.custom[key] = value;
  status.updatedAt = new Date().toISOString();

  return value;
}

export function getCustomStatus(status, key) {
  return status?.custom?.[key];
}

export function removeCustomStatus(status, key) {
  if (!status?.custom || !(key in status.custom)) {
    return false;
  }

  delete status.custom[key];
  status.updatedAt = new Date().toISOString();

  return true;
}

/* =====================================================
   RESUMO E HISTÓRICO
===================================================== */

export function getStatusSummary(status) {
  return {
    characterId: status.characterId,
    characterName: status.characterName,
    alive: isAlive(status),
    flags: [...(status.flags || [])],

    resources: (status.resources || []).map(resource => ({
      id: resource.id,
      name: resource.name,
      current: resource.current,
      maximum: resource.maximum,
      percentage: getResourcePercentage(resource),
      state: getResourceState(resource)
    })),

    historyCount: status.history?.length || 0
  };
}

export function getStatusHistory(status, limit = 50) {
  return (status?.history || [])
    .slice(-Math.max(1, number(limit, 50)))
    .reverse();
}

export function clearStatusHistory(status) {
  status.history = [];
  status.updatedAt = new Date().toISOString();
}

/* =====================================================
   INTERFACE
===================================================== */

export function mountStatus({ container }) {
  if (!container) {
    throw new Error("Container não informado.");
  }

  let status = createStatus();

  container.innerHTML = `
    <section class="nexus-status">
      <style>
        .nexus-status {
          color:#e8e8f0;
          font-family:inherit;
        }

        .status-header {
          display:flex;
          justify-content:space-between;
          align-items:center;
          flex-wrap:wrap;
          gap:12px;
          margin-bottom:20px;
        }

        .status-header h2 {
          margin:0;
          font-size:23px;
        }

        .status-button {
          border:0;
          border-radius:8px;
          padding:10px 15px;
          background:#7655dc;
          color:white;
          cursor:pointer;
        }

        .status-grid {
          display:grid;
          grid-template-columns:repeat(auto-fill,minmax(230px,1fr));
          gap:13px;
        }

        .status-card {
          background:#171722;
          border:1px solid #303044;
          border-radius:12px;
          padding:16px;
        }

        .status-card h3 {
          margin:0 0 10px;
        }

        .status-track {
          height:10px;
          background:#303044;
          border-radius:20px;
          overflow:hidden;
          margin:12px 0 8px;
        }

        .status-fill {
          height:100%;
          border-radius:20px;
        }

        .status-muted {
          color:#9292a8;
          font-size:13px;
        }

        .status-actions {
          display:flex;
          flex-wrap:wrap;
          gap:7px;
          margin-top:12px;
        }

        .status-actions button {
          padding:8px 10px;
          border-radius:7px;
          background:#252536;
          color:#eee;
          border:1px solid #44445a;
          cursor:pointer;
        }

        .status-form {
          display:grid;
          gap:10px;
          padding:16px;
          margin-bottom:18px;
          background:#171722;
          border:1px solid #303044;
          border-radius:12px;
        }

        .status-form input {
          box-sizing:border-box;
          width:100%;
          padding:10px;
          background:#101019;
          color:#eee;
          border:1px solid #39394d;
          border-radius:8px;
        }

        .status-empty {
          padding:25px;
          text-align:center;
          background:#171722;
          border:1px dashed #39394d;
          border-radius:12px;
          color:#9292a8;
        }
      </style>

      <div class="status-header">
        <div>
          <h2>Status dos personagens</h2>
          <p class="status-muted">
            Recursos, barras e estados personalizados.
          </p>
        </div>

        <button class="status-button" id="addResource">
          + Novo recurso
        </button>
      </div>

      <div id="statusForm"></div>
      <div id="statusGrid" class="status-grid"></div>
    </section>
  `;

  const formArea = container.querySelector("#statusForm");
  const grid = container.querySelector("#statusGrid");

  function render() {
    const resources = status.resources || [];

    if (!resources.length) {
      grid.innerHTML = `
        <div class="status-empty">
          Nenhum recurso cadastrado.
        </div>
      `;
      return;
    }

    grid.innerHTML = resources.map(resource => {
      const percentage = getResourcePercentage(resource);

      return `
        <article class="status-card">
          <h3>${escapeHTML(resource.name)}</h3>

          <div class="status-muted">
            ${escapeHTML(resource.abbreviation)}
          </div>

          <div class="status-track">
            <div class="status-fill"
              style="
                width:${percentage}%;
                background:${escapeHTML(resource.color)};
              ">
            </div>
          </div>

          <strong>
            ${resource.current} / ${resource.maximum}
          </strong>

          <div class="status-muted">
            ${percentage}% · ${getResourceState(resource)}
          </div>

          <div class="status-actions">
            <button data-action="increase" data-id="${escapeHTML(resource.id)}">
              + Recuperar
            </button>

            <button data-action="decrease" data-id="${escapeHTML(resource.id)}">
              - Consumir
            </button>

            <button data-action="remove" data-id="${escapeHTML(resource.id)}">
              Excluir
            </button>
          </div>
        </article>
      `;
    }).join("");
  }

  function showForm() {
    formArea.innerHTML = `
      <form class="status-form" id="resourceForm">
        <strong>Novo recurso</strong>

        <input name="name"
          placeholder="Nome do recurso"
          maxlength="70"
          required>

        <input name="abbreviation"
          placeholder="Abreviação (ex: HP)"
          maxlength="8">

        <input name="maximum"
          type="number"
          min="0"
          value="100"
          placeholder="Valor máximo">

        <input name="current"
          type="number"
          min="0"
          value="100"
          placeholder="Valor atual">

        <input name="recovery"
          type="number"
          value="0"
          placeholder="Recuperação automática por turno">

        <div class="status-actions">
          <button class="status-button" type="submit">
            Criar recurso
          </button>

          <button type="button" id="cancelResource">
            Cancelar
          </button>
        </div>
      </form>
    `;

    formArea.querySelector("#cancelResource")
      .addEventListener("click", () => {
        formArea.innerHTML = "";
      });

    formArea.querySelector("#resourceForm")
      .addEventListener("submit", event => {
        event.preventDefault();

        const form = new FormData(event.currentTarget);

        try {
          addResource(status, {
            name: String(form.get("name")).trim(),
            abbreviation: String(form.get("abbreviation")).trim(),
            maximum: Number(form.get("maximum")),
            current: Number(form.get("current")),
            recovery: Number(form.get("recovery"))
          });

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

    const resource = getResource(status, button.dataset.id);
    if (!resource) return;

    const action = button.dataset.action;

    try {
      if (action === "increase" || action === "decrease") {
        const amount = Number(prompt("Quantidade:"));

        if (!Number.isFinite(amount) || amount <= 0) return;

        changeResource(
          status,
          resource.id,
          action === "increase" ? amount : -amount,
          "Alteração manual"
        );
      }

      if (action === "remove") {
        if (!confirm(`Excluir ${resource.name}?`)) return;
        removeResource(status, resource.id);
      }

      checkStatus(status);
      render();
    } catch (error) {
      alert(error.message);
    }
  });

  container.querySelector("#addResource")
    .addEventListener("click", showForm);

  render();

  return {
    getStatus: () => clone(status),

    setStatus(data) {
      status = createStatus(data);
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

export const StatusEngine = {
  flags: STATUS_FLAGS,

  create: createStatus,
  createResource,

  getResource,
  getPercentage: getResourcePercentage,
  getResourceState,

  changeResource,
  setResource,
  setResourceMaximum,
  addResource,
  removeResource,

  recover: recoverResources,
  recoverAll: recoverAllResources,

  setFlag,
  hasFlag,
  isAlive,
  check: checkStatus,

  setCustom: setCustomStatus,
  getCustom: getCustomStatus,
  removeCustom: removeCustomStatus,

  summary: getStatusSummary,
  history: getStatusHistory,
  clearHistory: clearStatusHistory
};
