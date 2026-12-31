import { createHash, timingSafeEqual } from "node:crypto";

const ALLOWED_ROLES = new Set(["gm", "co_gm", "player", "spectator"]);
const MAX_USES = 1000;
const MAX_INVITATION_TTL_MS = 90 * 24 * 60 * 60 * 1000;

function requireText(value, field, max = 128) {
  if (typeof value !== "string") throw new TypeError(`${field} inválido.`);
  const result = value.trim();
  if (!result || result.length > max) throw new TypeError(`${field} inválido.`);
  return result;
}

export function hashInvitationToken(token) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
    throw new TypeError("Token de convite inválido.");
  }
  return createHash("sha256").update(token, "utf8").digest();
}

function matchesHash(token, expectedHash) {
  if (typeof expectedHash !== "string" || !/^[a-f0-9]{64}$/i.test(expectedHash)) {
    return false;
  }
  const supplied = hashInvitationToken(token);
  const expected = Buffer.from(expectedHash, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function buildInvitationAcceptance({
  campaignId,
  userId,
  token,
  campaign,
  invitation,
  memberExists = false,
  now = Date.now()
}) {
  campaignId = requireText(campaignId, "Campanha");
  userId = requireText(userId, "Usuário");
  if (!Number.isFinite(now)) throw new TypeError("Relógio de validação inválido.");
  if (!campaign || typeof campaign !== "object") throw new Error("Campanha não encontrada.");
  if (campaign.status === "archived") throw new Error("Esta campanha está arquivada.");
  if (!invitation || typeof invitation !== "object") throw new Error("Convite não encontrado.");

  if (invitation.campaignId !== campaignId) throw new Error("Convite pertence a outra campanha.");
  const createdBy = requireText(invitation.createdBy, "Criador do convite");
  const role = invitation.role;
  if (!ALLOWED_ROLES.has(role)) throw new Error("Cargo de convite inválido.");
  if (invitation.status !== "active") throw new Error("Convite não está ativo.");
  if (!Number.isInteger(invitation.maxUses) || invitation.maxUses < 1 || invitation.maxUses > MAX_USES) {
    throw new Error("Limite de utilizações do convite inválido.");
  }
  if (!Number.isInteger(invitation.uses) || invitation.uses < 0 || invitation.uses >= invitation.maxUses) {
    throw new Error("Convite esgotado.");
  }
  if (!Number.isFinite(invitation.expiresAt) || invitation.expiresAt <= now) {
    throw new Error("Convite expirado.");
  }
  if (invitation.expiresAt > now + MAX_INVITATION_TTL_MS) {
    throw new Error("Validade do convite inválida.");
  }
  if (!matchesHash(token, invitation.tokenHash)) {
    throw new Error("Token de convite inválido.");
  }
  if (memberExists) throw new Error("Você já possui uma associação nesta campanha.");

  const ownerId = requireText(campaign.ownerId, "Proprietário da campanha");
  const uses = invitation.uses + 1;
  return {
    membership: {
      campaignId,
      userId,
      role,
      status: "active",
      overrides: {},
      invitedBy: createdBy,
      joinedAt: now,
      updatedAt: now,
      ownerId,
      createdBy: ownerId
    },
    invitationUpdate: {
      uses,
      status: uses >= invitation.maxUses ? "exhausted" : "active"
    },
    result: { campaignId, role }
  };
}
