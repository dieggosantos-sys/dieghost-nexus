/**
 * DieGhost Nexus — Campaign invitation engine.
 * Stores only token hashes. Acceptance must be committed in a Firestore
 * transaction with membership creation and invite-use increment.
 */
const ROLES = Object.freeze(["gm", "co_gm", "player", "spectator"]);
const MAX_USES = 1000;
const MAX_TTL_MS = 90 * 24 * 60 * 60 * 1000;

const clean = (value, max = 128) => {
  if (typeof value !== "string") return "";
  const result = value.trim();
  return result.length > 0 && result.length <= max ? result : "";
};

function getCrypto() {
  const api = globalThis.crypto;
  if (!api?.getRandomValues || !api?.subtle) {
    throw new Error("Este ambiente não oferece criptografia segura.");
  }
  return api;
}

function bytesToHex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

export async function hashInvitationToken(token) {
  if (typeof token !== "string" || token.length < 32 || token.length > 256) {
    throw new TypeError("Token de convite inválido.");
  }
  const bytes = new TextEncoder().encode(token);
  const digest = await getCrypto().subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest));
}

function createSecureToken() {
  const bytes = new Uint8Array(32);
  getCrypto().getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function createInvitation(data = {}, options = {}) {
  const campaignId = clean(data.campaignId);
  const createdBy = clean(data.createdBy);
  const role = data.role ?? "player";
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const maxUses = Number.isInteger(data.maxUses) ? data.maxUses : 1;
  const expiresAt = Number.isFinite(data.expiresAt)
    ? data.expiresAt : now + 7 * 24 * 60 * 60 * 1000;
  if (!campaignId || !createdBy) throw new TypeError("Campanha e criador são obrigatórios.");
  if (!ROLES.includes(role)) throw new TypeError("Cargo de convite inválido.");
  if (maxUses < 1 || maxUses > MAX_USES) throw new RangeError("Quantidade de usos inválida.");
  if (expiresAt <= now || expiresAt > now + MAX_TTL_MS) {
    throw new RangeError("A validade do convite deve estar entre agora e 90 dias.");
  }
  const token = createSecureToken();
  const invitation = {
    campaignId, createdBy, role,
    tokenHash: await hashInvitationToken(token),
    status: "active",
    uses: 0,
    maxUses,
    createdAt: now,
    expiresAt,
    revokedAt: null
  };
  return { invitation, token };
}

export async function validateInvitation(invitation, token, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  if (!invitation || invitation.status !== "active") return { valid: false, reason: "inactive" };
  if (!ROLES.includes(invitation.role)) return { valid: false, reason: "invalid_role" };
  if (!clean(invitation.campaignId) || !clean(invitation.createdBy)) return { valid: false, reason: "invalid_record" };
  if (!Number.isInteger(invitation.maxUses) || invitation.maxUses < 1 || invitation.maxUses > MAX_USES) {
    return { valid: false, reason: "invalid_limit" };
  }
  if (!Number.isInteger(invitation.uses) || invitation.uses < 0 || invitation.uses >= invitation.maxUses) {
    return { valid: false, reason: "exhausted" };
  }
  if (!Number.isFinite(invitation.expiresAt) || invitation.expiresAt <= now) {
    return { valid: false, reason: "expired" };
  }
  let suppliedHash;
  try {
    suppliedHash = await hashInvitationToken(token);
  } catch {
    return { valid: false, reason: "invalid_token" };
  }
  if (suppliedHash !== invitation.tokenHash) return { valid: false, reason: "invalid_token" };
  return { valid: true, campaignId: invitation.campaignId, role: invitation.role };
}

export async function consumeInvitation(invitation, token, options = {}) {
  const result = await validateInvitation(invitation, token, options);
  if (!result.valid) throw new Error("Convite inválido, expirado, revogado ou esgotado.");
  return {
    ...structuredClone(invitation),
    uses: invitation.uses + 1,
    status: invitation.uses + 1 >= invitation.maxUses ? "exhausted" : "active",
    updatedAt: Number.isFinite(options.now) ? options.now : Date.now()
  };
}

export function revokeInvitation(invitation, actorId, options = {}) {
  const isCreator = invitation?.createdBy === actorId;
  const isOwner = options.isOwner === true;
  if (!invitation || !clean(actorId) || (!isCreator && !isOwner)) {
    throw new Error("Somente o criador do convite ou o proprietário da campanha pode revogá-lo.");
  }
  if (invitation.status !== "active") throw new Error("Somente convites ativos podem ser revogados.");
  return {
    ...structuredClone(invitation),
    status: "revoked",
    revokedAt: Number.isFinite(options.now) ? options.now : Date.now()
  };
}
