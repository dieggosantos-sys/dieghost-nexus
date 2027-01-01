/**
 * DieGhost Nexus — Fog of War Engine
 * Manual cell-based visibility state for campaign maps.
 * Pure functions: safe to use with local storage or Firestore.
 */

export const FOG_LIMITS = Object.freeze({
  cellSize: 1,
  maxCellSize: 10000,
  maxCells: 100000,
  maxRadius: 100000
});

const finite = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isPlainObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const cellKey = (x, y) => x + ":" + y;

export function createFogState(data = {}) {
  const width = Math.max(1, finite(data.width, 2000));
  const height = Math.max(1, finite(data.height, 2000));
  const cellSize = clamp(finite(data.cellSize, 50), FOG_LIMITS.cellSize, FOG_LIMITS.maxCellSize);
  const columns = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);
  if (columns * rows > FOG_LIMITS.maxCells) {
    throw new Error("A grade do Fog of War excede o limite de células.");
  }

  const revealed = Array.isArray(data.revealed)
    ? [...new Set(data.revealed.filter(key =>
        typeof key === "string" && /^\d+:\d+$/.test(key) &&
        Number(key.split(":")[0]) < columns &&
        Number(key.split(":")[1]) < rows
      ))]
    : [];

  return {
    enabled: data.enabled !== false,
    width,
    height,
    cellSize,
    columns,
    rows,
    revealed,
    visibilityMode: data.visibilityMode === "individual" ? "individual" : "shared",
    revealedByUser: normalizeUserReveals(data.revealedByUser, columns, rows),
    updatedAt: finite(data.updatedAt, Date.now())
  };
}

function normalizeUserReveals(value, columns, rows) {
  if (!isPlainObject(value)) return {};
  const result = {};
  let remaining = FOG_LIMITS.maxCells;
  for (const [userId, keys] of Object.entries(value).slice(0, 200)) {
    if (remaining <= 0) break;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(userId) || !Array.isArray(keys)) continue;
    const valid = [...new Set(keys.filter(key =>
      typeof key === "string" && /^\d+:\d+$/.test(key) &&
      Number(key.split(":")[0]) < columns &&
      Number(key.split(":")[1]) < rows
    ))].slice(0, remaining);
    if (valid.length) result[userId] = valid;
    remaining -= valid.length;
  }
  return result;
}

/**
 * Returns the visibility state for one viewer.
 * GM/owner/co-GM roles always see the complete map; player/spectator
 * visibility is selected by the map's shared or individual mode.
 */
export function getFogView(state, userId, role = "player") {
  const current = createFogState(state);
  if (["owner", "gm", "co_gm"].includes(role)) return revealAllFog(current);
  if (current.visibilityMode === "shared") return current;
  const id = String(userId || "");
  return { ...current, revealed: current.revealedByUser[id] || [] };
}

export function setFogVisibilityMode(state, mode) {
  if (!["shared", "individual"].includes(mode)) throw new TypeError("Modo de visibilidade inválido.");
  return { ...createFogState(state), visibilityMode: mode, updatedAt: Date.now() };
}

function updateUserFog(state, userId, operation) {
  const current = createFogState(state);
  const id = String(userId || "");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new TypeError("Identificador de jogador inválido.");
  const userState = { ...current, revealed: [...(current.revealedByUser[id] || [])] };
  const updated = operation(userState);
  const otherCount = Object.entries(current.revealedByUser)
    .filter(([key]) => key !== id)
    .reduce((total, [, cells]) => total + cells.length, 0);
  if (otherCount + updated.revealed.length > FOG_LIMITS.maxCells) {
    throw new Error("Limite total de células pessoais do Fog of War excedido.");
  }
  const revealedByUser = { ...current.revealedByUser };
  if (updated.revealed.length) revealedByUser[id] = updated.revealed;
  else delete revealedByUser[id];
  return { ...current, revealedByUser, updatedAt: Date.now() };
}

export function setFogCellForUser(state, userId, x, y, revealed = true) {
  return updateUserFog(state, userId, current => setFogCell(current, x, y, revealed));
}

export function revealFogAreaForUser(state, userId, centerX, centerY, radius) {
  return updateUserFog(state, userId, current => revealFogArea(current, centerX, centerY, radius));
}

export function hideFogAreaForUser(state, userId, centerX, centerY, radius) {
  return updateUserFog(state, userId, current => hideFogArea(current, centerX, centerY, radius));
}

export function resetFogForUser(state, userId) {
  return updateUserFog(state, userId, current => resetFog(current));
}

export function revealAllFogForUser(state, userId) {
  return updateUserFog(state, userId, current => revealAllFog(current));
}

export function getFogStatsForUser(state, userId, role = "player") {
  return getFogStats(getFogView(state, userId, role));
}

function normalizeCell(state, x, y) {
  const column = Math.floor(finite(x, -1));
  const row = Math.floor(finite(y, -1));
  if (column < 0 || row < 0 || column >= state.columns || row >= state.rows) {
    throw new Error("Célula fora dos limites do mapa.");
  }
  return { x: column, y: row, key: cellKey(column, row) };
}

export function setFogCell(state, x, y, revealed = true) {
  const current = createFogState(state);
  const cell = normalizeCell(current, x, y);
  const cells = new Set(current.revealed);
  if (revealed) cells.add(cell.key);
  else cells.delete(cell.key);
  return { ...current, revealed: [...cells].sort(), updatedAt: Date.now() };
}

export function revealFogArea(state, centerX, centerY, radius) {
  const current = createFogState(state);
  const cx = finite(centerX, NaN);
  const cy = finite(centerY, NaN);
  const distance = clamp(finite(radius, 0), 0, FOG_LIMITS.maxRadius);
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) {
    throw new Error("Centro da área inválido.");
  }
  const minX = clamp(Math.floor((cx - distance) / current.cellSize), 0, current.columns - 1);
  const maxX = clamp(Math.floor((cx + distance) / current.cellSize), 0, current.columns - 1);
  const minY = clamp(Math.floor((cy - distance) / current.cellSize), 0, current.rows - 1);
  const maxY = clamp(Math.floor((cy + distance) / current.cellSize), 0, current.rows - 1);
  const cells = new Set(current.revealed);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const cellCenterX = (x + 0.5) * current.cellSize;
      const cellCenterY = (y + 0.5) * current.cellSize;
      if (Math.hypot(cellCenterX - cx, cellCenterY - cy) <= distance) {
        cells.add(cellKey(x, y));
      }
    }
  }
  if (cells.size > FOG_LIMITS.maxCells) throw new Error("Limite de células reveladas excedido.");
  return { ...current, revealed: [...cells].sort(), updatedAt: Date.now() };
}

export function hideFogArea(state, centerX, centerY, radius) {
  const current = createFogState(state);
  const cx = finite(centerX, NaN);
  const cy = finite(centerY, NaN);
  const distance = clamp(finite(radius, 0), 0, FOG_LIMITS.maxRadius);
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) {
    throw new Error("Centro da área inválido.");
  }
  const revealed = current.revealed.filter(key => {
    const [x, y] = key.split(":").map(Number);
    const cellCenterX = (x + 0.5) * current.cellSize;
    const cellCenterY = (y + 0.5) * current.cellSize;
    return Math.hypot(cellCenterX - cx, cellCenterY - cy) > distance;
  });
  return { ...current, revealed, updatedAt: Date.now() };
}

export function isFogRevealed(state, x, y) {
  const current = createFogState(state);
  if (!current.enabled) return true;
  const cell = normalizeCell(current, x, y);
  return current.revealed.includes(cell.key);
}

export function getFogStats(state) {
  const current = createFogState(state);
  const total = current.columns * current.rows;
  const revealed = current.enabled ? current.revealed.length : total;
  return {
    total,
    revealed,
    hidden: total - revealed,
    percentage: total === 0 ? 100 : Math.round(revealed / total * 100)
  };
}

export function resetFog(state) {
  const current = createFogState(state);
  return { ...current, revealed: [], revealedByUser: {}, updatedAt: Date.now() };
}

export function revealAllFog(state) {
  const current = createFogState(state);
  const revealed = [];
  for (let y = 0; y < current.rows; y++) {
    for (let x = 0; x < current.columns; x++) revealed.push(cellKey(x, y));
  }
  return { ...current, revealed, updatedAt: Date.now() };
}


/**
 * Applies an authorized GM fog command. This is an application-level guard;
 * the same authorization must also be enforced by the campaign backend rules.
 */
export function applyFogCommand(state, command = {}) {
  if (!["owner", "gm", "co_gm"].includes(command.actorRole)) {
    throw new Error("Somente o mestre pode alterar o Fog of War.");
  }
  const action = command.action;
  const targetUserId = command.targetUserId;
  if (action === "set_mode") return setFogVisibilityMode(state, command.mode);
  if (action === "reveal_all") return revealAllFog(state);
  if (action === "reset_all") return resetFog(state);
  if (action === "reset_player") return resetFogForUser(state, targetUserId);
  if (action === "set_cell") {
    return targetUserId
      ? setFogCellForUser(state, targetUserId, command.x, command.y, command.revealed !== false)
      : setFogCell(state, command.x, command.y, command.revealed !== false);
  }
  if (action === "reveal_area") {
    return targetUserId
      ? revealFogAreaForUser(state, targetUserId, command.x, command.y, command.radius)
      : revealFogArea(state, command.x, command.y, command.radius);
  }
  if (action === "hide_area") {
    return targetUserId
      ? hideFogAreaForUser(state, targetUserId, command.x, command.y, command.radius)
      : hideFogArea(state, command.x, command.y, command.radius);
  }
  throw new TypeError("Comando de Fog of War desconhecido.");
}
