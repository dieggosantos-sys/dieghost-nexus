/**
 * Local-first Firestore synchronizer for owner-scoped collections.
 * Kept in a separately loaded module so the pure engines remain testable in Node.
 */
const FIRESTORE_VERSION = "13.5.1";

function clone(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]));
  }
  return value;
}

function validRecord(record, userId) {
  return record && typeof record === "object" &&
    typeof record.id === "string" && record.id.length > 0 &&
    record.id.length <= 128 && !record.id.includes("/") &&
    record.ownerId === userId;
}

function timestampValue(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function mapById(records, userId) {
  return new Map((Array.isArray(records) ? records : [])
    .filter(record => validRecord(record, userId))
    .map(record => [record.id, clone(record)]));
}

function mergeInitialRecords(localRecords, remoteRecords, userId) {
  const merged = mapById(localRecords, userId);
  for (const [id, remote] of mapById(remoteRecords, userId)) {
    const local = merged.get(id);
    if (!local || timestampValue(remote.updatedAt) >= timestampValue(local.updatedAt)) {
      merged.set(id, remote);
    }
  }
  return [...merged.values()];
}

export async function connectFirestoreCollection(options = {}) {
  const userId = typeof options.user?.uid === "string" ? options.user.uid.trim() : "";
  const collectionName = options.collectionName;
  if (!userId || userId.length > 128) throw new Error("Usuário inválido para sincronização.");
  if (!["maps", "tokens"].includes(collectionName)) throw new Error("Coleção não suportada para sincronização.");

  const [{ db, firebaseConfigReady }, firestore] = await Promise.all([
    import("../firebase/config.js"),
    import(`https://www.gstatic.com/firebasejs/${FIRESTORE_VERSION}/firebase-firestore.js`)
  ]);
  if (!firebaseConfigReady) {
    throw new Error("O Firebase ainda precisa ser configurado. Os dados continuam salvos localmente.");
  }
  const { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where } = firestore;
  const reference = collection(db, collectionName);
  const remoteQuery = query(
    reference,
    where("ownerId", "==", userId),
    where("campaignId", "==", null)
  );

  let latestLocal = mapById(options.initialRecords || [], userId);
  let lastSynced = new Map();
  let remoteRecords = new Map();
  const deletedLocally = new Set();
  let ready = false;
  let closed = false;
  let writeQueue = Promise.resolve();
  let unsubscribe = () => {};

  const reportError = error => {
    if (!closed) options.onError?.(error);
  };

  function publish(records) {
    latestLocal = mapById(records, userId);
    options.onRecords?.([...latestLocal.values()].map(clone));
  }

  function applySnapshot(snapshot) {
    const incoming = new Map();
    for (const item of snapshot.docs) {
      const record = clone({ id: item.id, ...item.data() });
      if (validRecord(record, userId)) incoming.set(item.id, record);
    }
    remoteRecords = incoming;

    if (!ready) {
      const merged = mapById(
        mergeInitialRecords([...latestLocal.values()], [...incoming.values()], userId),
        userId
      );
      for (const id of deletedLocally) merged.delete(id);
      const remoteBaseline = new Map(incoming);
      publish([...merged.values()]);
      lastSynced = remoteBaseline;
      ready = true;
      scheduleSync([...merged.values()]);
      options.onReady?.();
      return;
    }

    const localPending = [...latestLocal.values()].filter(record => {
      const previous = lastSynced.get(record.id);
      return !previous || JSON.stringify(record) !== JSON.stringify(previous);
    });
    const merged = new Map(incoming);
    for (const id of deletedLocally) merged.delete(id);
    for (const record of localPending) {
      const remote = merged.get(record.id);
      if (!remote || timestampValue(record.updatedAt) > timestampValue(remote.updatedAt)) {
        merged.set(record.id, record);
      }
    }
    publish([...merged.values()]);
    lastSynced = new Map(incoming);
    if (localPending.length || deletedLocally.size) scheduleSync([...merged.values()]);
  }

  function scheduleSync(records) {
    const next = mapById(records, userId);
    writeQueue = writeQueue.then(async () => {
      if (closed || !ready) return;
      const changed = [];
      for (const [id, record] of next) {
        const previous = lastSynced.get(id);
        if (!previous || JSON.stringify(record) !== JSON.stringify(previous)) {
          changed.push([id, record]);
        }
      }
      const removed = [...lastSynced.keys()].filter(id => !next.has(id));

      for (const [id, record] of changed) {
        if (closed) return;
        const payload = {
          ...record,
          ownerId: userId,
          updatedAt: serverTimestamp()
        };
        await setDoc(doc(reference, id), payload);
        lastSynced.set(id, record);
      }
      for (const id of removed) {
        if (closed) return;
        await deleteDoc(doc(reference, id));
        lastSynced.delete(id);
        remoteRecords.delete(id);
        deletedLocally.delete(id);
      }
    }).catch(reportError);
    return writeQueue;
  }

  unsubscribe = onSnapshot(remoteQuery, applySnapshot, reportError);

  return {
    sync(records) {
      const next = mapById(records, userId);
      for (const id of latestLocal.keys()) {
        if (!next.has(id)) deletedLocally.add(id);
      }
      latestLocal = next;
      if (!ready || closed) return Promise.resolve();
      return scheduleSync([...latestLocal.values()]);
    },
    async flush() {
      await writeQueue;
    },
    getState() {
      return {
        ready,
        closed,
        localCount: latestLocal.size,
        remoteCount: remoteRecords.size
      };
    },
    close() {
      if (closed) return;
      closed = true;
      unsubscribe?.();
    }
  };
}

export const FirestoreCollectionSync = Object.freeze({
  mergeInitialRecords,
  timestampValue
});
