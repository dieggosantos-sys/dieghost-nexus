import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

import { db } from "../firebase/config.js";
import { createRecord, getRecord } from "./store.js";

const SHAREABLE_TYPES = new Set([
  "system", "dice", "map", "token", "character", "campaign", "library"
]);

function requireUser(user) {
  if (!user?.uid) throw new Error("Faça login para compartilhar conteúdo.");
  return user.uid;
}

export async function publishContent(user, type, sourceCollection, sourceId, metadata = {}) {
  const uid = requireUser(user);
  if (!SHAREABLE_TYPES.has(type)) throw new Error("Tipo de conteúdo não compartilhável.");
  let source;
  if (["campaigns", "characters", "combatSessions"].includes(sourceCollection)) {
    const sourceSnapshot = await getDoc(doc(db, sourceCollection, sourceId));
    if (!sourceSnapshot.exists() || sourceSnapshot.data().ownerId !== uid) {
      throw new Error("O conteúdo original não foi encontrado ou não pertence à sua conta.");
    }
    source = { id: sourceSnapshot.id, ...sourceSnapshot.data() };
  } else {
    source = await getRecord(user, sourceCollection, sourceId);
  }
  if (!source) throw new Error("O conteúdo original não foi encontrado.");

  const title = String(metadata.title || source.name || source.title || "Conteúdo sem título").trim().slice(0, 140);
  const description = String(metadata.description || source.description || "").trim().slice(0, 1200);

  const ref = await addDoc(collection(db, "publicContent"), {
    contentType: type,
    title,
    description,
    payload: source,
    sourceCollection,
    sourceId,
    ownerId: uid,
    ownerName: String(user.displayName || user.email?.split("@")[0] || "Aventureiro").slice(0, 60),
    visibility: "public",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    downloads: 0
  });
  return ref.id;
}

export async function listPublicContent(type = null) {
  if (type && !SHAREABLE_TYPES.has(type)) throw new Error("Categoria inválida.");
  const base = collection(db, "publicContent");
  const request = type
    ? query(base, where("visibility", "==", "public"), where("contentType", "==", type))
    : query(base, where("visibility", "==", "public"));
  const snapshot = await getDocs(request);
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function importSharedContent(user, shareId, targetCollection, overrides = {}) {
  requireUser(user);
  const ref = doc(db, "publicContent", shareId);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) throw new Error("Este conteúdo não está mais disponível.");
  const shared = snapshot.data();
  if (shared.visibility !== "public" || !shared.payload) {
    throw new Error("Este conteúdo não está público.");
  }

  const payload = {
    ...shared.payload,
    ...overrides,
    name: overrides.name || shared.payload.name || shared.title,
    importedFrom: shareId,
    originalOwnerId: shared.ownerId
  };
  delete payload.id;
  delete payload.ownerId;

  if (["campaigns", "characters", "combatSessions"].includes(targetCollection)) {
    const reference = await addDoc(collection(db, targetCollection), {
      ...payload,
      ownerId: requireUser(user),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return reference.id;
  }

  return createRecord(user, targetCollection, payload);
}

export async function unpublishContent(user, shareId) {
  const uid = requireUser(user);
  const ref = doc(db, "publicContent", shareId);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) return false;
  if (snapshot.data().ownerId !== uid) throw new Error("Somente o criador pode retirar este conteúdo.");
  await updateDoc(ref, { visibility: "private", updatedAt: serverTimestamp() });
  return true;
}

export async function deleteSharedContent(user, shareId) {
  const uid = requireUser(user);
  const ref = doc(db, "publicContent", shareId);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) return false;
  if (snapshot.data().ownerId !== uid) throw new Error("Somente o criador pode excluir este conteúdo.");
  await deleteDoc(ref);
  return true;
}
