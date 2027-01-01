import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

import { db } from "../firebase/config.js";

/**
 * DieGhost Nexus — camada de dados
 * Todos os registros ficam isolados por UID:
 * users/{uid}/{collection}/{documentId}
 *
 * Esta camada não cria regras de segurança. As regras definitivas
 * do Firestore serão configuradas na etapa final do Firebase.
 */

const ALLOWED_COLLECTIONS = new Set([
  "campaigns",
  "characters",
  "systems",
  "rules",
  "automation",
  "dice",
  "maps",
  "tokens",
  "library",
  "sessions",
  "notes",
  "settings",
  "activity"
]);

function validateUser(user) {
  const uid = typeof user === "string" ? user : user?.uid;
  if (!uid || typeof uid !== "string") {
    throw new Error("É necessário estar autenticado para acessar seus dados.");
  }
  return uid;
}

function validateCollection(name) {
  if (!ALLOWED_COLLECTIONS.has(name)) {
    throw new Error(`Coleção não permitida: ${name}`);
  }
  return name;
}

function collectionRef(uid, name) {
  return collection(db, "users", validateUser(uid), validateCollection(name));
}

function documentRef(uid, name, id) {
  if (!id || typeof id !== "string") {
    throw new Error("Identificador de registro inválido.");
  }
  return doc(collectionRef(uid, name), id);
}

function cleanPayload(payload = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Os dados enviados precisam ser um objeto.");
  }
  const result = { ...payload };
  delete result.id;
  delete result.uid;
  delete result.createdAt;
  delete result.updatedAt;
  return result;
}

export async function createRecord(user, name, payload) {
  const data = cleanPayload(payload);
  const ref = await addDoc(collectionRef(user, name), {
    ...data,
    ownerId: validateUser(user),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return ref.id;
}

export async function saveRecord(user, name, id, payload) {
  const data = cleanPayload(payload);
  await setDoc(documentRef(user, name, id), {
    ...data,
    ownerId: validateUser(user),
    updatedAt: serverTimestamp()
  }, { merge: true });
  return id;
}

export async function updateRecord(user, name, id, changes) {
  const data = cleanPayload(changes);
  await updateDoc(documentRef(user, name, id), {
    ...data,
    updatedAt: serverTimestamp()
  });
  return id;
}

export async function getRecord(user, name, id) {
  const snapshot = await getDoc(documentRef(user, name, id));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

export async function listRecords(user, name, options = {}) {
  const uid = validateUser(user);
  const constraints = [];

  if (options.campaignId) {
    constraints.push(where("campaignId", "==", options.campaignId));
  }
  if (options.orderBy !== false) {
    constraints.push(orderBy(options.orderBy || "updatedAt", "desc"));
  }

  const ref = collectionRef(uid, name);
  const request = constraints.length ? query(ref, ...constraints) : ref;
  const snapshot = await getDocs(request);

  return snapshot.docs.map(item => ({
    id: item.id,
    ...item.data()
  }));
}

export async function deleteRecord(user, name, id) {
  await deleteDoc(documentRef(user, name, id));
  return true;
}

export async function recordActivity(user, action, details = {}) {
  return createRecord(user, "activity", {
    action: String(action || "activity").slice(0, 80),
    details: cleanPayload(details),
    occurredAt: serverTimestamp()
  });
}

export async function getUserSettings(user) {
  const uid = validateUser(user);
  const ref = doc(db, "users", uid, "settings", "preferences");
  const snapshot = await getDoc(ref);
  return snapshot.exists() ? snapshot.data() : {};
}

export async function saveUserSettings(user, settings) {
  const uid = validateUser(user);
  const ref = doc(db, "users", uid, "settings", "preferences");
  await setDoc(ref, {
    ...cleanPayload(settings),
    ownerId: uid,
    updatedAt: serverTimestamp()
  }, { merge: true });
  return true;
}
