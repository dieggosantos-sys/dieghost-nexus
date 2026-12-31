import { storage, firebaseConfigReady } from "../firebase/config.js";
import {
  deleteObject,
  getBlob,
  getMetadata,
  list,
  ref,
  uploadBytesResumable
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js";
import {
  createStorageObjectPath,
  STORAGE_LIMITS,
  validateUploadFile
} from "./storage-engine.js";

function requireUser(user) {
  if (!user?.uid || typeof user.uid !== "string") {
    throw new Error("Entre na sua conta para acessar a biblioteca.");
  }
}

function requireReady() {
  if (!firebaseConfigReady) {
    throw new Error("O Firebase ainda não foi configurado. A biblioteca em nuvem será ativada depois.");
  }
}

export async function uploadLibraryFile({
  file,
  user,
  campaignId = null,
  category = "media",
  onProgress
} = {}) {
  requireUser(user);
  requireReady();
  const validation = validateUploadFile(file);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  const uniqueId = globalThis.crypto?.randomUUID?.();
  if (!uniqueId) throw new Error("Este navegador não oferece identificadores seguros.");
  const objectPath = createStorageObjectPath({
    userId: user.uid,
    campaignId,
    category,
    fileName: validation.name,
    uniqueId
  });
  const objectRef = ref(storage, objectPath);
  const task = uploadBytesResumable(objectRef, file, {
    contentType: file.type,
    customMetadata: {
      uploadedBy: user.uid,
      ...(campaignId ? { campaignId } : {}),
      originalName: validation.name,
      category
    }
  });

  await new Promise((resolve, reject) => {
    task.on("state_changed", snapshot => {
      const progress = snapshot.totalBytes > 0
        ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
        : 0;
      onProgress?.(progress, snapshot);
    }, reject, resolve);
  });

  const metadata = await getMetadata(objectRef);
  return {
    path: objectPath,
    name: validation.name,
    contentType: metadata.contentType || file.type,
    size: metadata.size,
    updated: metadata.updated,
    campaignId
  };
}

export async function listLibraryFiles({
  user,
  campaignId = null,
  category = "media",
  maxFiles = STORAGE_LIMITS.maxFilesPerListing
} = {}) {
  requireUser(user);
  requireReady();
  const safeLimit = Math.max(1, Math.min(STORAGE_LIMITS.maxFilesPerListing, Number(maxFiles) || 100));
  if (campaignId && (typeof campaignId !== "string" || !campaignId.trim() || campaignId.includes("/"))) {
    throw new TypeError("Identificador de campanha inválido.");
  }
  if (!["maps", "tokens", "characters", "documents", "media"].includes(category)) {
    throw new TypeError("Categoria inválida.");
  }
  const prefix = campaignId
    ? `campaigns/${campaignId}/${category}`
    : `users/${user.uid}/${category}`;
  const directory = ref(storage, prefix);
  const files = [];
  let pageToken = undefined;

  do {
    const result = await list(directory, {
      maxResults: Math.min(100, safeLimit - files.length),
      ...(pageToken ? { pageToken } : {})
    });
    for (const item of result.items) {
      if (files.length >= safeLimit) break;
      try {
        const metadata = await getMetadata(item);
        files.push({
          name: metadata.customMetadata?.originalName || item.name,
          path: item.fullPath,
          contentType: metadata.contentType || "application/octet-stream",
          size: Number(metadata.size || 0),
          updated: metadata.updated || null,
          uploadedBy: metadata.customMetadata?.uploadedBy || null
        });
      } catch (error) {
        if (error?.code !== "storage/object-not-found") throw error;
      }
    }
    pageToken = result.nextPageToken;
  } while (pageToken && files.length < safeLimit);

  return files.sort((a, b) =>
    String(b.updated || "").localeCompare(String(a.updated || ""))
  );
}

export async function downloadLibraryFile({ path, user } = {}) {
  requireUser(user);
  requireReady();
  if (typeof path !== "string" || !path || path.length > 1024 || path.startsWith("/")) {
    throw new TypeError("Caminho de arquivo inválido.");
  }
  if (!path.startsWith(`users/${user.uid}/`) &&
      !path.startsWith("campaigns/")) {
    throw new Error("O arquivo não pertence a uma área acessível.");
  }
  const blob = await getBlob(ref(storage, path), STORAGE_LIMITS.maxFileBytes);
  return blob;
}

export async function deleteLibraryFile({ path, user } = {}) {
  requireUser(user);
  requireReady();
  if (typeof path !== "string" || !path || path.length > 1024 || path.startsWith("/")) {
    throw new TypeError("Caminho de arquivo inválido.");
  }
  if (!path.startsWith(`users/${user.uid}/`) &&
      !path.startsWith("campaigns/")) {
    throw new Error("O arquivo não pertence a uma área acessível.");
  }
  await deleteObject(ref(storage, path));
}

export const LibraryStorage = Object.freeze({
  limits: STORAGE_LIMITS,
  validateUploadFile
});
