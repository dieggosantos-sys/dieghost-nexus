import {
  STORAGE_CATEGORIES,
  STORAGE_LIMITS,
  validateUploadFile
} from "./storage-engine.js";

const DATABASE_NAME = "dieghost-nexus-local-files";
const DATABASE_VERSION = 1;
const STORE_NAME = "files";

function requireUser(user) {
  if (!user?.uid || typeof user.uid !== "string") {
    throw new Error("Entre na sua conta para acessar a biblioteca.");
  }
  return user.uid;
}

function safeId(value, label) {
  if (typeof value !== "string" || !value.trim() || value.length > 128 ||
      /[/.#?\[\]]/.test(value)) {
    throw new TypeError(`${label} inválido.`);
  }
  return value.trim();
}

function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error(
      "Este navegador não oferece IndexedDB. Atualize o navegador ou habilite o armazenamento local."
    ));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("ownerId", "ownerId", { unique: false });
        store.createIndex("ownerCategory", ["ownerId", "category"], { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Não foi possível abrir a biblioteca local."));
    request.onblocked = () => reject(new Error("Feche outras abas da DieGhost Nexus para atualizar a biblioteca local."));
  });
}

function withStore(mode, operation) {
  return openDatabase().then(database => new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    let result;

    try {
      result = operation(store);
    } catch (error) {
      database.close();
      reject(error);
      return;
    }

    transaction.oncomplete = () => {
      database.close();
      resolve(result?.result ?? result);
    };
    transaction.onerror = () => {
      const error = transaction.error || new Error("Falha ao acessar a biblioteca local.");
      database.close();
      reject(error);
    };
    transaction.onabort = () => {
      const error = transaction.error || new Error("A operação local foi cancelada.");
      database.close();
      reject(error);
    };
  }));
}

function estimateAvailableSpace(fileSize) {
  if (!globalThis.navigator?.storage?.estimate) return Promise.resolve();
  return navigator.storage.estimate().then(({ quota, usage }) => {
    if (!quota) return;
    const safeLimit = quota * 0.9;
    if ((Number(usage) || 0) + fileSize > safeLimit) {
      throw new Error("O espaço local deste navegador está quase cheio. Exclua arquivos antigos ou libere espaço no dispositivo.");
    }
  }).catch(error => {
    if (error instanceof Error && error.message.includes("quase cheio")) throw error;
  });
}

function makePath(userId, fileId) {
  return `local://${userId}/${fileId}`;
}

function parsePath(path, userId) {
  const prefix = `local://${userId}/`;
  if (typeof path !== "string" || !path.startsWith(prefix) ||
      path.length > 512 || path.includes("..")) {
    throw new Error("O arquivo não pertence à biblioteca local desta conta.");
  }
  return safeId(path.slice(prefix.length), "Arquivo");
}

function normalizeRecord(record) {
  return {
    id: record.id,
    fileId: null,
    path: makePath(record.ownerId, record.id),
    name: record.name,
    contentType: record.contentType,
    size: record.size,
    updated: record.updatedAt,
    uploadedBy: record.ownerId,
    campaignId: null,
    visibility: "private",
    category: record.category
  };
}

export async function uploadLibraryFile({
  file,
  user,
  campaignId = null,
  category = "media",
  onProgress
} = {}) {
  const ownerId = requireUser(user);

  if (campaignId) {
    throw new Error(
      "No plano gratuito, arquivos de campanha compartilhados estão desativados. Salve o arquivo na biblioteca pessoal deste navegador."
    );
  }

  if (!STORAGE_CATEGORIES.includes(category)) {
    throw new TypeError("Categoria de arquivo inválida.");
  }

  const validation = validateUploadFile(file);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  await estimateAvailableSpace(Number(file.size));

  const id = globalThis.crypto?.randomUUID?.();
  if (!id) throw new Error("Este navegador não oferece identificadores seguros.");

  const record = {
    id,
    ownerId,
    name: validation.name,
    category,
    contentType: file.type || "application/octet-stream",
    size: Number(file.size),
    blob: file.slice(0, file.size, file.type),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  await withStore("readwrite", store => store.put(record));
  onProgress?.(100, { bytesTransferred: file.size, totalBytes: file.size });

  return {
    ...normalizeRecord(record),
    createdAt: record.createdAt
  };
}

export async function listLibraryFiles({
  user,
  campaignId = null,
  category = "media",
  maxFiles = STORAGE_LIMITS.maxFilesPerListing
} = {}) {
  const ownerId = requireUser(user);

  if (campaignId) {
    throw new Error("A lista de arquivos compartilhados de campanhas depende de armazenamento em nuvem, indisponível no plano gratuito.");
  }
  if (!STORAGE_CATEGORIES.includes(category)) {
    throw new TypeError("Categoria de arquivo inválida.");
  }

  const records = await withStore("readonly", store => store.index("ownerCategory").getAll([ownerId, category]));
  const safeLimit = Math.max(1, Math.min(STORAGE_LIMITS.maxFilesPerListing, Number(maxFiles) || 100));

  return (records || [])
    .sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, safeLimit)
    .map(normalizeRecord);
}

export async function downloadLibraryFile({ path, fileId, user } = {}) {
  const ownerId = requireUser(user);
  const id = path ? parsePath(path, ownerId) : safeId(fileId, "Arquivo");
  const record = await withStore("readonly", store => store.get(id));

  if (!record || record.ownerId !== ownerId || !(record.blob instanceof Blob)) {
    throw new Error("Arquivo não encontrado na biblioteca local desta conta.");
  }

  return record.blob;
}

export async function deleteLibraryFile({ path, fileId, user } = {}) {
  const ownerId = requireUser(user);
  const id = path ? parsePath(path, ownerId) : safeId(fileId, "Arquivo");
  const record = await withStore("readonly", store => store.get(id));

  if (!record || record.ownerId !== ownerId) {
    throw new Error("Arquivo não encontrado na biblioteca local desta conta.");
  }

  await withStore("readwrite", store => store.delete(id));
  return true;
}
