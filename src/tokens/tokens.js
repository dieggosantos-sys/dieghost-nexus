import { loadLocalCollection, saveLocalCollection } from "../core/local-store.js";


/**
 * DieGhost Nexus
 * Tokens Engine
 * Version: 1.0.0
 *
 * Sistema universal de tokens para mapas e mesas virtuais.
 *
 * Recursos:
 * - Tokens de jogadores, NPCs, criaturas e objetos.
 * - Movimentação e posicionamento.
 * - Integração com grid.
 * - Vida, energia e recursos personalizados.
 * - Equipes e propriedades.
 * - Visibilidade e controle de acesso.
 * - Rotação, escala e aparência.
 * - Agrupamento e duplicação.
 * - Importação e exportação JSON.
 *
 * Persistência será integrada ao Firestore
 * durante a consolidação dos módulos.
 */

import {
  snapPosition,
  clampPosition,
  isInsideMap
} from "../maps/maps.js";

const ENGINE_VERSION = "1.0.0";
const MAX_TOKENS = 2000;
const MAX_TOKEN_SIZE = 1000;

const now = () => Date.now();

const makeId = (prefix = "token") =>
  `${prefix}_${globalThis.crypto?.randomUUID?.() ||
    `${now()}_${Math.random().toString(36).slice(2, 10)}`}`;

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

const number = (value, fallback = 0) => {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
};

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, value));

const validText = (value, max = 200) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= max;

/* ======================================================
   TOKEN TYPES
====================================================== */

export const TOKEN_TYPES = [
  "player",
  "npc",
  "creature",
  "monster",
  "object",
  "vehicle",
  "summon",
  "marker",
  "custom"
];

export const TOKEN_SHAPES = [
  "circle",
  "square",
  "hexagon",
  "portrait",
  "custom"
];

export const TOKEN_TEAMS = [
  "ally",
  "enemy",
  "neutral",
  "unknown",
  "custom"
];

export const TOKEN_VISIBILITY = [
  "visible",
  "hidden",
  "gm_only"
];

/* ======================================================
   TOKEN RESOURCES
====================================================== */

export function createTokenResource(data = {}) {
  const maximum = Math.max(
    0,
    number(data.max, 100)
  );

  return {
    id: data.id || makeId("resource"),
    name: String(data.name || "Recurso"),
    current: clamp(
      number(data.current, maximum),
      0,
      maximum
    ),
    max: maximum,
    color: String(data.color || "#6c63ff"),
    visible: data.visible !== false
  };
}

export function updateTokenResource(token, resourceId, changes = {}) {
  const result = clone(token);

  const index = result.resources.findIndex(
    resource => resource.id === resourceId
  );

  if (index === -1) {
    throw new Error("Recurso não encontrado.");
  }

  const previous = result.resources[index];

  const maximum = Math.max(
    0,
    number(changes.max, previous.max)
  );

  result.resources[index] = createTokenResource({
    ...previous,
    ...changes,
    max: maximum,
    current: clamp(
      number(changes.current, previous.current),
      0,
      maximum
    ),
    id: previous.id
  });

  result.updatedAt = now();

  return result;
}

export function changeTokenResource(
  token,
  resourceId,
  amount
) {
  const resource = token.resources.find(
    item => item.id === resourceId
  );

  if (!resource) {
    throw new Error("Recurso não encontrado.");
  }

  return updateTokenResource(token, resourceId, {
    current: resource.current + number(amount)
  });
}

/* ======================================================
   TOKEN CREATION
====================================================== */

export function createToken(data = {}) {
  const type = TOKEN_TYPES.includes(data.type)
    ? data.type
    : "custom";

  const team = TOKEN_TEAMS.includes(data.team)
    ? data.team
    : "neutral";

  const shape = TOKEN_SHAPES.includes(data.shape)
    ? data.shape
    : "circle";

  const size = clamp(
    number(data.size, 50),
    1,
    MAX_TOKEN_SIZE
  );

  return {
    id: data.id || makeId("token"),

    name: String(data.name || "Novo token"),
    description: String(data.description || ""),

    type,
    team,
    shape,

    mapId: data.mapId || null,
    campaignId: data.campaignId || null,
    ownerId: data.ownerId || null,
    createdBy: data.createdBy || data.ownerId || null,

    position: {
      x: number(data.position?.x),
      y: number(data.position?.y)
    },

    size,
    rotation: number(data.rotation, 0),

    appearance: {
      imageUrl: String(data.appearance?.imageUrl || ""),
      backgroundColor: String(
        data.appearance?.backgroundColor || "#353b50"
      ),
      borderColor: String(
        data.appearance?.borderColor || "#ffffff"
      ),
      borderWidth: clamp(
        number(data.appearance?.borderWidth, 2),
        0,
        20
      ),
      opacity: clamp(
        number(data.appearance?.opacity, 1),
        0,
        1
      ),
      icon: String(data.appearance?.icon || "♟"),
      ...clone(data.appearance || {})
    },

    resources: Array.isArray(data.resources)
      ? data.resources.map(createTokenResource)
      : [
          createTokenResource({
            id: "health",
            name: "Vida",
            current: 100,
            max: 100,
            color: "#e74c3c"
          }),
          createTokenResource({
            id: "energy",
            name: "Energia",
            current: 100,
            max: 100,
            color: "#3498db"
          })
        ],

    visibility: TOKEN_VISIBILITY.includes(data.visibility)
      ? data.visibility
      : "visible",

    controlledBy: Array.isArray(data.controlledBy)
      ? [...new Set(data.controlledBy.map(String))]
      : [],

    layerId: data.layerId || "layer_tokens",

    locked: data.locked === true,
    selected: false,

    conditions: Array.isArray(data.conditions)
      ? clone(data.conditions)
      : [],

    statuses: Array.isArray(data.statuses)
      ? clone(data.statuses)
      : [],

    metadata: isObject(data.metadata)
      ? clone(data.metadata)
      : {},

    createdAt: data.createdAt || now(),
    updatedAt: now(),

    engineVersion: ENGINE_VERSION
  };
}

/* ======================================================
   TOKEN MANAGEMENT
====================================================== */

export function updateToken(token, changes = {}) {
  return createToken({
    ...token,
    ...changes,

    position: {
      ...token.position,
      ...(changes.position || {})
    },

    appearance: {
      ...token.appearance,
      ...(changes.appearance || {})
    },

    metadata: {
      ...token.metadata,
      ...(changes.metadata || {})
    },

    resources: changes.resources ?? token.resources,
    conditions: changes.conditions ?? token.conditions,
    statuses: changes.statuses ?? token.statuses,

    id: token.id,
    createdAt: token.createdAt,
    updatedAt: now()
  });
}

export function duplicateToken(token, options = {}) {
  const copy = clone(token);

  copy.id = makeId("token");

  copy.name = options.name ||
    `${token.name} (Cópia)`;

  copy.position = {
    x: token.position.x + number(options.offsetX, 50),
    y: token.position.y + number(options.offsetY, 50)
  };

  copy.resources = copy.resources.map(resource => ({
    ...resource,
    id: makeId("resource")
  }));

  copy.conditions = clone(token.conditions);
  copy.statuses = clone(token.statuses);

  copy.selected = false;
  copy.createdAt = now();
  copy.updatedAt = now();

  return copy;
}

export function setTokenVisibility(token, visibility) {
  if (!TOKEN_VISIBILITY.includes(visibility)) {
    throw new Error("Visibilidade inválida.");
  }

  return updateToken(token, { visibility });
}

export function setTokenTeam(token, team) {
  if (!TOKEN_TEAMS.includes(team)) {
    throw new Error("Equipe inválida.");
  }

  return updateToken(token, { team });
}

export function setTokenLocked(token, locked) {
  return updateToken(token, {
    locked: Boolean(locked)
  });
}

export function setTokenController(token, userId, allowed = true) {
  const controllers = new Set(token.controlledBy || []);

  if (allowed) {
    controllers.add(String(userId));
  } else {
    controllers.delete(String(userId));
  }

  return updateToken(token, {
    controlledBy: [...controllers]
  });
}

/* ======================================================
   MOVEMENT
====================================================== */

export function moveToken(token, position, options = {}) {
  if (token.locked) {
    throw new Error("Este token está bloqueado.");
  }

  const map = options.map || null;
  const grid = options.grid || map?.grid || null;

  let nextPosition = {
    x: number(position.x),
    y: number(position.y)
  };

  if (grid?.enabled && grid.snapToGrid) {
    nextPosition = snapPosition(nextPosition, grid);
  }

  if (map) {
    nextPosition = clampPosition(map, nextPosition);
  }

  return updateToken(token, {
    position: nextPosition
  });
}

export function moveTokenBy(token, dx, dy, options = {}) {
  return moveToken(
    token,
    {
      x: token.position.x + number(dx),
      y: token.position.y + number(dy)
    },
    options
  );
}

export function teleportToken(token, position, options = {}) {
  return updateToken(token, {
    position: options.map
      ? clampPosition(options.map, position)
      : {
          x: number(position.x),
          y: number(position.y)
        }
  });
}

export function rotateToken(token, degrees) {
  return updateToken(token, {
    rotation: number(degrees)
  });
}

export function resizeToken(token, size) {
  return updateToken(token, {
    size: clamp(number(size, token.size), 1, MAX_TOKEN_SIZE)
  });
}

export function isTokenInsideMap(token, map) {
  return isInsideMap(map, token.position);
}

export function getTokensAtPosition(tokens, position, tolerance = 25) {
  return tokens.filter(token => {
    const dx = token.position.x - position.x;
    const dy = token.position.y - position.y;

    const distance = Math.sqrt(dx * dx + dy * dy);

    return distance <= token.size / 2 + tolerance;
  });
}

/* ======================================================
   TOKEN COLLECTION
====================================================== */

export function createTokenCollection(initialTokens = [], onChange = () => {}) {
  let tokens = Array.isArray(initialTokens)
    ? initialTokens.filter(token => validateToken(token).valid).map(clone)
    : [];

  const persist = () => {
    try {
      onChange(tokens.map(clone));
    } catch (error) {
      console.error("Tokens: não foi possível persistir a coleção.", error);
    }
  };

  return {
    create(data = {}) {
      if (tokens.length >= MAX_TOKENS) throw new Error("Limite de tokens atingido.");
      const token = createToken(data);
      if (tokens.some(item => item.id === token.id)) throw new Error("Token com ID duplicado.");
      const validation = validateToken(token);
      if (!validation.valid) throw new Error(validation.errors.join("; "));
      tokens.push(token);
      persist();
      return clone(token);
    },

    get(id) {
      const token = tokens.find(item => item.id === id);
      return token ? clone(token) : null;
    },

    getAll(filters = {}) {
      return tokens
        .filter(token => !filters.mapId || token.mapId === filters.mapId)
        .filter(token => !filters.campaignId || token.campaignId === filters.campaignId)
        .filter(token => !filters.ownerId || token.ownerId === filters.ownerId)
        .filter(token => !filters.type || token.type === filters.type)
        .filter(token => !filters.team || token.team === filters.team)
        .filter(token => !filters.visibleOnly || token.visibility === "visible")
        .map(clone);
    },

    update(id, changes) {
      const index = tokens.findIndex(item => item.id === id);
      if (index === -1) throw new Error("Token não encontrado.");
      const updated = updateToken(tokens[index], changes);
      const validation = validateToken(updated);
      if (!validation.valid) throw new Error(validation.errors.join("; "));
      tokens[index] = updated;
      persist();
      return clone(updated);
    },

    delete(id) {
      const previousLength = tokens.length;
      tokens = tokens.filter(item => item.id !== id);
      const deleted = tokens.length < previousLength;
      if (deleted) persist();
      return deleted;
    },

    deleteByMap(mapId) {
      const previousLength = tokens.length;
      tokens = tokens.filter(item => item.mapId !== mapId);
      const deleted = previousLength - tokens.length;
      if (deleted) persist();
      return deleted;
    },

    duplicate(id, options = {}) {
      const original = tokens.find(item => item.id === id);
      if (!original) throw new Error("Token não encontrado.");
      if (tokens.length >= MAX_TOKENS) throw new Error("Limite de tokens atingido.");
      const copy = duplicateToken(original, options);
      tokens.push(copy);
      persist();
      return clone(copy);
    },

    replaceAll(records, options = {}) {
      if (!Array.isArray(records)) {
        throw new TypeError("A coleção de tokens precisa ser uma lista.");
      }
      if (records.length > MAX_TOKENS) {
        throw new RangeError("A coleção excede o limite de tokens.");
      }
      const next = records.filter(token => validateToken(token).valid).map(clone);
      const ids = new Set();
      for (const token of next) {
        if (ids.has(token.id)) throw new Error("Existem tokens com identificadores duplicados.");
        ids.add(token.id);
      }
      tokens = next;
      if (options.persist === true) persist();
      return tokens.map(clone);
    },

    clear() {
      tokens = [];
      persist();
    },

    count() {
      return tokens.length;
    }
  };
}

/* ======================================================
   GROUPS
====================================================== */

export function groupTokensByTeam(tokens = []) {
  return tokens.reduce((groups, token) => {
    const team = token.team || "neutral";

    if (!groups[team]) {
      groups[team] = [];
    }

    groups[team].push(token);

    return groups;
  }, {});
}

export function groupTokensByType(tokens = []) {
  return tokens.reduce((groups, token) => {
    const type = token.type || "custom";

    if (!groups[type]) {
      groups[type] = [];
    }

    groups[type].push(token);

    return groups;
  }, {});
}

export function getVisibleTokens(tokens, viewer = {}) {
  return tokens.filter(token => {
    if (viewer.isGM) return true;

    if (token.visibility === "visible") {
      return true;
    }

    if (token.visibility === "hidden") {
      return false;
    }

    if (token.visibility === "gm_only") {
      return false;
    }

    return false;
  });
}

export function canControlToken(token, user = {}) {
  if (!user.uid) return false;

  if (user.isGM) return true;

  if (token.locked) return false;

  if (token.ownerId === user.uid) return true;

  return token.controlledBy.includes(user.uid);
}

/* ======================================================
   TOKEN STATUS
====================================================== */

export function addTokenCondition(token, condition) {
  const result = clone(token);

  const item = {
    id: condition.id || makeId("condition"),
    name: String(condition.name || "Condição"),
    description: String(condition.description || ""),
    duration: condition.duration ?? null,
    appliedAt: now()
  };

  result.conditions.push(item);
  result.updatedAt = now();

  return result;
}

export function removeTokenCondition(token, conditionId) {
  const result = clone(token);

  result.conditions = result.conditions.filter(
    item => item.id !== conditionId
  );

  result.updatedAt = now();

  return result;
}

export function addTokenStatus(token, status) {
  const result = clone(token);

  result.statuses.push({
    id: status.id || makeId("status"),
    name: String(status.name || "Status"),
    description: String(status.description || ""),
    appliedAt: now()
  });

  result.updatedAt = now();

  return result;
}

export function removeTokenStatus(token, statusId) {
  const result = clone(token);

  result.statuses = result.statuses.filter(
    item => item.id !== statusId
  );

  result.updatedAt = now();

  return result;
}

export function getTokenSummary(token) {
  return {
    id: token.id,
    name: token.name,
    type: token.type,
    team: token.team,
    position: clone(token.position),
    resources: clone(token.resources),
    conditions: clone(token.conditions),
    statuses: clone(token.statuses),
    locked: token.locked,
    visibility: token.visibility
  };
}

/* ======================================================
   VALIDATION
====================================================== */

export function validateToken(token) {
  const errors = [];
  const warnings = [];

  if (!isObject(token)) {
    return {
      valid: false,
      errors: ["Token inválido."],
      warnings
    };
  }

  if (!validText(token.name, 100)) {
    errors.push("O nome do token é obrigatório.");
  }

  if (!TOKEN_TYPES.includes(token.type)) {
    errors.push("Tipo de token inválido.");
  }

  if (!TOKEN_TEAMS.includes(token.team)) {
    errors.push("Equipe inválida.");
  }

  if (!TOKEN_VISIBILITY.includes(token.visibility)) {
    errors.push("Visibilidade inválida.");
  }

  if (!isObject(token.position)) {
    errors.push("Posição inválida.");
  } else {
    if (
      !Number.isFinite(token.position.x) ||
      !Number.isFinite(token.position.y)
    ) {
      errors.push("As coordenadas precisam ser numéricas.");
    }
  }

  if (!Number.isFinite(token.size) || token.size <= 0) {
    errors.push("Tamanho do token inválido.");
  }

  if (!Array.isArray(token.resources)) {
    errors.push("Recursos inválidos.");
  }

  if (!Array.isArray(token.conditions)) {
    errors.push("Condições inválidas.");
  }

  if (!Array.isArray(token.statuses)) {
    errors.push("Status inválidos.");
  }

  if (token.resources?.some(resource =>
    !isObject(resource) ||
    !Number.isFinite(resource.current) ||
    !Number.isFinite(resource.max) ||
    resource.current < 0 ||
    resource.max < 0 ||
    resource.current > resource.max
  )) {
    errors.push("Existe um recurso com valores inválidos.");
  }

  if (!token.appearance?.imageUrl) {
    warnings.push("O token não possui imagem.");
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

export function exportTokens(tokens = [], pretty = true) {
  if (!Array.isArray(tokens)) {
    throw new Error("Lista de tokens inválida.");
  }

  const errors = [];

  tokens.forEach((token, index) => {
    const validation = validateToken(token);

    if (!validation.valid) {
      errors.push(
        `Token ${index + 1}: ${validation.errors.join(", ")}`
      );
    }
  });

  if (errors.length) {
    throw new Error(errors.join("; "));
  }

  return JSON.stringify({
    format: "DieGhostNexus.Tokens",
    formatVersion: ENGINE_VERSION,
    exportedAt: now(),
    data: tokens
  }, null, pretty ? 2 : 0);
}

export function importTokens(json) {
  if (typeof json !== "string") {
    throw new Error("O arquivo precisa ser um texto JSON.");
  }

  if (json.length > 10_000_000) {
    throw new Error("Arquivo muito grande.");
  }

  let parsed;

  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("JSON inválido.");
  }

  if (
    parsed.format !== "DieGhostNexus.Tokens" ||
    !Array.isArray(parsed.data)
  ) {
    throw new Error("Formato de tokens incompatível.");
  }

  if (parsed.data.length > MAX_TOKENS) {
    throw new Error("Quantidade de tokens acima do limite.");
  }

  const tokens = parsed.data.map(data =>
    createToken({
      ...data,
      id: makeId("token")
    })
  );

  const errors = [];

  tokens.forEach((token, index) => {
    const validation = validateToken(token);

    if (!validation.valid) {
      errors.push(
        `Token ${index + 1}: ${validation.errors.join(", ")}`
      );
    }
  });

  if (errors.length) {
    throw new Error(errors.join("; "));
  }

  return tokens;
}

/* ======================================================
   USER INTERFACE
====================================================== */

export function mountTokens({ container, user = null, map = null }) {
  if (!container) {
    throw new Error("Container não encontrado.");
  }

  const storageKey = `tokens:${user?.uid || "guest"}`;
  let cloudSync = null;
  const campaignSyncs = new Map();
  let campaigns = [];
  let selectedCampaignId = map?.campaignId || "";
  let destroyed = false;
  const collection = createTokenCollection(
    loadLocalCollection(storageKey),
    records => {
      saveLocalCollection(storageKey, records);
      cloudSync?.sync(records).catch(error => {
        console.warn("DieGhost Nexus: sincronização pessoal de tokens pendente.", error);
      });
      for (const sync of campaignSyncs.values()) {
        sync.sync(records).catch(error => {
          console.warn("DieGhost Nexus: sincronização de tokens da campanha pendente.", error);
        });
      }
    }
  );

  let selectedTokenId = null;

  const escapeHTML = value =>
    String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);

  container.innerHTML = `
    <section class="nexus-tokens">
      <header>
        <h2>Tokens</h2>
        <p>Gerencie personagens, NPCs e criaturas dos seus mapas.</p>
      </header>

      <div class="tokens-toolbar">
        <label class="tokens-campaign-scope">
          Campanha
          <select id="tokens-campaign">
            <option value="">Meus tokens pessoais</option>
          </select>
        </label>
        <button id="tokens-create">+ Criar token</button>
        <button id="tokens-export">Exportar tokens</button>
        <button id="tokens-import">Importar tokens</button>
        <input id="tokens-file" type="file"
          accept=".json,application/json" hidden>
      </div>

      <div class="tokens-layout">
        <aside id="tokens-list"></aside>
        <main id="tokens-editor"></main>
      </div>

      <div id="tokens-message" role="status"></div>
    </section>
  `;

  const $ = selector => container.querySelector(selector);

  function notify(text, error = false) {
    $("#tokens-message").textContent = text;
    $("#tokens-message").style.color = error
      ? "#ff7777"
      : "#8ee6b0";
  }

  function currentCampaign() {
    return campaigns.find(item => item.id === selectedCampaignId) || null;
  }

  function visibleTokens() {
    if (map?.id) {
      return collection.getAll({ mapId: map.id });
    }
    if (selectedCampaignId) {
      return collection.getAll({ campaignId: selectedCampaignId });
    }
    return collection.getAll().filter(token =>
      !token.campaignId && token.ownerId === user?.uid
    );
  }

  function canEditToken(token) {
    if (!token?.campaignId) return token?.ownerId === user?.uid;
    const campaign = campaigns.find(item => item.id === token.campaignId);
    return ["owner", "gm", "co_gm"].includes(campaign?.membershipRole)
      || token.createdBy === user?.uid;
  }

  function renderList() {
    const tokens = visibleTokens();

    $("#tokens-list").innerHTML = `
      <h3>Tokens cadastrados (${tokens.length})</h3>

      ${tokens.length
        ? tokens.map(token => `
          <button class="tokens-list-item"
            data-select="${escapeHTML(token.id)}">
            <strong>${escapeHTML(token.appearance.icon)}
              ${escapeHTML(token.name)}</strong>
            <small>
              ${escapeHTML(token.type)}
              · ${escapeHTML(token.team)}
            </small>
          </button>
        `).join("")
        : "<p>Nenhum token cadastrado.</p>"
      }
    `;
  }

  function renderEditor() {
    const token = collection.get(selectedTokenId);

    if (!token || !visibleTokens().some(item => item.id === token.id)) {
      $("#tokens-editor").innerHTML = `
        <div class="tokens-empty">
          <h3>Nenhum token selecionado</h3>
          <p>Crie ou selecione um token.</p>
        </div>
      `;
      return;
    }

    $("#tokens-editor").innerHTML = `
      <h3>${escapeHTML(token.name)}</h3>

      <div class="token-preview"
        style="
          width: ${clamp(token.size, 30, 120)}px;
          height: ${clamp(token.size, 30, 120)}px;
          border-radius: ${token.shape === "square" ? "8px" : "50%"};
          background: ${escapeHTML(token.appearance.backgroundColor)};
          border: ${token.appearance.borderWidth}px solid
            ${escapeHTML(token.appearance.borderColor)};
          opacity: ${token.appearance.opacity};
          display: grid;
          place-items: center;
          font-size: 32px;
          overflow: hidden;
        ">
        ${token.appearance.imageUrl
          ? `<img src="${escapeHTML(token.appearance.imageUrl)}"
              alt=""
              style="width:100%;height:100%;object-fit:cover;">`
          : escapeHTML(token.appearance.icon)
        }
      </div>

      <div class="tokens-properties">
        <label>
          Nome
          <input id="token-name"
            maxlength="100"
            value="${escapeHTML(token.name)}">
        </label>

        <label>
          Tipo
          <select id="token-type">
            ${TOKEN_TYPES.map(type => `
              <option value="${type}"
                ${token.type === type ? "selected" : ""}>
                ${type}
              </option>
            `).join("")}
          </select>
        </label>

        <label>
          Equipe
          <select id="token-team">
            ${TOKEN_TEAMS.map(team => `
              <option value="${team}"
                ${token.team === team ? "selected" : ""}>
                ${team}
              </option>
            `).join("")}
          </select>
        </label>

        <label>
          Formato
          <select id="token-shape">
            ${TOKEN_SHAPES.map(shape => `
              <option value="${shape}"
                ${token.shape === shape ? "selected" : ""}>
                ${shape}
              </option>
            `).join("")}
          </select>
        </label>

        <label>
          Tamanho
          <input id="token-size" type="number"
            min="1" max="${MAX_TOKEN_SIZE}"
            value="${token.size}">
        </label>

        <label>
          Rotação
          <input id="token-rotation" type="number"
            value="${token.rotation}">
        </label>

        <label>
          Posição X
          <input id="token-x" type="number"
            value="${token.position.x}">
        </label>

        <label>
          Posição Y
          <input id="token-y" type="number"
            value="${token.position.y}">
        </label>

        <label>
          Imagem (URL)
          <input id="token-image" type="url"
            value="${escapeHTML(token.appearance.imageUrl)}">
        </label>

        <label>
          Ícone
          <input id="token-icon" maxlength="10"
            value="${escapeHTML(token.appearance.icon)}">
        </label>

        <label>
          Cor de fundo
          <input id="token-background" type="color"
            value="${escapeHTML(token.appearance.backgroundColor)}">
        </label>

        <label>
          Cor da borda
          <input id="token-border" type="color"
            value="${escapeHTML(token.appearance.borderColor)}">
        </label>

        <label>
          Visibilidade
          <select id="token-visibility">
            ${TOKEN_VISIBILITY.filter(visibility =>
              !token.campaignId
              || ["owner", "gm", "co_gm"].includes(campaigns.find(item => item.id === token.campaignId)?.membershipRole)
              || visibility === "visible"
            ).map(visibility => `
              <option value="${visibility}"
                ${token.visibility === visibility ? "selected" : ""}>
                ${visibility}
              </option>
            `).join("")}
          </select>
        </label>
      </div>

      <div class="tokens-options">
        <label>
          <input id="token-locked" type="checkbox"
            ${token.locked ? "checked" : ""}>
          Bloquear movimentação
        </label>
      </div>

      <h4>Recursos</h4>

      <div class="token-resources">
        ${token.resources.map(resource => `
          <div class="token-resource">
            <strong>${escapeHTML(resource.name)}</strong>
            <span>
              ${resource.current} / ${resource.max}
            </span>
            <div class="token-resource-bar">
              <div style="
                width: ${resource.max
                  ? resource.current / resource.max * 100
                  : 0}%;
                background: ${escapeHTML(resource.color)};
              "></div>
            </div>
          </div>
        `).join("")}
      </div>

      <div class="tokens-actions">
        ${canEditToken(token) ? `
          <button id="token-save">Salvar</button>
          <button id="token-duplicate">Duplicar</button>
          <button id="token-delete">Excluir</button>
        ` : '<p>Este token pertence a outro participante. Você só pode movê-lo caso esteja autorizado pelo mestre.</p>'}
      </div>
    `;
  }

  function render() {
    renderList();
    renderEditor();
  }

  $("#tokens-create").addEventListener("click", () => {
    const name = prompt("Nome do token:");

    if (!name?.trim()) return;

    try {
      const campaign = currentCampaign();
      const token = collection.create({
        name: name.trim(),
        mapId: map?.id || null,
        campaignId: map?.campaignId || campaign?.id || null,
        ownerId: map?.ownerId || campaign?.ownerId || user?.uid || null,
        createdBy: user?.uid || null,
        visibility: "visible"
      });

      selectedTokenId = token.id;

      render();
      notify("Token criado.");
    } catch (error) {
      notify(error.message, true);
    }
  });

  $("#tokens-list").addEventListener("click", event => {
    const button = event.target.closest("[data-select]");

    if (!button) return;

    selectedTokenId = button.dataset.select;
    renderEditor();
  });

  $("#tokens-editor").addEventListener("click", event => {
    const action = event.target.id;

    if (action === "token-save") {
      try {
        const currentToken = collection.get(selectedTokenId);
        if (!currentToken || !canEditToken(currentToken)) {
          throw new Error("Você não tem permissão para editar este token.");
        }
        const imageUrl = $("#token-image").value.trim();

        if (imageUrl) {
          const parsedUrl = new URL(imageUrl);

          if (!["http:", "https:"].includes(parsedUrl.protocol)) {
            throw new Error("A imagem precisa usar HTTP ou HTTPS.");
          }
        }

        const size = Number($("#token-size").value);

        if (
          !Number.isFinite(size) ||
          size <= 0 ||
          size > MAX_TOKEN_SIZE
        ) {
          throw new Error("Tamanho inválido.");
        }

        collection.update(selectedTokenId, {
          name: $("#token-name").value.trim(),
          type: $("#token-type").value,
          team: $("#token-team").value,
          shape: $("#token-shape").value,
          size,
          rotation: Number($("#token-rotation").value),

          position: {
            x: Number($("#token-x").value),
            y: Number($("#token-y").value)
          },

          appearance: {
            imageUrl,
            icon: $("#token-icon").value,
            backgroundColor: $("#token-background").value,
            borderColor: $("#token-border").value
          },

          visibility: $("#token-visibility").value,
          locked: $("#token-locked").checked
        });

        render();
        notify("Token atualizado.");
      } catch (error) {
        notify(error.message, true);
      }
    }

    if (action === "token-duplicate") {
      try {
        const original = collection.get(selectedTokenId);
        if (!original || !canEditToken(original)) {
          throw new Error("Você não tem permissão para duplicar este token.");
        }
        const token = collection.create({
          ...duplicateToken(original),
          id: makeId("token"),
          ownerId: original.ownerId,
          campaignId: original.campaignId,
          createdBy: user?.uid || null
        });

        selectedTokenId = token.id;

        render();
        notify("Token duplicado.");
      } catch (error) {
        notify(error.message, true);
      }
    }

    if (action === "token-delete") {
      const currentToken = collection.get(selectedTokenId);
      if (!currentToken || !canEditToken(currentToken)) {
        notify("Você não tem permissão para excluir este token.", true);
        return;
      }
      if (!confirm("Deseja excluir este token?")) return;

      collection.delete(selectedTokenId);
      selectedTokenId = null;

      render();
      notify("Token excluído.");
    }
  });

  $("#tokens-export").addEventListener("click", () => {
    try {
      const json = exportTokens(visibleTokens());

      const blob = new Blob([json], {
        type: "application/json"
      });

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = url;
      link.download = "dieghost-tokens.json";
      link.click();

      URL.revokeObjectURL(url);

      notify("Tokens exportados.");
    } catch (error) {
      notify(error.message, true);
    }
  });

  $("#tokens-import").addEventListener("click", () => {
    $("#tokens-file").click();
  });

  $("#tokens-file").addEventListener("change", async event => {
    const file = event.target.files?.[0];

    if (!file) return;

    try {
      if (file.size > 10_000_000) {
        throw new Error("Arquivo muito grande.");
      }

      const imported = importTokens(await file.text());

      for (const token of imported) {
        const campaign = currentCampaign();
        collection.create({
          ...token,
          id: makeId("token"),
          mapId: map?.id || token.mapId,
          ownerId: map?.ownerId || campaign?.ownerId || user?.uid || token.ownerId,
          campaignId: map?.campaignId || campaign?.id || null,
          createdBy: user?.uid || null,
          visibility: campaign && token.visibility !== "visible" &&
            !["owner", "gm", "co_gm"].includes(campaign.membershipRole)
            ? "visible" : token.visibility
        });
      }

      render();
      notify(`${imported.length} tokens importados.`);
    } catch (error) {
      notify(error.message, true);
    }

    event.target.value = "";
  });

  render();

  async function startCloudSync() {
    if (!user?.uid || destroyed) return;
    try {
      const [{ connectFirestoreCollection, connectCampaignCollection }, campaignApi, firebase] =
        await Promise.all([
          import("../core/firestore-collection-sync.js"),
          import("../campaigns/campaign-firestore.js"),
          import("../firebase/config.js")
        ]);
      if (destroyed) return;
      if (!firebase.firebaseConfigReady) {
        notify("Tokens pessoais continuam disponíveis. Configure o Firebase para sincronizar campanhas.");
        return;
      }

      campaigns = await campaignApi.listCampaignsForUser(user.uid);
      if (map?.campaignId) selectedCampaignId = map.campaignId;
      const selector = $("#tokens-campaign");
      selector.innerHTML = '<option value="">Meus tokens pessoais</option>' +
        campaigns.map(item => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("");
      if (!campaigns.some(item => item.id === selectedCampaignId)) selectedCampaignId = "";
      selector.value = selectedCampaignId;
      selector.disabled = Boolean(map?.campaignId);
      selector.addEventListener("change", () => {
        selectedCampaignId = selector.value;
        selectedTokenId = null;
        render();
      });
      render();

      cloudSync = await connectFirestoreCollection({
        collectionName: "tokens",
        user,
        initialRecords: collection.getAll(),
        onRecords(records) {
          if (destroyed) return;
          const shared = collection.getAll().filter(token => token.campaignId);
          collection.replaceAll([...shared, ...records.filter(token => !token.campaignId)]);
          saveLocalCollection(storageKey, collection.getAll());
          if (selectedTokenId && !visibleTokens().some(token => token.id === selectedTokenId)) selectedTokenId = null;
          render();
        },
        onError(error) {
          if (!destroyed) notify("A sincronização de tokens pessoais falhou; dados locais preservados.", true);
          console.warn("DieGhost Nexus: erro de sincronização pessoal de tokens.", error);
        }
      });

      for (const campaign of campaigns) {
        if (destroyed) break;
        const isManager = ["owner", "gm", "co_gm"].includes(campaign.membershipRole);
        try {
          const sync = await connectCampaignCollection({
            collectionName: "tokens",
            campaignId: campaign.id,
            ownerId: campaign.ownerId,
            user,
            visibilityValues: isManager ? ["visible", "hidden", "gm_only"] : ["visible"],
            initialRecords: collection.getAll({ campaignId: campaign.id }),
            onRecords(records) {
              if (destroyed) return;
              const otherTokens = collection.getAll().filter(token => token.campaignId !== campaign.id);
              collection.replaceAll([...otherTokens, ...records]);
              saveLocalCollection(storageKey, collection.getAll());
              if (selectedTokenId && !visibleTokens().some(token => token.id === selectedTokenId)) selectedTokenId = null;
              render();
            },
            onError(error) {
              if (!destroyed) notify(`Falha ao sincronizar tokens de ${campaign.name}: ${error.message}`, true);
            }
          });
          if (destroyed) {
            sync.close();
            break;
          }
          campaignSyncs.set(campaign.id, sync);
        } catch (error) {
          console.warn("DieGhost Nexus: sincronização de tokens da campanha indisponível.", campaign.id, error);
        }
      }
      render();
    } catch (error) {
      if (!destroyed) notify(error.message || "Tokens em modo local; verifique Firebase.", true);
    }
  }
  startCloudSync();

  return {
    getTokens: () => visibleTokens(),

    getToken: id => collection.get(id),

    createToken: data => {
      const token = collection.create({
        ...data,
        mapId: data.mapId || map?.id || null,
        campaignId: data.campaignId || map?.campaignId || null,
        ownerId: data.ownerId || map?.ownerId || user?.uid || null,
        createdBy: data.createdBy || user?.uid || null
      });

      render();

      return token;
    },

    updateToken: (id, changes) => {
      const token = collection.update(id, changes);
      render();
      return token;
    },

    moveToken: (id, position, options = {}) => {
      const token = collection.get(id);

      if (!token) {
        throw new Error("Token não encontrado.");
      }

      const updated = moveToken(token, position, {
        map,
        ...options
      });

      collection.update(id, updated);
      render();

      return updated;
    },

    deleteToken: id => {
      const deleted = collection.delete(id);

      if (selectedTokenId === id) {
        selectedTokenId = null;
      }

      render();

      return deleted;
    },

    destroy() {
      destroyed = true;
      cloudSync?.close?.();
      cloudSync = null;
      for (const sync of campaignSyncs.values()) sync.close?.();
      campaignSyncs.clear();
      container.innerHTML = "";
    }
  };
}

/* ======================================================
   ENGINE FACADE
====================================================== */

export const TokensEngine = {
  createToken,
  updateToken,
  duplicateToken,
  createTokenCollection,

  createTokenResource,
  updateTokenResource,
  changeTokenResource,

  moveToken,
  moveTokenBy,
  teleportToken,
  rotateToken,
  resizeToken,
  isTokenInsideMap,
  getTokensAtPosition,

  setTokenVisibility,
  setTokenTeam,
  setTokenLocked,
  setTokenController,
  canControlToken,
  getVisibleTokens,

  addTokenCondition,
  removeTokenCondition,
  addTokenStatus,
  removeTokenStatus,
  getTokenSummary,

  groupTokensByTeam,
  groupTokensByType,

  validateToken,
  exportTokens,
  importTokens,

  mountTokens
};
