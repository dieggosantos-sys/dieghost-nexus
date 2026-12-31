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


/**
 * Synchronizes campaign-owned maps or tokens. Each visibility is queried
 * separately so Firestore rules can prove that every returned document is readable.
 */
export async function connectCampaignCollection(options = {}) {
  const userId = typeof options.user?.uid === "string" ? options.user.uid.trim() : "";
  const campaignId = typeof options.campaignId === "string" ? options.campaignId.trim() : "";
  const ownerId = typeof options.ownerId === "string" ? options.ownerId.trim() : "";
  const collectionName = options.collectionName;
  const visibilityValues = Array.isArray(options.visibilityValues)
    ? [...new Set(options.visibilityValues.filter(value => typeof value === "string" && value.length <= 40))]
    : [];

  if (!userId || !campaignId || !ownerId) {
    throw new Error("Usuário, campanha e proprietário são obrigatórios para sincronização.");
  }
  if (!["maps", "tokens"].includes(collectionName)) {
    throw new Error("Coleção compartilhada não suportada.");
  }
  if (!visibilityValues.length || visibilityValues.length > 5) {
    throw new Error("Lista de visibilidades inválida.");
  }

  const [{ db, firebaseConfigReady }, firestore] = await Promise.all([
    import("../firebase/config.js"),
    import(`https://www.gstatic.com/firebasejs/${FIRESTORE_VERSION}/firebase-firestore.js`)
  ]);
  if (!firebaseConfigReady) {
    throw new Error("O Firebase ainda precisa ser configurado. Os dados locais foram preservados.");
  }

  const {
    collection, deleteDoc, doc, getDoc, onSnapshot, query,
    serverTimestamp, setDoc, where
  } = firestore;

  const membershipRef = doc(db, "campaigns", campaignId, "members", userId);
  const membershipSnapshot = await getDoc(membershipRef);
  if (!membershipSnapshot.exists() || membershipSnapshot.data().status !== "active") {
    throw new Error("Você não possui acesso ativo a esta campanha.");
  }
  const membership = membershipSnapshot.data();
  const role = membership.role;
  const isManager = ["owner", "gm", "co_gm"].includes(role);
  if (role === "spectator" && collectionName === "maps" &&
      !visibilityValues.every(value => ["campaign", "public"].includes(value))) {
    throw new Error("Espectadores não podem sincronizar conteúdo reservado.");
  }

  const reference = collection(db, collectionName);
  const queries = visibilityValues.map(visibility => query(
    reference,
    where("campaignId", "==", campaignId),
    where("visibility", "==", visibility)
  ));

  const canEditAll = ["owner", "gm", "co_gm"].includes(role);
  const canSyncLocal = record => canEditAll
    || record.createdBy === userId
    || (collectionName === "tokens"
      && Array.isArray(record.controlledBy)
      && record.controlledBy.includes(userId));

  let localRecords = new Map((options.initialRecords || [])
    .filter(record => record?.campaignId === campaignId
      && record?.ownerId === ownerId
      && canSyncLocal(record))
    .map(record => [record.id, clone(record)]));
  let localManagedRecords = new Map(localRecords);

  let remoteByVisibility = new Map(visibilityValues.map(value => [value, new Map()]));
  let lastSynced = new Map();
  const deletedLocally = new Set();
  let initializedQueries = new Set();
  let ready = false;
  let closed = false;
  let writeQueue = Promise.resolve();
  const unsubscribers = [];
  const reportError = error => {
    if (!closed) options.onError?.(error);
  };

  function currentRemoteRecords() {
    const combined = new Map();
    for (const records of remoteByVisibility.values()) {
      for (const [id, record] of records) combined.set(id, record);
    }
    return combined;
  }

  function publish(records) {
    localRecords = new Map(records.map(record => [record.id, clone(record)]));
    localManagedRecords = new Map(
      [...localRecords].filter(([, record]) => canSyncLocal(record))
    );
    options.onRecords?.([...localRecords.values()].map(clone));
  }

  function scheduleSync(records) {
    const next = new Map(records
      .filter(record => record?.campaignId === campaignId
        && record?.ownerId === ownerId
        && canSyncLocal(record)
        && typeof record.id === "string"
        && record.id.length > 0
        && !record.id.includes("/"))
      .map(record => [record.id, clone(record)]));

    writeQueue = writeQueue.then(async () => {
      if (closed || !ready) return;
      const remote = currentRemoteRecords();
      const changed = [...next].filter(([id, record]) =>
        !lastSynced.has(id) || JSON.stringify(record) !== JSON.stringify(lastSynced.get(id))
      );
      const removed = [...lastSynced.keys()].filter(id => !next.has(id));

      for (const [id, record] of changed) {
        if (closed) return;
        const payload = { ...record, updatedAt: serverTimestamp() };
        await setDoc(doc(reference, id), payload);
        lastSynced.set(id, record);
      }
      for (const id of removed) {
        if (closed) return;
        // A record may have become unreadable after its visibility changed.
        // The delete is still checked by the server's campaign permission rules.
        await deleteDoc(doc(reference, id));
        lastSynced.delete(id);
        deletedLocally.delete(id);
        remote.delete(id);
      }
    }).catch(reportError);
    return writeQueue;
  }

  function publishMerged() {
    const remote = currentRemoteRecords();
    const merged = new Map(remote);
    for (const id of deletedLocally) merged.delete(id);

    for (const [id, local] of localManagedRecords) {
      if (deletedLocally.has(id)) continue;
      const server = remote.get(id);
      if (!lastSynced.has(id) ||
          (server && timestampValue(local.updatedAt) > timestampValue(server.updatedAt))) {
        merged.set(id, local);
      } else if (!server && lastSynced.has(id)) {
        localManagedRecords.delete(id);
        lastSynced.delete(id);
      }
    }
    publish([...merged.values()]);
    if (ready) scheduleSync([...merged.values()]);
  }

  for (let index = 0; index < queries.length; index++) {
    const visibility = visibilityValues[index];
    const unsubscribe = onSnapshot(queries[index], snapshot => {
      if (closed) return;
      const records = new Map();
      for (const item of snapshot.docs) {
        const record = clone({ id: item.id, ...item.data() });
        if (record.campaignId === campaignId && record.ownerId === ownerId &&
            record.visibility === visibility) {
          records.set(item.id, record);
        }
      }
      remoteByVisibility.set(visibility, records);
      initializedQueries.add(visibility);
      if (!ready && initializedQueries.size === visibilityValues.length) {
        ready = true;
        const remote = currentRemoteRecords();
        const merged = new Map(remote);
        for (const id of deletedLocally) merged.delete(id);
        for (const [id, local] of localManagedRecords) {
          if (!deletedLocally.has(id) && !remote.has(id)) merged.set(id, local);
        }
        lastSynced = new Map(
          [...remote].filter(([, record]) => canSyncLocal(record))
        );
        publish([...merged.values()]);
        scheduleSync([...merged.values()]);
        options.onReady?.();
      } else if (ready) {
        publishMerged();
      }
    }, reportError);
    unsubscribers.push(unsubscribe);
  }

  return {
    sync(records) {
      const allRecords = new Map((Array.isArray(records) ? records : [])
        .filter(record => record?.campaignId === campaignId
          && record?.ownerId === ownerId
          && typeof record.id === "string"
          && record.id.length > 0
          && !record.id.includes("/"))
        .map(record => [record.id, clone(record)]));
      const nextManaged = new Map(
        [...allRecords].filter(([, record]) => canSyncLocal(record))
      );
      for (const id of localManagedRecords.keys()) {
        if (!nextManaged.has(id)) deletedLocally.add(id);
      }
      localRecords = allRecords;
      localManagedRecords = nextManaged;
      if (!ready || closed) return Promise.resolve();
      const merged = new Map(currentRemoteRecords());
      for (const [id, record] of nextManaged) merged.set(id, record);
      for (const id of deletedLocally) merged.delete(id);
      return scheduleSync([...merged.values()]);
    },
    async flush() {
      await writeQueue;
    },
    getState() {
      return {
        ready,
        closed,
        campaignId,
        collectionName,
        role,
        localCount: localRecords.size,
        remoteCount: currentRemoteRecords().size
      };
    },
    close() {
      if (closed) return;
      closed = true;
      for (const unsubscribe of unsubscribers) unsubscribe?.();
    }
  };
}
