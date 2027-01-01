import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  query,
  where,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  getFunctions,
  httpsCallable
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";

import { app, db, CLOUD_FUNCTIONS_ENABLED } from "../firebase/config.js";
import {
  createMembership,
  normalizeMembership,
  canManageMembers,
  canAssignRole,
  updateMembershipRole,
  setMembershipStatus,
  removeMembership
} from "./membership.js";
import {
  createInvitation,
  validateInvitation,
  consumeInvitation,
  revokeInvitation,
  hashInvitationToken
} from "./invitations.js";

const CAMPAIGNS = "campaigns";
const cloudFunctions = CLOUD_FUNCTIONS_ENABLED ? getFunctions(app, "us-central1") : null;
const acceptInvitationCallable = cloudFunctions ? httpsCallable(cloudFunctions, "acceptCampaignInvitation") : null;
const cleanId = value => {
  if (typeof value !== "string") throw new TypeError("Identificador inválido.");
  const result = value.trim();
  if (!result || result.length > 128 || /[/.#?\[\]]/.test(result)) {
    throw new TypeError("Identificador inválido.");
  }
  return result;
};
const memberRef = (campaignId, userId) =>
  doc(db, CAMPAIGNS, cleanId(campaignId), "members", cleanId(userId));
const participantRef = (campaignId, userId) =>
  doc(db, CAMPAIGNS, cleanId(campaignId), "participants", cleanId(userId));
const campaignRef = campaignId => doc(db, CAMPAIGNS, cleanId(campaignId));

function participantRecord(membership) {
  return {
    campaignId: membership.campaignId,
    userId: membership.userId,
    role: membership.role,
    status: membership.status,
    updatedAt: serverTimestamp()
  };
}
const invitationCollection = campaignId =>
  collection(db, CAMPAIGNS, cleanId(campaignId), "invitations");
const invitationRef = (campaignId, invitationId) =>
  doc(db, CAMPAIGNS, cleanId(campaignId), "invitations", cleanId(invitationId));

function requireSnapshot(snapshot, message) {
  if (!snapshot.exists()) throw new Error(message);
  return snapshot.data();
}

function normalizeStoredMember(data, campaignId, userId) {
  return normalizeMembership({
    ...data,
    campaignId,
    userId
  }, { campaignId, userId });
}

async function readActor(transaction, campaignId, actorId) {
  const [campaignSnapshot, actorSnapshot] = await Promise.all([
    transaction.get(campaignRef(campaignId)),
    transaction.get(memberRef(campaignId, actorId))
  ]);
  const campaign = requireSnapshot(campaignSnapshot, "Campanha não encontrada.");
  if (campaign.status === "archived") throw new Error("Esta campanha está arquivada.");
  if (!actorSnapshot.exists()) throw new Error("Você não participa desta campanha.");
  const actor = normalizeStoredMember(actorSnapshot.data(), campaignId, actorId);
  if (actor.status !== "active") throw new Error("Sua participação nesta campanha está suspensa.");
  return { campaign, actor };
}

function assertCanManage(actor) {
  if (!canManageMembers([actor], actor.userId)) {
    throw new Error("Você não tem permissão para gerenciar membros.");
  }
}

export async function createCampaignWithOwner(data, user) {
  const userId = cleanId(user?.uid);
  if (!data || typeof data !== "object") throw new TypeError("Dados da campanha inválidos.");
  const campaignDocument = {
    name: String(data.name || "").trim(),
    genre: String(data.genre || "").trim(),
    theme: String(data.theme || "").trim(),
    system: String(data.system || "").trim(),
    visibility: ["private", "public", "invite"].includes(data.visibility)
      ? data.visibility : "private",
    description: String(data.description || "").trim(),
    ownerId: userId,
    status: "active",
    schemaVersion: 2,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  if (campaignDocument.name.length < 3 || campaignDocument.name.length > 70) {
    throw new Error("O nome da campanha deve ter entre 3 e 70 caracteres.");
  }
  if (campaignDocument.description.length > 1500 ||
      campaignDocument.theme.length > 100 ||
      campaignDocument.system.length > 100 ||
      campaignDocument.genre.length > 80) {
    throw new Error("Um dos campos da campanha ultrapassou o limite permitido.");
  }
  if (!campaignDocument.genre) throw new Error("Selecione o gênero da campanha.");

  const newCampaignRef = doc(collection(db, CAMPAIGNS));
  const ownerMembership = createMembership({
    campaignId: newCampaignRef.id,
    userId,
    role: "owner"
  });
  const batch = writeBatch(db);
  batch.set(newCampaignRef, campaignDocument);
  batch.set(memberRef(newCampaignRef.id, userId), {
    ...ownerMembership,
    ownerId: userId,
    createdBy: userId
  });
  batch.set(participantRef(newCampaignRef.id, userId), participantRecord(ownerMembership));
  await batch.commit();
  return { id: newCampaignRef.id, ...campaignDocument };
}

export async function ensureOwnerMembership(campaignId, userId) {
  campaignId = cleanId(campaignId);
  userId = cleanId(userId);
  await runTransaction(db, async transaction => {
    const campaignSnapshot = await transaction.get(campaignRef(campaignId));
    const campaign = requireSnapshot(campaignSnapshot, "Campanha não encontrada.");
    if (campaign.ownerId !== userId) return;
    const ownerRef = memberRef(campaignId, userId);
    const directoryRef = participantRef(campaignId, userId);
    const [ownerSnapshot, directorySnapshot] = await Promise.all([
      transaction.get(ownerRef),
      transaction.get(directoryRef)
    ]);
    const membership = ownerSnapshot.exists()
      ? normalizeStoredMember(ownerSnapshot.data(), campaignId, userId)
      : createMembership({ campaignId, userId, role: "owner" });
    if (!ownerSnapshot.exists()) {
      transaction.set(ownerRef, {
        ...membership,
        ownerId: userId,
        createdBy: userId
      });
    }
    if (!directorySnapshot.exists()) {
      transaction.set(directoryRef, participantRecord(membership));
    }
  });
}

export async function listCampaignMembers(campaignId, actorId) {
  campaignId = cleanId(campaignId);
  actorId = cleanId(actorId);
  await ensureOwnerMembership(campaignId, actorId);
  const campaignSnapshot = await getDoc(campaignRef(campaignId));
  const campaign = requireSnapshot(campaignSnapshot, "Campanha não encontrada.");
  const actorSnapshot = await getDoc(memberRef(campaignId, actorId));
  if (!actorSnapshot.exists()) throw new Error("Você não participa desta campanha.");
  const actor = normalizeStoredMember(actorSnapshot.data(), campaignId, actorId);
  if (actor.status !== "active") throw new Error("Sua participação nesta campanha está suspensa.");
  assertCanManage(actor);
  const snapshot = await getDocs(collection(db, CAMPAIGNS, campaignId, "members"));
  const memberRows = snapshot.docs.map(item => normalizeStoredMember(
    item.data(), campaignId, item.id
  ));
  // Backfill the minimal participant directory for campaigns created before schema v2.
  for (let offset = 0; offset < memberRows.length; offset += 400) {
    const batch = writeBatch(db);
    for (const member of memberRows.slice(offset, offset + 400)) {
      batch.set(participantRef(campaignId, member.userId), participantRecord(member));
    }
    await batch.commit();
  }
  return memberRows.sort((a, b) => {
    const order = { owner: 0, gm: 1, co_gm: 2, player: 3, spectator: 4 };
    return order[a.role] - order[b.role] || a.userId.localeCompare(b.userId);
  });
}

export async function listCampaignParticipants(campaignId, userId) {
  campaignId = cleanId(campaignId);
  userId = cleanId(userId);
  const [campaignSnapshot, actorSnapshot] = await Promise.all([
    getDoc(campaignRef(campaignId)),
    getDoc(memberRef(campaignId, userId))
  ]);
  const campaign = requireSnapshot(campaignSnapshot, "Campanha não encontrada.");
  if (campaign.status === "archived") throw new Error("Esta campanha está arquivada.");
  if (!actorSnapshot.exists()) throw new Error("Você não participa desta campanha.");
  const actor = normalizeStoredMember(actorSnapshot.data(), campaignId, userId);
  if (actor.status !== "active") throw new Error("Sua participação nesta campanha está suspensa.");
  const snapshot = await getDocs(collection(db, CAMPAIGNS, campaignId, "participants"));
  return snapshot.docs
    .map(item => ({ userId: item.id, ...item.data() }))
    .filter(member => member.status === "active")
    .map(member => ({
      userId: member.userId,
      role: member.role,
      isSelf: member.userId === userId
    }))
    .sort((a, b) => {
      const order = { owner: 0, gm: 1, co_gm: 2, player: 3, spectator: 4 };
      return order[a.role] - order[b.role] || a.userId.localeCompare(b.userId);
    });
}

export async function changeCampaignMemberRole(campaignId, actorId, targetId, role) {
  campaignId = cleanId(campaignId);
  actorId = cleanId(actorId);
  targetId = cleanId(targetId);
  await runTransaction(db, async transaction => {
    const { actor } = await readActor(transaction, campaignId, actorId);
    const targetSnapshot = await transaction.get(memberRef(campaignId, targetId));
    if (!targetSnapshot.exists()) throw new Error("Membro não encontrado.");
    const target = normalizeStoredMember(targetSnapshot.data(), campaignId, targetId);
    const updated = updateMembershipRole([actor, target], actorId, targetId, role);
    const next = updated.find(item => item.userId === targetId);
    transaction.update(memberRef(campaignId, targetId), {
      role: next.role,
      overrides: next.overrides,
      updatedAt: serverTimestamp()
    });
    transaction.set(participantRef(campaignId, targetId), participantRecord(next));
  });
}

export async function changeCampaignMemberStatus(campaignId, actorId, targetId, status) {
  campaignId = cleanId(campaignId);
  actorId = cleanId(actorId);
  targetId = cleanId(targetId);
  await runTransaction(db, async transaction => {
    const { actor } = await readActor(transaction, campaignId, actorId);
    const targetSnapshot = await transaction.get(memberRef(campaignId, targetId));
    if (!targetSnapshot.exists()) throw new Error("Membro não encontrado.");
    const target = normalizeStoredMember(targetSnapshot.data(), campaignId, targetId);
    const updated = setMembershipStatus([actor, target], actorId, targetId, status);
    const next = updated.find(item => item.userId === targetId);
    transaction.update(memberRef(campaignId, targetId), {
      status: next.status,
      updatedAt: serverTimestamp()
    });
    transaction.set(participantRef(campaignId, targetId), participantRecord(next));
  });
}

export async function removeCampaignMember(campaignId, actorId, targetId) {
  campaignId = cleanId(campaignId);
  actorId = cleanId(actorId);
  targetId = cleanId(targetId);
  await runTransaction(db, async transaction => {
    const { actor } = await readActor(transaction, campaignId, actorId);
    const targetSnapshot = await transaction.get(memberRef(campaignId, targetId));
    if (!targetSnapshot.exists()) throw new Error("Membro não encontrado.");
    const target = normalizeStoredMember(targetSnapshot.data(), campaignId, targetId);
    removeMembership([actor, target], actorId, targetId);
    transaction.delete(memberRef(campaignId, targetId));
    transaction.delete(participantRef(campaignId, targetId));
  });
}

export async function createCampaignInvitation(options) {
  const campaignId = cleanId(options?.campaignId);
  const actorId = cleanId(options?.actorId);
  const role = options?.role || "player";
  const maxUses = Number(options?.maxUses ?? 1);
  const ttlDays = Number(options?.ttlDays ?? 7);
  if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > 90) {
    throw new RangeError("A validade deve estar entre 1 e 90 dias.");
  }
  const now = Date.now();
  const { invitation, token } = await createInvitation({
    campaignId,
    createdBy: actorId,
    role,
    maxUses,
    expiresAt: now + ttlDays * 24 * 60 * 60 * 1000
  }, { now });
  const ref = doc(invitationCollection(campaignId));
  await runTransaction(db, async transaction => {
    const { campaign, actor } = await readActor(transaction, campaignId, actorId);
    assertCanManage(actor);
    if (!canAssignRole([actor], actorId, role)) {
      throw new Error("Seu cargo não pode conceder esse papel.");
    }
    transaction.set(ref, {
      ...invitation,
      ownerId: campaign.ownerId,
      invitationId: ref.id
    });
  });
  return { invitationId: ref.id, campaignId, role, token, expiresAt: invitation.expiresAt };
}

export async function listCampaignInvitations(campaignId, actorId) {
  campaignId = cleanId(campaignId);
  actorId = cleanId(actorId);
  const actorSnapshot = await getDoc(memberRef(campaignId, actorId));
  if (!actorSnapshot.exists()) throw new Error("Você não participa desta campanha.");
  const actor = normalizeStoredMember(actorSnapshot.data(), campaignId, actorId);
  if (actor.status !== "active") throw new Error("Sua participação nesta campanha está suspensa.");
  assertCanManage(actor);
  const snapshot = await getDocs(invitationCollection(campaignId));
  return snapshot.docs.map(item => {
    const { tokenHash, ownerId, ...safeInvitation } = item.data();
    return { id: item.id, ...safeInvitation };
  }).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
}

export async function revokeCampaignInvitation(campaignId, actorId, id) {
  campaignId = cleanId(campaignId);
  actorId = cleanId(actorId);
  id = cleanId(id);
  await runTransaction(db, async transaction => {
    const { actor } = await readActor(transaction, campaignId, actorId);
    assertCanManage(actor);
    const ref = invitationRef(campaignId, id);
    const snapshot = await transaction.get(ref);
    const invitation = requireSnapshot(snapshot, "Convite não encontrado.");
    const next = revokeInvitation(invitation, actorId, {
      isOwner: actor.role === "owner"
    });
    transaction.update(ref, {
      status: next.status,
      revokedAt: next.revokedAt,
      updatedAt: serverTimestamp()
    });
  });
}

export async function acceptCampaignInvitation(options) {
  const campaignId = cleanId(options?.campaignId);
  const invitationId = cleanId(options?.invitationId);
  const userId = cleanId(options?.userId);
  const token = options?.token;
  if (!acceptInvitationCallable) throw new Error("Aceitar convites exige Cloud Functions e está desativado no plano gratuito.");
  if (typeof token !== "string" || token.length !== 64) {
    throw new TypeError("Token de convite inválido.");
  }
  const response = await acceptInvitationCallable({
    campaignId,
    invitationId,
    token
  });
  return {
    campaignId: response.data.campaignId,
    role: response.data.role,
    userId
  };
}

export async function listCampaignsForUser(userId) {
  userId = cleanId(userId);
  const [ownedSnapshot, membershipSnapshot] = await Promise.all([
    getDocs(query(collection(db, CAMPAIGNS), where("ownerId", "==", userId))),
    getDocs(query(
      collectionGroup(db, "members"),
      where("userId", "==", userId),
      where("status", "==", "active")
    ))
  ]);
  const campaigns = new Map();
  for (const item of ownedSnapshot.docs) {
    const data = item.data();
    if (data.status !== "archived") {
      campaigns.set(item.id, { id: item.id, ...data, membershipRole: "owner" });
    }
  }
  const campaignIds = new Set();
  for (const item of membershipSnapshot.docs) {
    const member = item.data();
    if (member.status !== "active" || !["owner", "gm", "co_gm", "player", "spectator"].includes(member.role)) continue;
    const parent = item.ref.parent.parent;
    if (parent?.id) campaignIds.add(parent.id);
  }
  for (const id of campaignIds) {
    if (campaigns.has(id)) continue;
    const [campaignSnapshot, membership] = await Promise.all([
      getDoc(campaignRef(id)),
      getDoc(memberRef(id, userId))
    ]);
    if (!campaignSnapshot.exists() || !membership.exists()) continue;
    const data = campaignSnapshot.data();
    const member = normalizeStoredMember(membership.data(), id, userId);
    if (data.status === "archived" || member.status !== "active") continue;
    campaigns.set(id, {
      id,
      ...data,
      membershipRole: member.role
    });
  }
  return [...campaigns.values()].sort((a, b) => {
    const dateValue = value => value?.toMillis?.() ?? Number(value || 0);
    return dateValue(b.createdAt) - dateValue(a.createdAt);
  });
}

export async function archiveCampaign(campaignId, ownerId) {
  campaignId = cleanId(campaignId);
  ownerId = cleanId(ownerId);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(campaignRef(campaignId));
    const campaign = requireSnapshot(snapshot, "Campanha não encontrada.");
    if (campaign.ownerId !== ownerId) {
      throw new Error("Somente o proprietário pode arquivar a campanha.");
    }
    if (campaign.status === "archived") return;
    transaction.update(campaignRef(campaignId), {
      status: "archived",
      archivedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });
}

export async function updateCampaignForOwner(campaignId, ownerId, changes) {
  campaignId = cleanId(campaignId);
  ownerId = cleanId(ownerId);
  const allowed = ["name", "genre", "theme", "system", "visibility", "description"];
  const payload = {};
  for (const key of allowed) {
    if (Object.hasOwn(changes || {}, key)) payload[key] = changes[key];
  }
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(campaignRef(campaignId));
    const campaign = requireSnapshot(snapshot, "Campanha não encontrada.");
    if (campaign.ownerId !== ownerId) throw new Error("Somente o proprietário pode editar a campanha.");
    if (campaign.status === "archived") throw new Error("Campanhas arquivadas não podem ser editadas.");
    transaction.update(campaignRef(campaignId), {
      ...payload,
      updatedAt: serverTimestamp()
    });
  });
}
