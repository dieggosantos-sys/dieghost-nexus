/**
 * DieGhost Nexus — Campaign membership and content visibility
 * Pure authorization helpers. Firestore rules must mirror these decisions.
 */
import {
  CAMPAIGN_ROLES,
  CAMPAIGN_PERMISSIONS,
  resolveCampaignPermissions
} from "./permissions.js";

const clean = (value, max = 128) => {
  if (typeof value !== "string") return "";
  const result = value.trim();
  return result.length <= max ? result : "";
};
const clone = value => structuredClone(value);
const ROLES = Object.freeze(["owner", "gm", "co_gm", "player", "spectator"]);
const VISIBILITIES = Object.freeze(["public", "players", "gm", "private"]);

export const MEMBERSHIP_LIMITS = Object.freeze({
  userId: 128, campaignId: 128, overrides: CAMPAIGN_PERMISSIONS.length
});

export function createMembership(data = {}) {
  const campaignId = clean(data.campaignId);
  const userId = clean(data.userId);
  if (!campaignId || !userId) throw new TypeError("Campanha e usuário são obrigatórios.");
  const role = data.role ?? "player";
  const status = data.status ?? "active";
  if (!ROLES.includes(role)) throw new TypeError("Cargo de campanha inválido.");
  if (!["active", "suspended"].includes(status)) throw new TypeError("Status de associação inválido.");
  if (role === "owner" && status !== "active") throw new TypeError("O proprietário não pode ser suspenso.");
  return {
    campaignId, userId, role,
    status,
    overrides: sanitizeOverrides(data.overrides),
    invitedBy: clean(data.invitedBy),
    joinedAt: Number.isFinite(data.joinedAt) ? data.joinedAt : Date.now(),
    updatedAt: Number.isFinite(data.updatedAt) ? data.updatedAt : Date.now()
  };
}

export function sanitizeOverrides(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result = {};
  for (const [key, allowed] of Object.entries(value).slice(0, MEMBERSHIP_LIMITS.overrides)) {
    if (CAMPAIGN_PERMISSIONS.includes(key) && typeof allowed === "boolean") result[key] = allowed;
  }
  return result;
}

export function normalizeMembership(data, expected = {}) {
  const member = createMembership(data);
  if (expected.campaignId && member.campaignId !== expected.campaignId) {
    throw new Error("A associação pertence a outra campanha.");
  }
  if (expected.userId && member.userId !== expected.userId) {
    throw new Error("A associação pertence a outro usuário.");
  }
  return member;
}

export function validateMembership(member) {
  const errors = [];
  if (!member || typeof member !== "object") return { valid: false, errors: ["Associação inválida."] };
  if (!clean(member.campaignId)) errors.push("ID da campanha ausente.");
  if (!clean(member.userId)) errors.push("ID do usuário ausente.");
  if (!ROLES.includes(member.role)) errors.push("Cargo inválido.");
  if (!["active", "suspended"].includes(member.status)) errors.push("Status inválido.");
  if (member.role === "owner" && member.status !== "active") errors.push("O proprietário não pode ser suspenso.");
  for (const [key, value] of Object.entries(member.overrides || {})) {
    if (!CAMPAIGN_PERMISSIONS.includes(key) || typeof value !== "boolean") errors.push("Permissão personalizada inválida.");
  }
  return { valid: errors.length === 0, errors };
}

export function getMemberRole(memberships, userId) {
  const member = findMembership(memberships, userId);
  return member?.status === "active" ? member.role : null;
}

function findMembership(memberships, userId) {
  if (Array.isArray(memberships)) return memberships.find(item => item?.userId === userId) || null;
  return memberships && typeof memberships === "object" ? memberships[userId] || null : null;
}

export function canAccessCampaign(memberships, userId) {
  const member = findMembership(memberships, userId);
  return Boolean(member && member.status === "active" && ROLES.includes(member.role));
}

export function getMembershipPermissions(memberships, userId) {
  const member = findMembership(memberships, userId);
  if (!member || member.status !== "active" || !ROLES.includes(member.role)) {
    return Object.fromEntries(CAMPAIGN_PERMISSIONS.map(key => [key, false]));
  }
  const base = CAMPAIGN_ROLES[member.role];
  return { ...base, ...sanitizeOverrides(member.overrides) };
}

export function canManageMembers(memberships, userId) {
  return getMembershipPermissions(memberships, userId)["campaign.manageMembers"] === true;
}

export function canAssignRole(memberships, actorId, targetRole, targetUserId = "") {
  if (!ROLES.includes(targetRole) || targetRole === "owner") return false;
  const actor = findMembership(memberships, actorId);
  if (!actor || actor.status !== "active") return false;
  if (targetUserId && targetUserId === actorId && targetRole !== actor.role) return false;
  const permissions = getMembershipPermissions(memberships, actorId);
  if (permissions["campaign.manageRoles"]) return true;
  const target = targetUserId ? findMembership(memberships, targetUserId) : null;
  if (target && ["owner", "gm", "co_gm"].includes(target.role)) return false;
  return permissions["campaign.manageMembers"] && ["player", "spectator"].includes(targetRole);
}

export function canReadContent(memberships, userId, content = {}) {
  const member = findMembership(memberships, userId);
  if (!member || member.status !== "active") return false;
  const visibility = VISIBILITIES.includes(content.visibility) ? content.visibility : "private";
  const permissions = getMembershipPermissions(memberships, userId);
  if (member.role === "owner" || member.role === "gm" || member.role === "co_gm") {
    return visibility !== "private" || permissions["content.viewPrivate"] === true;
  }
  if (visibility === "public") return permissions["content.viewPublic"] === true;
  if (visibility === "players") return ["player", "spectator"].includes(member.role);
  if (visibility === "gm") return false;
  if (visibility === "private") return Array.isArray(content.allowedUserIds) &&
    content.allowedUserIds.includes(userId);
  return false;
}

export function canEditContent(memberships, userId, content = {}) {
  if (!canAccessCampaign(memberships, userId)) return false;
  const member = findMembership(memberships, userId);
  if (member.role === "owner") return true;
  if (content.createdBy === userId && getMembershipPermissions(memberships, userId)["content.editOwn"] === true) return true;
  return getMembershipPermissions(memberships, userId)["content.edit"] === true;
}

export function canViewSecret(memberships, userId, secret = {}) {
  const member = findMembership(memberships, userId);
  if (!member || member.status !== "active") return false;
  if (member.role === "owner" || member.role === "gm" || member.role === "co_gm") return true;
  return Array.isArray(secret.allowedUserIds) && secret.allowedUserIds.includes(userId);
}

export function assertMembershipInvariant(memberships, ownerId) {
  const list = Array.isArray(memberships) ? memberships : Object.values(memberships || {});
  const activeOwners = list.filter(item => item?.role === "owner" && item?.status === "active");
  if (activeOwners.length !== 1 || activeOwners[0].userId !== ownerId) {
    throw new Error("A campanha precisa manter exatamente um proprietário ativo.");
  }
  const ids = new Set();
  for (const member of list) {
    if (!validateMembership(member).valid || ids.has(member.userId)) {
      throw new Error("Lista de membros inválida ou com usuários duplicados.");
    }
    ids.add(member.userId);
  }
  return true;
}

export function updateMembershipRole(memberships, actorId, targetUserId, role) {
  if (!canAssignRole(memberships, actorId, role, targetUserId)) {
    throw new Error("Você não tem permissão para atribuir esse cargo.");
  }
  const list = (Array.isArray(memberships) ? memberships : Object.values(memberships || {})).map(clone);
  const target = list.find(item => item.userId === targetUserId);
  if (!target) throw new Error("Membro não encontrado.");
  if (target.role === "owner") throw new Error("O proprietário não pode ser rebaixado.");
  target.role = role;
  target.overrides = {};
  target.updatedAt = Date.now();
  return list;
}

export function addMembership(memberships, actorId, data) {
  const list = (Array.isArray(memberships) ? memberships : Object.values(memberships || {})).map(clone);
  if (!canManageMembers(list, actorId)) throw new Error("Você não pode gerenciar membros desta campanha.");
  const member = createMembership(data);
  if (member.role === "owner") throw new Error("O cargo de proprietário não pode ser concedido.");
  if (Object.keys(member.overrides).length &&
      !getMembershipPermissions(list, actorId)["campaign.manageRoles"]) {
    throw new Error("Somente quem gerencia cargos pode conceder permissões personalizadas.");
  }
  if (list.some(item => item.userId === member.userId)) throw new Error("Usuário já participa da campanha.");
  if (!canAssignRole(list, actorId, member.role, member.userId)) throw new Error("Você não pode conceder esse cargo.");
  list.push(member);
  return list;
}

export function setMembershipStatus(memberships, actorId, targetUserId, status) {
  if (!["active", "suspended"].includes(status)) throw new TypeError("Status inválido.");
  if (!canManageMembers(memberships, actorId)) throw new Error("Você não pode gerenciar membros desta campanha.");
  const list = (Array.isArray(memberships) ? memberships : Object.values(memberships || {})).map(clone);
  const target = list.find(item => item.userId === targetUserId);
  if (!target) throw new Error("Membro não encontrado.");
  if (target.role === "owner") throw new Error("O proprietário não pode ser suspenso.");
  if (["gm", "co_gm"].includes(target.role) &&
      !getMembershipPermissions(list, actorId)["campaign.manageRoles"]) {
    throw new Error("Somente o proprietário pode suspender mestres e co-mestres.");
  }
  if (targetUserId === actorId) throw new Error("Você não pode alterar seu próprio status.");
  target.status = status;
  target.updatedAt = Date.now();
  return list;
}

export function removeMembership(memberships, actorId, targetUserId) {
  if (!canManageMembers(memberships, actorId)) throw new Error("Você não pode gerenciar membros desta campanha.");
  if (targetUserId === actorId) throw new Error("Você não pode remover a si mesmo.");
  const list = (Array.isArray(memberships) ? memberships : Object.values(memberships || {})).map(clone);
  const target = list.find(item => item.userId === targetUserId);
  if (!target) throw new Error("Membro não encontrado.");
  if (target.role === "owner") throw new Error("O proprietário não pode ser removido.");
  if (["gm", "co_gm"].includes(target.role) &&
      !getMembershipPermissions(list, actorId)["campaign.manageRoles"]) {
    throw new Error("Somente o proprietário pode remover mestres e co-mestres.");
  }
  return list.filter(item => item.userId !== targetUserId);
}
