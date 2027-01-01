import { db, firebaseConfigReady } from "../firebase/config.js";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  ensureOwnerMembership,
  listCampaignsForUser
} from "./campaign-firestore.js";

const NETWORK_COLLECTIONS = new Set([
  "factionNetworks",
  "relationshipNetworks"
]);
const MANAGER_ROLES = new Set(["owner", "gm", "co_gm"]);
const MAX_PAYLOAD_BYTES = 900 * 1024;

function requireId(value, field) {
  if (typeof value !== "string" || !value.trim() ||
      value.trim().length > 128 || /[/.#?\[\]]/.test(value.trim())) {
    throw new TypeError(`${field} inválido.`);
  }
  return value.trim();
}

function requireCollection(value) {
  if (!NETWORK_COLLECTIONS.has(value)) {
    throw new TypeError("Coleção de campanha não permitida.");
  }
  return value;
}

function sanitizePayload(value) {
  const serialized = JSON.stringify(value);
  if (typeof serialized !== "string" || serialized.length > MAX_PAYLOAD_BYTES) {
    throw new RangeError("O conteúdo ultrapassa o limite de 900 KB.");
  }
  const parsed = JSON.parse(serialized);
  const visit = (item, depth = 0) => {
    if (depth > 12) throw new RangeError("O conteúdo é profundo demais.");
    if (item === null || ["string", "number", "boolean"].includes(typeof item)) {
      if (typeof item === "number" && !Number.isFinite(item)) {
        throw new TypeError("O conteúdo contém um número inválido.");
      }
      return item;
    }
    if (Array.isArray(item)) return item.map(child => visit(child, depth + 1));
    if (!item || typeof item !== "object") throw new TypeError("O conteúdo não é JSON válido.");
    const output = {};
    for (const [key, child] of Object.entries(item)) {
      if (["__proto__", "prototype", "constructor"].includes(key)) {
        throw new TypeError("O conteúdo contém uma chave insegura.");
      }
      output[key] = visit(child, depth + 1);
    }
    return output;
  };
  return visit(parsed);
}

export async function listCampaignNetworkWorkspaces(user) {
  if (!firebaseConfigReady) {
    throw new Error("Configure o Firebase para abrir as redes de campanha.");
  }
  if (!user?.uid) throw new Error("Entre na sua conta.");
  let campaigns = await listCampaignsForUser(user.uid);
  for (const item of campaigns.filter(row => row.ownerId === user.uid)) {
    await ensureOwnerMembership(item.id, user.uid);
  }
  campaigns = await listCampaignsForUser(user.uid);
  return campaigns;
}

export async function loadCampaignNetwork({
  user,
  campaignId,
  collectionName
} = {}) {
  if (!firebaseConfigReady) throw new Error("Configure o Firebase para abrir esta rede.");
  const id = requireId(campaignId, "Campanha");
  const name = requireCollection(collectionName);
  const campaigns = await listCampaignsForUser(user?.uid);
  const campaign = campaigns.find(item => item.id === id);
  if (!campaign) throw new Error("Você não possui acesso a esta campanha.");
  const snapshot = await getDoc(doc(db, name, id));
  if (!snapshot.exists()) return { campaign, document: null, payload: null };
  const data = snapshot.data();
  if (data.campaignId !== id || data.ownerId !== campaign.ownerId) {
    throw new Error("O registro desta campanha possui metadados incompatíveis.");
  }
  if (data.visibility !== "campaign" &&
      !MANAGER_ROLES.has(campaign.membershipRole)) {
    throw new Error("Este conteúdo está restrito à equipe de mestres.");
  }
  return {
    campaign,
    document: data,
    payload: sanitizePayload(data.payload)
  };
}

export async function saveCampaignNetwork({
  user,
  campaign,
  collectionName,
  payload
} = {}) {
  if (!firebaseConfigReady) throw new Error("Configure o Firebase para salvar esta rede.");
  const name = requireCollection(collectionName);
  const campaignId = requireId(campaign?.id, "Campanha");
  if (!user?.uid) throw new Error("Entre na sua conta.");
  if (!MANAGER_ROLES.has(campaign?.membershipRole)) {
    throw new Error("Somente proprietário, mestre ou co-mestre podem alterar esta rede.");
  }
  const safePayload = sanitizePayload(payload);
  const target = doc(db, name, campaignId);
  const existing = await getDoc(target);
  if (existing.exists()) {
    const previous = existing.data();
    if (previous.campaignId !== campaignId || previous.ownerId !== campaign.ownerId) {
      throw new Error("O registro atual não pertence a esta campanha.");
    }
    await setDoc(target, {
      campaignId,
      ownerId: campaign.ownerId,
      createdBy: previous.createdBy,
      visibility: previous.visibility === "gm" ? "gm" : "campaign",
      payload: safePayload,
      createdAt: previous.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } else {
    await setDoc(target, {
      campaignId,
      ownerId: campaign.ownerId,
      createdBy: user.uid,
      visibility: "campaign",
      payload: safePayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  }
  return safePayload;
}

export const CampaignNetworkStorage = Object.freeze({
  collections: [...NETWORK_COLLECTIONS],
  managerRoles: [...MANAGER_ROLES],
  sanitizePayload
});
