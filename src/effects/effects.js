
/**
 * DieGhost Nexus
 * Effects System
 * Version: 1.0.0
 *
 * Gerenciamento universal de efeitos.
 */

const EFFECT_TYPES = [
  "buff",
  "debuff",
  "damage",
  "healing",
  "shield",
  "modifier",
  "custom"
];

const EFFECT_TARGETS = [
  "self",
  "ally",
  "enemy",
  "all",
  "custom"
];

const MAX_EFFECTS = 500;

function createId() {
  return globalThis.crypto?.randomUUID?.() ||
    `effect_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function number(value, fallback = 0) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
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

function clone(value) {
  return structuredClone(value);
}

/* =====================================================
   CRIAÇÃO DE EFEITOS
===================================================== */

export function createEffect(data = {}) {
  const type = EFFECT_TYPES.includes(data.type)
    ? data.type
    : "custom";

  return {
    id: data.id || createId(),
    name: String(data.name || "Efeito personalizado").slice(0, 100),
    description: String(data.description || "").slice(0, 1000),

    type,
    target: EFFECT_TARGETS.includes(data.target)
      ? data.target
      : "self",

    source: data.source || null,

    duration: data.duration === "permanent"
      ? "permanent"
      : Math.max(0, Math.floor(number(data.duration, 1))),

    remainingDuration: data.remainingDuration === "permanent"
      ? "permanent"
      : Math.max(
          0,
          Math.floor(number(data.remainingDuration, data.duration ?? 1))
        ),

    tickPhase: ["turn_start", "turn_end", "round_start", "round_end", "combat_start", "combat_end", "manual"].includes(data.tickPhase)
      ? data.tickPhase
      : "turn_end",

    stacks: Math.max(1, Math.floor(number(data.stacks, 1))),
    maxStacks: Math.max(1, Math.floor(number(data.maxStacks, 1))),

    modifiers: Array.isArray(data.modifiers)
      ? clone(data.modifiers)
      : [],

    damagePerTurn: Math.max(0, number(data.damagePerTurn)),
    healingPerTurn: Math.max(0, number(data.healingPerTurn)),
    shield: Math.max(0, number(data.shield)),

    stackable: Boolean(data.stackable),
    dispellable: data.dispellable !== false,
    removable: data.removable !== false,

    tags: Array.isArray(data.tags) ? [...data.tags] : [],

    active: data.active !== false,

    createdAt: data.createdAt || new Date().toISOString()
  };
}

/* =====================================================
   MODIFICADORES
===================================================== */

export function calculateModifiers(effects = []) {
  const result = {};

  for (const effect of effects) {
    if (!effect.active) continue;

    for (const modifier of effect.modifiers || []) {
      const attribute = String(modifier.attribute || "").trim();

      if (!attribute || attribute.length > 100 ||
          ["__proto__", "prototype", "constructor"].includes(attribute)) continue;

      result[attribute] ||= {
        flat: 0,
        percentage: 0,
        multipliers: []
      };

      const amount = number(modifier.value);

      switch (modifier.operation) {
        case "add":
          result[attribute].flat += amount;
          break;

        case "subtract":
          result[attribute].flat -= amount;
          break;

        case "percentage":
          result[attribute].percentage += amount;
          break;

        case "multiply":
          result[attribute].multipliers.push(amount);
          break;
      }
    }
  }

  return result;
}

export function applyModifiers(baseValue, modifierData = {}) {
  let result = number(baseValue);

  result += number(modifierData.flat);

  result *= 1 + number(modifierData.percentage) / 100;

  for (const multiplier of modifierData.multipliers || []) {
    result *= number(multiplier, 1);
  }

  return Math.round(result * 100) / 100;
}

export function getModifiedAttribute(baseValue, attribute, effects = []) {
  const modifiers = calculateModifiers(effects);

  return applyModifiers(baseValue, modifiers[attribute] || {});
}

/* =====================================================
   APLICAR E REMOVER EFEITOS
===================================================== */

export function applyEffect(target, effectData) {
  if (!target || typeof target !== "object") {
    throw new Error("Alvo inválido.");
  }

  target.effects ||= [];

  if (target.effects.length >= MAX_EFFECTS) {
    throw new Error("Limite de efeitos atingido.");
  }

  const effect = createEffect(effectData);

  const existing = target.effects.find(item =>
    item.name === effect.name && item.active
  );

  if (existing && effect.stackable) {
    existing.stacks = Math.min(
      existing.maxStacks,
      existing.stacks + effect.stacks
    );

    existing.remainingDuration =
      effect.remainingDuration === "permanent"
        ? "permanent"
        : Math.max(
            number(existing.remainingDuration),
            number(effect.remainingDuration)
          );

    return {
      applied: true,
      stacked: true,
      effect: existing
    };
  }

  if (existing && !effect.stackable) {
    existing.remainingDuration = effect.remainingDuration;
    existing.active = true;

    return {
      applied: true,
      refreshed: true,
      effect: existing
    };
  }

  target.effects.push(effect);

  return {
    applied: true,
    stacked: false,
    effect
  };
}

export function removeEffect(target, effectId) {
  if (!target?.effects) return false;

  const index = target.effects.findIndex(
    effect => effect.id === effectId
  );

  if (index === -1) return false;

  if (target.effects[index].removable === false) {
    return false;
  }

  target.effects.splice(index, 1);

  return true;
}

export function removeEffectsByType(target, type) {
  if (!target?.effects) return 0;

  const before = target.effects.length;

  target.effects = target.effects.filter(effect =>
    effect.type !== type || effect.removable === false
  );

  return before - target.effects.length;
}

export function removeAllEffects(target, includePermanent = false) {
  if (!target?.effects) return 0;

  const before = target.effects.length;

  target.effects = target.effects.filter(effect => {
    if (effect.removable === false) return true;

    if (
      effect.remainingDuration === "permanent" &&
      !includePermanent
    ) {
      return true;
    }

    return false;
  });

  return before - target.effects.length;
}

/* =====================================================
   DURAÇÃO E PROCESSAMENTO
===================================================== */

export function processEffects(target, phase = "turn_end") {
  if (!target?.effects) {
    return {
      damage: 0,
      healing: 0,
      expired: []
    };
  }

  let damage = 0;
  let healing = 0;
  const expired = [];

  for (const effect of [...target.effects]) {
    if (!effect.active || (effect.tickPhase || "turn_end") !== phase) continue;

    damage += number(effect.damagePerTurn) *
      Math.max(1, number(effect.stacks, 1));

    healing += number(effect.healingPerTurn) *
      Math.max(1, number(effect.stacks, 1));

    if (effect.remainingDuration === "permanent") {
      continue;
    }

    if (effect.remainingDuration > 0) {
      effect.remainingDuration--;
    }

    if (effect.remainingDuration <= 0) {
      expired.push(effect.id);
    }
  }

  target.health = Math.max(
    0,
    number(target.health) - damage + healing
  );

  target.effects = target.effects.filter(
    effect => !expired.includes(effect.id)
  );

  return {
    damage,
    healing,
    expired
  };
}

/* =====================================================
   CONSULTAS
===================================================== */

export function getActiveEffects(target) {
  return (target?.effects || []).filter(effect => effect.active);
}

export function getEffectsByType(target, type) {
  return getActiveEffects(target).filter(
    effect => effect.type === type
  );
}

export function hasEffect(target, nameOrId) {
  return getActiveEffects(target).some(effect =>
    effect.id === nameOrId || effect.name === nameOrId
  );
}

export function getEffectSummary(target) {
  const effects = getActiveEffects(target);

  return {
    total: effects.length,
    buffs: effects.filter(effect => effect.type === "buff").length,
    debuffs: effects.filter(effect => effect.type === "debuff").length,
    damage: effects.reduce(
      (total, effect) => total + effect.damagePerTurn * effect.stacks,
      0
    ),
    healing: effects.reduce(
      (total, effect) => total + effect.healingPerTurn * effect.stacks,
      0
    ),
    effects
  };
}

/* =====================================================
   INTERFACE
===================================================== */

export function mountEffects({ container }) {
  if (!container) {
    throw new Error("Container não informado.");
  }

  let effects = [];

  container.innerHTML = `
    <section class="nexus-effects">
      <style>
        .nexus-effects {
          color:#e8e8f0;
          font-family:inherit;
        }

        .effects-header {
          display:flex;
          justify-content:space-between;
          align-items:center;
          flex-wrap:wrap;
          gap:12px;
          margin-bottom:20px;
        }

        .effects-header h2 {
          margin:0;
          font-size:23px;
        }

        .effects-button {
          background:#7655dc;
          border:0;
          color:white;
          border-radius:8px;
          padding:10px 15px;
          cursor:pointer;
        }

        .effects-form {
          display:grid;
          gap:10px;
          padding:16px;
          margin-bottom:18px;
          background:#171722;
          border:1px solid #303044;
          border-radius:12px;
        }

        .effects-form input,
        .effects-form select,
        .effects-form textarea {
          box-sizing:border-box;
          width:100%;
          padding:10px;
          color:#eee;
          background:#101019;
          border:1px solid #39394d;
          border-radius:8px;
        }

        .effects-grid {
          display:grid;
          grid-template-columns:repeat(auto-fill,minmax(240px,1fr));
          gap:13px;
        }

        .effect-card {
          background:#171722;
          border:1px solid #303044;
          border-radius:12px;
          padding:15px;
        }

        .effect-card h3 {
          margin:0 0 8px;
        }

        .effect-muted {
          color:#9292a8;
          font-size:13px;
        }

        .effect-actions {
          display:flex;
          flex-wrap:wrap;
          gap:8px;
          margin-top:13px;
        }

        .effect-actions button {
          background:#252536;
          color:#eee;
          border:1px solid #44445a;
          border-radius:7px;
          padding:8px 10px;
          cursor:pointer;
        }

        .effects-empty {
          text-align:center;
          padding:30px;
          color:#9292a8;
          background:#171722;
          border:1px dashed #39394d;
          border-radius:12px;
        }
      </style>

      <div class="effects-header">
        <div>
          <h2>Efeitos</h2>
          <p class="effect-muted">
            Crie e gerencie efeitos e modificadores.
          </p>
        </div>

        <button class="effects-button" id="newEffect">
          + Criar efeito
        </button>
      </div>

      <div id="effectsForm"></div>
      <div id="effectsGrid" class="effects-grid"></div>
    </section>
  `;

  const formArea = container.querySelector("#effectsForm");
  const grid = container.querySelector("#effectsGrid");

  function render() {
    if (!effects.length) {
      grid.innerHTML = `
        <div class="effects-empty">
          Nenhum efeito criado ainda.
        </div>
      `;
      return;
    }

    grid.innerHTML = effects.map(effect => `
      <article class="effect-card">
        <h3>${escapeHTML(effect.name)}</h3>

        <p class="effect-muted">
          ${escapeHTML(effect.description || "Sem descrição")}
        </p>

        <p>
          Tipo: ${escapeHTML(effect.type)}
        </p>

        <p>
          Duração:
          ${effect.remainingDuration === "permanent"
            ? "Permanente"
            : `${effect.remainingDuration} turno(s)`}
        </p>

        <p>
          Acúmulos: ${effect.stacks}
        </p>

        <div class="effect-actions">
          <button data-action="duplicate" data-id="${escapeHTML(effect.id)}">
            Duplicar
          </button>

          <button data-action="remove" data-id="${escapeHTML(effect.id)}">
            Excluir
          </button>
        </div>
      </article>
    `).join("");
  }

  function showForm() {
    formArea.innerHTML = `
      <form class="effects-form" id="effectForm">
        <strong>Novo efeito</strong>

        <input name="name"
          placeholder="Nome do efeito"
          maxlength="100"
          required>

        <textarea name="description"
          placeholder="Descrição do efeito"
          maxlength="1000"></textarea>

        <select name="type">
          ${EFFECT_TYPES.map(type => `
            <option value="${type}">${type}</option>
          `).join("")}
        </select>

        <select name="target">
          ${EFFECT_TARGETS.map(target => `
            <option value="${target}">${target}</option>
          `).join("")}
        </select>

        <input name="duration"
          type="number"
          min="1"
          value="1"
          placeholder="Duração em turnos">

        <input name="damagePerTurn"
          type="number"
          min="0"
          value="0"
          placeholder="Dano por turno">

        <input name="healingPerTurn"
          type="number"
          min="0"
          value="0"
          placeholder="Cura por turno">

        <div class="effect-actions">
          <button class="effects-button" type="submit">
            Salvar efeito
          </button>

          <button type="button" id="cancelEffect">
            Cancelar
          </button>
        </div>
      </form>
    `;

    formArea.querySelector("#cancelEffect")
      .addEventListener("click", () => {
        formArea.innerHTML = "";
      });

    formArea.querySelector("#effectForm")
      .addEventListener("submit", event => {
        event.preventDefault();

        const form = new FormData(event.currentTarget);

        try {
          const effect = createEffect({
            name: String(form.get("name")).trim(),
            description: String(form.get("description")).trim(),
            type: form.get("type"),
            target: form.get("target"),
            duration: Number(form.get("duration")),
            damagePerTurn: Number(form.get("damagePerTurn")),
            healingPerTurn: Number(form.get("healingPerTurn"))
          });

          effects.push(effect);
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

    const effect = effects.find(
      item => item.id === button.dataset.id
    );

    if (!effect) return;

    if (button.dataset.action === "remove") {
      effects = effects.filter(item => item.id !== effect.id);
    }

    if (button.dataset.action === "duplicate") {
      effects.push(createEffect({
        ...clone(effect),
        id: undefined,
        name: `${effect.name} (cópia)`
      }));
    }

    render();
  });

  container.querySelector("#newEffect")
    .addEventListener("click", showForm);

  render();

  return {
    getEffects: () => clone(effects),

    add(effect) {
      effects.push(createEffect(effect));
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

export const EffectsEngine = {
  types: EFFECT_TYPES,
  targets: EFFECT_TARGETS,
  create: createEffect,
  apply: applyEffect,
  remove: removeEffect,
  removeByType: removeEffectsByType,
  removeAll: removeAllEffects,
  process: processEffects,
  calculateModifiers,
  applyModifiers,
  getModifiedAttribute,
  getActive: getActiveEffects,
  getByType: getEffectsByType,
  has: hasEffect,
  summary: getEffectSummary
};
