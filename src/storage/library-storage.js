import { app, db, storage, firebaseConfigReady } from "../firebase/config.js";
import {
  deleteObject,
  getBlob,
  getMetadata,
  list,
  ref,
  uploadBytesResumable
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  getFunctions,
  httpsCallable
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
import {
  createStorageObjectPath,
  STORAGE_LIMITS,
  validateUploadFile
} from "./storage-engine.js";

const cloudFunctions = getFunctions(app, "us-central1");
const getCampaignFileUrlCallable = httpsCallable(cloudFunctions, "getCampaignFileUrl");
const deleteCampaignFileCallable = httpsCallable(cloudFunctions, "deleteCampaignFile");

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

function safeId(value, label) {
  if (typeof value !== "string" || !value.trim() || value.length > 128 ||
      /[/.#?\[\]]/.test(value)) {
    throw new TypeError(`${label} inválido.`);
  }
  return value.trim();
}

export async function uploadLibraryFile({
  file,
  user,
  campaignId = null,
  campaignOwnerId = null,
  category = "media",
  visibility = "campaign",
  onProgress
} = {}) {
  requireUser(user);
  requireReady();
  const validation = validateUploadFile(file);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  if (campaignId) {
    campaignId = safeId(campaignId, "Campanha");
    campaignOwnerId = safeId(campaignOwnerId, "Proprietário da campanha");
    if (!["campaign", "gm"].includes(visibility)) {
      throw new TypeError("Visibilidade de arquivo inválida.");
    }
  }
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
  const campaignFileRef = campaignId
    ? doc(db, "campaigns", campaignId, "files", uniqueId)
    : null;
  let metadataCreated = false;
  let uploadCompleted = false;

  try {
    if (campaignFileRef) {
      await setDoc(campaignFileRef, {
        campaignId,
        ownerId: campaignOwnerId,
        uploadedBy: user.uid,
        category,
        visibility,
        path: objectPath,
        name: validation.name,
        contentType: file.type,
        size: Number(file.size),
        status: "uploading",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      metadataCreated = true;
    }

    const task = uploadBytesResumable(objectRef, file, {
      contentType: file.type,
      customMetadata: {
        uploadedBy: user.uid,
        ...(campaignId ? { campaignId, fileId: uniqueId } : {}),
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
    uploadCompleted = true;

    const metadata = await getMetadata(objectRef);
    const actualSize = Number(metadata.size || 0);
    const actualContentType = metadata.contentType || file.type;
    if (actualSize !== Number(file.size) || actualContentType !== file.type) {
      throw new Error("O arquivo armazenado não corresponde ao arquivo enviado.");
    }

    if (campaignFileRef) {
      await updateDoc(campaignFileRef, {
        status: "ready",
        updatedAt: serverTimestamp()
      });
    }

    return {
      id: uniqueId,
      fileId: campaignId ? uniqueId : null,
      path: objectPath,
      name: validation.name,
      contentType: actualContentType,
      size: actualSize,
      updated: metadata.updated,
      campaignId,
      uploadedBy: user.uid,
      visibility,
      createdAt: campaignId ? Date.now() : null
    };
  } catch (error) {
    if (uploadCompleted || metadataCreated) {
      try { await deleteObject(objectRef); } catch {}
    }
    if (metadataCreated) {
      try { await deleteDoc(campaignFileRef); } catch {}
    }
    throw error;
  }
}

export async function listLibraryFiles({
  user,
  campaignId = null,
  campaignRole = "player",
  category = "media",
  maxFiles = STORAGE_LIMITS.maxFilesPerListing
} = {}) {
  requireUser(user);
  requireReady();
  const safeLimit = Math.max(1, Math.min(STORAGE_LIMITS.maxFilesPerListing, Number(maxFiles) || 100));
  if (!["maps", "tokens", "characters", "documents", "media"].includes(category)) {
    throw new TypeError("Categoria inválida.");
  }
  if (campaignId) {
    campaignId = safeId(campaignId, "Campanha");
    const visibleValues = ["owner", "gm", "co_gm"].includes(campaignRole)
      ? ["campaign", "gm"]
      : ["campaign"];
    const snapshot = await getDocs(query(
      collection(db, "campaigns", campaignId, "files"),
      where("visibility", "in", visibleValues),
      where("status", "==", "ready")
    ));
    return snapshot.docs
      .map(item => ({ id: item.id, fileId: item.id, ...item.data() }))
      .filter(file => file.category === category)
      .sort((a, b) => {
        const date = value => value?.toMillis?.() ?? Number(value || 0);
        return date(b.createdAt) - date(a.createdAt);
      })
      .slice(0, safeLimit);
  }

  const directory = ref(storage, `users/${user.uid}/${category}`);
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
          id: item.name.split("_")[0],
          fileId: null,
          name: metadata.customMetadata?.originalName || item.name,
          path: item.fullPath,
          contentType: metadata.contentType || "application/octet-stream",
          size: Number(metadata.size || 0),
          updated: metadata.updated || null,
          uploadedBy: metadata.customMetadata?.uploadedBy || null,
          campaignId: null,
          visibility: "private"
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

export async function downloadLibraryFile({
  path,
  fileId,
  campaignId = null,
  user
} = {}) {
  requireUser(user);
  requireReady();
  if (campaignId) {
    campaignId = safeId(campaignId, "Campanha");
    fileId = safeId(fileId, "Arquivo");
    const response = await getCampaignFileUrlCallable({ campaignId, fileId });
    const url = response.data?.url;
    if (typeof url !== "string" || !url.startsWith("https://")) {
      throw new Error("O servidor não retornou um link seguro para download.");
    }
    const download = await fetch(url);
    if (!download.ok) throw new Error("O link temporário expirou ou o arquivo não está disponível.");
    return download.blob();
  }

  if (typeof path !== "string" || !path.startsWith(`users/${user.uid}/`) ||
      path.length > 1024 || path.includes("..")) {
    throw new Error("O arquivo não pertence à sua área pessoal.");
  }
  return getBlob(ref(storage, path), STORAGE_LIMITS.maxFileBytes);
}

export async function deleteLibraryFile({
  path,
  fileId,
  campaignId = null,
  user
} = {}) {
  requireUser(user);
  requireReady();
  if (campaignId) {
    campaignId = safeId(campaignId, "Campanha");
    fileId = safeId(fileId, "Arquivo");
    await deleteCampaignFileCallable({ campaignId, fileId });
    return;
  }
  if (typeof path !== "string" || !path.startsWith(`users/${user.uid}/`) ||
      path.length > 1024 || path.includes("..")) {
    throw new Error("O arquivo não pertence à sua área pessoal.");
  }
  await deleteObject(ref(storage, path));
}
