/**
 * DieGhost Nexus — local collection persistence
 *
 * Temporary browser persistence for modules that will later sync through
 * Cloud Firestore. Keys are scoped by authenticated user to avoid mixing
 * data between accounts on the same browser.
 */

const PREFIX = "dieghost-nexus:v1:";
const MAX_BYTES = 4_500_000;

function storageAvailable() {
  try {
    return typeof globalThis.localStorage !== "undefined";
  } catch {
    return false;
  }
}

export function loadLocalCollection(collectionKey) {
  if (typeof collectionKey !== "string" || !collectionKey.trim()) return [];
  if (!storageAvailable()) return [];

  try {
    const raw = globalThis.localStorage.getItem(PREFIX + collectionKey);
    if (!raw) return [];
    if (raw.length > MAX_BYTES) {
      console.warn("DieGhost Nexus: coleção local excede o limite de leitura.");
      return [];
    }

    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("DieGhost Nexus: falha ao ler dados locais.", error);
    return [];
  }
}

export function saveLocalCollection(collectionKey, records) {
  if (typeof collectionKey !== "string" || !collectionKey.trim()) {
    return { saved: false, reason: "invalid-key" };
  }
  if (!Array.isArray(records)) {
    return { saved: false, reason: "invalid-records" };
  }
  if (!storageAvailable()) {
    return { saved: false, reason: "storage-unavailable" };
  }

  try {
    const serialized = JSON.stringify(records);
    if (serialized.length > MAX_BYTES) {
      return { saved: false, reason: "quota-guard" };
    }

    globalThis.localStorage.setItem(PREFIX + collectionKey, serialized);
    return { saved: true };
  } catch (error) {
    console.error("DieGhost Nexus: falha ao salvar dados locais.", error);
    return { saved: false, reason: "storage-error", error };
  }
}

export function removeLocalCollection(collectionKey) {
  if (typeof collectionKey !== "string" || !collectionKey.trim()) return false;
  if (!storageAvailable()) return false;

  try {
    globalThis.localStorage.removeItem(PREFIX + collectionKey);
    return true;
  } catch {
    return false;
  }
}
