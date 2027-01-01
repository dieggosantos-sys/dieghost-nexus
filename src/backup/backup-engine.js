export const BACKUP_LIMITS = Object.freeze({
  maxBytes: 10 * 1024 * 1024,
  maxRecords: 10000,
  maxDepth: 20,
  maxString: 200000
});

export const BACKUP_COLLECTIONS = Object.freeze([
  "characters",
  "maps",
  "tokens",
  "campaignMaps",
  "campaignTokens",
  "dicePresets",
  "sheets",
  "randomTables",
  "npcs",
  "items",
  "inventories",
  "equipment",
  "abilities",
  "customAttributes",
  "customSkills",
  "quests",
  "campaignSessions",
  "sessionEvents",
  "worlds",
  "calendarSystems",
  "campaignCalendars",
  "campaignEvents",
  "missions",
  "locations",
  "creatures",
  "bestiary",
  "explorationEntries",
  "journeys",
  "worldEvents",
  "environments",
  "factions",
  "characterRelationships",
  "factionNetworks",
  "relationshipNetworks",
  "timelineEntries",
  "economyEntries",
  "craftingRecipes",
  "shops",
  "currencies",
  "templates",
  "libraryEntries",
  "scenes",
  "mapLayers",
  "fogZones",
  "campaignMessages",
  "notifications",
  "tradeOffers",
  "auctions",
  "campaignReports",
  "documents",
  "mediaReferences",
  "visualThemes",
  "customizationPresets",
  "backupRecords",
  "journalEntries",
  "journalChapters",
  "npcMemories"
]);

const NESTED_BACKUP_COLLECTIONS = Object.freeze({
  npcMemories: { parentCollection: "npcs", parentField: "npcId" },
  sessionEvents: { parentCollection: "campaignSessions", parentField: "sessionId" },
  campaignMessages: { parentCollection: "campaigns", parentField: "campaignId" }
});

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function safeId(value, name) {
  if (typeof value !== "string" || !value.trim() || value.length > 128 ||
      /[/.#?\[\]]/.test(value)) throw new TypeError(`${name} inválido.`);
  return value.trim();
}

export function sanitizeBackupValue(value, depth = 0, state = { count: 0 }) {
  if (depth > BACKUP_LIMITS.maxDepth) throw new RangeError("O backup possui profundidade excessiva.");
  state.count++;
  if (state.count > BACKUP_LIMITS.maxRecords * 100) throw new RangeError("O backup contém dados demais.");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("O backup contém um número inválido.");
    return value;
  }
  if (typeof value === "string") {
    if (value.length > BACKUP_LIMITS.maxString) throw new RangeError("Um texto do backup é muito grande.");
    return value;
  }
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new TypeError("Data inválida no backup.");
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    if (value.length > BACKUP_LIMITS.maxRecords) throw new RangeError("Lista muito grande no backup.");
    return value.map(item => sanitizeBackupValue(item, depth + 1, state));
  }
  if (typeof value !== "object") throw new TypeError("Tipo não suportado no backup.");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null &&
      typeof value.toDate !== "function" && typeof value.toMillis !== "function") {
    throw new TypeError("Objeto não serializável no backup.");
  }
  if (typeof value.toDate === "function") return sanitizeBackupValue(value.toDate(), depth + 1, state);
  if (typeof value.toMillis === "function") return new Date(value.toMillis()).toISOString();
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) throw new TypeError("Chave insegura encontrada no backup.");
    result[key] = sanitizeBackupValue(item, depth + 1, state);
  }
  return result;
}

export function createCampaignBackup({
  campaignId,
  exportedBy,
  campaign,
  collections = {},
  exportedAt = new Date().toISOString(),
  storageManifest = []
} = {}) {
  campaignId = safeId(campaignId, "Campanha");
  exportedBy = safeId(exportedBy, "Exportador");
  if (!campaign || campaign.id !== campaignId) {
    throw new Error("Os metadados da campanha não correspondem ao backup.");
  }
  const normalizedCollections = {};
  let totalRecords = 0;
  for (const name of BACKUP_COLLECTIONS) {
    const records = Array.isArray(collections[name]) ? collections[name] : [];
    totalRecords += records.length;
    if (totalRecords > BACKUP_LIMITS.maxRecords) {
      throw new RangeError("O backup ultrapassa o limite de registros.");
    }
    normalizedCollections[name] = records.map(record => {
      if (!record || typeof record !== "object" || Array.isArray(record)) {
        throw new TypeError(`Registro inválido na coleção ${name}.`);
      }
      if (record.campaignId !== campaignId) {
        throw new Error(`Registro fora do escopo da campanha em ${name}.`);
      }
      return sanitizeBackupValue(record);
    });
  }
  const backup = {
    format: "dieghost-nexus-campaign-backup",
    schemaVersion: 1,
    exportedAt,
    exportedBy,
    campaignId,
    campaign: sanitizeBackupValue(campaign),
    collections: normalizedCollections,
    storage: {
      binaryFilesIncluded: false,
      manifest: sanitizeBackupValue(storageManifest)
    },
    summary: {
      recordCount: totalRecords,
      collections: Object.fromEntries(
        Object.entries(normalizedCollections).map(([name, records]) => [name, records.length])
      )
    }
  };
  const bytes = new TextEncoder().encode(JSON.stringify(backup)).length;
  if (bytes > BACKUP_LIMITS.maxBytes) {
    throw new RangeError("O backup ultrapassa 10 MB.");
  }
  return backup;
}

export function validateCampaignBackup(input, expectedCampaignId = null) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, errors: ["Arquivo de backup inválido."] };
  }
  if (input.format !== "dieghost-nexus-campaign-backup" || input.schemaVersion !== 1) {
    errors.push("Formato ou versão do backup não suportado.");
  }
  try { safeId(input.campaignId, "Campanha"); } catch { errors.push("Identificador de campanha inválido."); }
  if (expectedCampaignId && input.campaignId !== expectedCampaignId) {
    errors.push("O backup pertence a outra campanha.");
  }
  if (!input.campaign || typeof input.campaign !== "object" ||
      input.campaign.id !== input.campaignId) {
    errors.push("Metadados da campanha inválidos.");
  }
  if (!input.collections || typeof input.collections !== "object" ||
      Array.isArray(input.collections)) {
    errors.push("Coleções do backup ausentes.");
  }
  let totalRecords = 0;
  try {
    for (const [name, records] of Object.entries(input.collections || {})) {
      if (!BACKUP_COLLECTIONS.includes(name)) {
        errors.push(`Coleção não permitida: ${name}.`);
        continue;
      }
      if (!Array.isArray(records)) {
        errors.push(`Dados inválidos na coleção ${name}.`);
        continue;
      }
      totalRecords += records.length;
      if (totalRecords > BACKUP_LIMITS.maxRecords) errors.push("O backup ultrapassa o limite de registros.");
      for (const record of records) {
        const safe = sanitizeBackupValue(record);
        if (safe.campaignId !== input.campaignId) {
          errors.push(`Registro fora da campanha na coleção ${name}.`);
          break;
        }
      }
    }
    if (new TextEncoder().encode(JSON.stringify(input)).length > BACKUP_LIMITS.maxBytes) {
      errors.push("O backup ultrapassa 10 MB.");
    }
  } catch (error) {
    errors.push(error.message || "Conteúdo inválido.");
  }
  return {
    valid: errors.length === 0,
    errors,
    recordCount: totalRecords
  };
}

export function prepareCampaignRestore(backup, {
  targetCampaignId,
  targetOwnerId,
  importedBy,
  idFactory = () => globalThis.crypto.randomUUID()
} = {}) {
  const validation = validateCampaignBackup(backup);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  targetCampaignId = safeId(targetCampaignId, "Campanha de destino");
  targetOwnerId = safeId(targetOwnerId, "Proprietário da campanha");
  importedBy = safeId(importedBy, "Importador");
  const prepared = [];
  const newIds = new Map();
  const sourceCollections = backup.collections || {};

  // Allocate every top-level ID before rewriting cross-references.
  for (const collectionName of BACKUP_COLLECTIONS.filter(name => !NESTED_BACKUP_COLLECTIONS[name])) {
    for (const source of sourceCollections[collectionName] || []) {
      const sourceId = safeId(source.id, "ID original");
      const stableCampaignDocument = ["factionNetworks", "relationshipNetworks"].includes(collectionName);
      newIds.set(
        `${collectionName}:${sourceId}`,
        stableCampaignDocument ? targetCampaignId : safeId(idFactory(), "Novo registro")
      );
    }
  }

  // Restore parent documents first so nested events and memories can be linked
  // to their newly generated parent IDs without overwriting existing records.
  for (const collectionName of BACKUP_COLLECTIONS.filter(name => !NESTED_BACKUP_COLLECTIONS[name])) {
    for (const source of sourceCollections[collectionName] || []) {
      const data = sanitizeBackupValue(source);
      const sourceId = safeId(data.id, "ID original");
      const newId = newIds.get(`${collectionName}:${sourceId}`);
      if (!newId) throw new Error("Não foi possível gerar o novo identificador do registro.");
      delete data.id;
      delete data.ownerId;

      // Remap references to records that receive new IDs during restore.
      if (collectionName === "tokens" && data.mapId) {
        data.mapId = newIds.get(`maps:${data.mapId}`) || data.mapId;
      }
      if (collectionName === "quests" && Array.isArray(data.prerequisites)) {
        data.prerequisites = data.prerequisites.map(id =>
          newIds.get(`quests:${id}`) || id
        );
      }
      if (collectionName === "characters" && data.sheetId) {
        data.sheetId = newIds.get(`sheets:${data.sheetId}`) || data.sheetId;
      }
      if (collectionName === "journalEntries" && data.chapterId) {
        data.chapterId = newIds.get(`journalChapters:${data.chapterId}`) || data.chapterId;
      }
      if (collectionName === "mapLayers" && data.mapId) {
        data.mapId = newIds.get(`maps:${data.mapId}`) || data.mapId;
      }
      if (collectionName === "fogZones" && data.mapId) {
        data.mapId = newIds.get(`maps:${data.mapId}`) || data.mapId;
      }
      if (collectionName === "characterRelationships") {
        for (const field of ["fromId", "toId"]) {
          const target = newIds.get(`characters:${data[field]}`)
            || newIds.get(`npcs:${data[field]}`)
            || newIds.get(`factions:${data[field]}`);
          if (target) data[field] = target;
        }
      }
      if (collectionName === "campaignSessions" && Array.isArray(data.attendees)) {
        data.attendees = data.attendees.map(attendee => {
          if (!attendee || typeof attendee !== "object") {
            return { name: String(attendee || "").slice(0, 120), status: "invited" };
          }
          const { userId, uid, ...safeAttendee } = attendee;
          return { ...safeAttendee, status: "invited" };
        });
      }
      if (["factionNetworks", "relationshipNetworks"].includes(collectionName)) {
        data.campaignId = targetCampaignId;
      } else {
        data.campaignId = targetCampaignId;
      }
      data.ownerId = targetOwnerId;
      data.createdBy = importedBy;
      data.importedFromBackup = {
        campaignId: backup.campaignId,
        exportedAt: backup.exportedAt || null
      };
      prepared.push({ collection: collectionName, id: newId, data });
    }
  }

  for (const [collectionName, config] of Object.entries(NESTED_BACKUP_COLLECTIONS)) {
    for (const source of sourceCollections[collectionName] || []) {
      const data = sanitizeBackupValue(source);
      const oldParentId = safeId(data[config.parentField], "Registro pai");
      const newParentId = config.parentCollection === "campaigns"
        ? targetCampaignId
        : newIds.get(`${config.parentCollection}:${oldParentId}`);
      if (!newParentId) {
        throw new Error(`Registro pai ausente para ${collectionName}.`);
      }
      const newId = safeId(idFactory(), "Novo registro");
      delete data.id;
      delete data.ownerId;
      data[config.parentField] = newParentId;
      data.campaignId = targetCampaignId;
      data.ownerId = targetOwnerId;
      data.createdBy = importedBy;
      data.importedFromBackup = {
        campaignId: backup.campaignId,
        exportedAt: backup.exportedAt || null
      };
      prepared.push({
        collection: collectionName,
        parentCollection: config.parentCollection,
        parentId: newParentId,
        id: newId,
        data
      });
    }
  }
  if (prepared.length > BACKUP_LIMITS.maxRecords) {
    throw new RangeError("A restauração ultrapassa o limite de registros.");
  }
  return prepared;
}


export function getCampaignRestoreDocumentPath(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new TypeError("Registro de restauração inválido.");
  }
  const collectionName = safeId(record.collection, "Coleção");
  const documentId = safeId(record.id, "Documento");
  if (!BACKUP_COLLECTIONS.includes(collectionName)) {
    throw new Error("Coleção não permitida para restauração.");
  }
  if (NESTED_BACKUP_COLLECTIONS[collectionName]) {
    const config = NESTED_BACKUP_COLLECTIONS[collectionName];
    const parentId = safeId(record.parentId, "Registro pai");
    const nestedName = collectionName === "npcMemories"
      ? "memories"
      : collectionName === "campaignMessages" ? "messages" : "events";
    return `${config.parentCollection}/${parentId}/${nestedName}/${documentId}`;
  }
  return `${collectionName}/${documentId}`;
}
