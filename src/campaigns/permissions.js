/**
 * DieGhost Nexus — Campaign access and permissions
 * Version: 1.0.0
 *
 * Pure permission model. Firestore security rules must enforce the same
 * policy server-side before shared campaigns are enabled.
 */

const clean = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export const CAMPAIGN_PERMISSIONS = Object.freeze([
  "campaign.view", "campaign.edit", "campaign.delete", "campaign.manageMembers",
  "campaign.manageRoles", "campaign.manageSettings", "content.viewPublic",
  "content.viewPrivate", "content.create", "content.edit", "content.delete",
  "content.revealSecrets", "characters.viewAll", "characters.create",
  "characters.editOwn", "characters.editAll", "characters.deleteOwn",
  "characters.deleteAll", "maps.view", "maps.edit", "tokens.moveOwn",
  "tokens.moveAll", "tokens.create", "tokens.delete", "combat.manage",
  "combat.act", "dice.roll", "dice.viewHistory", "chat.send", "chat.moderate",
  "sessions.manage", "economy.manage", "library.manage", "reports.view"
]);

const ALL = Object.freeze(Object.fromEntries(CAMPAIGN_PERMISSIONS.map(key => [key, true])));
const NONE = Object.freeze(Object.fromEntries(CAMPAIGN_PERMISSIONS.map(key => [key, false])));

export const CAMPAIGN_ROLES = Object.freeze({
  owner: ALL,
  gm: Object.freeze({
    ...ALL, "campaign.delete": false, "campaign.manageRoles": false
  }),
  co_gm: Object.freeze({
    ...NONE,
    "campaign.view": true, "campaign.edit": true, "campaign.manageMembers": true,
    "campaign.manageSettings": true, "content.viewPublic": true,
    "content.viewPrivate": true, "content.create": true, "content.edit": true,
    "content.delete": true, "content.revealSecrets": true, "characters.viewAll": true,
    "characters.create": true, "characters.editAll": true, "characters.deleteAll": true,
    "maps.view": true, "maps.edit": true, "tokens.moveOwn": true,
    "tokens.moveAll": true, "tokens.create": true, "tokens.delete": true,
    "combat.manage": true, "combat.act": true, "dice.roll": true,
    "dice.viewHistory": true, "chat.send": true, "chat.moderate": true,
    "sessions.manage": true, "economy.manage": true, "library.manage": true,
    "reports.view": true
  }),
  player: Object.freeze({
    ...NONE,
    "campaign.view": true, "content.viewPublic": true, "content.create": true,
    "characters.create": true, "characters.editOwn": true, "characters.deleteOwn": true,
    "maps.view": true, "tokens.moveOwn": true, "combat.act": true,
    "dice.roll": true, "chat.send": true, "reports.view": true
  }),
  spectator: Object.freeze({
    ...NONE,
    "campaign.view": true, "content.viewPublic": true,
    "maps.view": true, "dice.roll": true, "chat.send": true
  })
});

export function createCampaignAccess(data = {}) {
  const ownerId = clean(data.ownerId);
  if (!ownerId) throw new TypeError("Campanha precisa ter um proprietário.");
  return {
    id: clean(data.id) || makeId("access"),
    campaignId: clean(data.campaignId),
    ownerId,
    members: [{
      userId: ownerId, role: "owner", overrides: {}, joinedAt: Date.now()
    }],
    updatedAt: Date.now()
  };
}

export function getCampaignMember(access, userId) {
  return access?.members?.find(member => member.userId === userId) || null;
}

export function addCampaignMember(access, actorId, userId, role = "player") {
  if (!access || !Array.isArray(access.members)) throw new TypeError("Controle de acesso inválido.");
  if (!getCampaignMember(access, actorId) ||
      !resolveCampaignPermissions(access, actorId)["campaign.manageMembers"]) {
    throw new Error("Você não pode gerenciar membros desta campanha.");
  }
  const targetId = clean(userId);
  if (!targetId) throw new TypeError("Usuário convidado inválido.");
  if (targetId === access.ownerId) throw new Error("O proprietário já é membro da campanha.");
  if (!Object.hasOwn(CAMPAIGN_ROLES, role) || role === "owner") {
    throw new TypeError("Cargo de campanha inválido.");
  }
  if (!resolveCampaignPermissions(access, actorId)["campaign.manageRoles"] &&
      !["player", "spectator"].includes(role)) {
    throw new Error("Seu cargo não pode conceder permissões elevadas.");
  }
  if (getCampaignMember(access, targetId)) throw new Error("Usuário já participa da campanha.");
  const result = clone(access);
  result.members.push({ userId: targetId, role, overrides: {}, joinedAt: Date.now() });
  result.updatedAt = Date.now();
  return result;
}

export function updateCampaignMemberRole(access, actorId, userId, role) {
  if (!resolveCampaignPermissions(access, actorId)["campaign.manageRoles"]) {
    throw new Error("Você não pode alterar cargos nesta campanha.");
  }
  if (!Object.hasOwn(CAMPAIGN_ROLES, role) || role === "owner") {
    throw new TypeError("Cargo de campanha inválido.");
  }
  if (userId === access.ownerId) throw new Error("O cargo do proprietário não pode ser alterado.");
  const result = clone(access);
  const member = getCampaignMember(result, userId);
  if (!member) throw new Error("Membro não encontrado.");
  member.role = role;
  member.overrides = {};
  result.updatedAt = Date.now();
  return result;
}

export function setCampaignMemberPermission(access, actorId, userId, permission, allowed) {
  if (!resolveCampaignPermissions(access, actorId)["campaign.manageRoles"]) {
    throw new Error("Você não pode personalizar permissões nesta campanha.");
  }
  if (!CAMPAIGN_PERMISSIONS.includes(permission)) throw new TypeError("Permissão desconhecida.");
  if (userId === access.ownerId) throw new Error("As permissões do proprietário não podem ser reduzidas.");
  const result = clone(access);
  const member = getCampaignMember(result, userId);
  if (!member) throw new Error("Membro não encontrado.");
  member.overrides = { ...(member.overrides || {}), [permission]: Boolean(allowed) };
  result.updatedAt = Date.now();
  return result;
}

export function removeCampaignMember(access, actorId, userId) {
  if (!resolveCampaignPermissions(access, actorId)["campaign.manageMembers"]) {
    throw new Error("Você não pode remover membros desta campanha.");
  }
  if (userId === access.ownerId) throw new Error("O proprietário não pode ser removido.");
  const result = clone(access);
  const before = result.members.length;
  result.members = result.members.filter(member => member.userId !== userId);
  if (result.members.length === before) throw new Error("Membro não encontrado.");
  result.updatedAt = Date.now();
  return result;
}

export function resolveCampaignPermissions(access, userId) {
  const member = getCampaignMember(access, userId);
  if (!member) return { ...NONE };
  const base = CAMPAIGN_ROLES[member.role] || NONE;
  return { ...base, ...(member.overrides || {}) };
}

export function canCampaign(access, userId, permission) {
  if (!CAMPAIGN_PERMISSIONS.includes(permission)) return false;
  return resolveCampaignPermissions(access, userId)[permission] === true;
}

export function canViewCampaignContent(access, userId, visibility = "public") {
  if (!getCampaignMember(access, userId)) return false;
  if (visibility === "public") return canCampaign(access, userId, "content.viewPublic");
  if (visibility === "private") return canCampaign(access, userId, "content.viewPrivate");
  if (visibility === "gm") {
    const role = getCampaignMember(access, userId)?.role;
    return role === "owner" || role === "gm" || role === "co_gm";
  }
  return false;
}

export function validateCampaignAccess(access) {
  const errors = [];
  if (!access || typeof access !== "object" || !Array.isArray(access.members)) {
    return { valid: false, errors: ["Controle de acesso inválido."] };
  }
  if (!clean(access.ownerId)) errors.push("Proprietário ausente.");
  const ids = new Set();
  for (const member of access.members) {
    if (!clean(member?.userId) || ids.has(member.userId)) errors.push("Membro ausente ou duplicado.");
    ids.add(member?.userId);
    if (!Object.hasOwn(CAMPAIGN_ROLES, member?.role)) errors.push("Cargo inválido.");
    for (const key of Object.keys(member?.overrides || {})) {
      if (!CAMPAIGN_PERMISSIONS.includes(key)) errors.push("Permissão personalizada desconhecida.");
    }
  }
  const owner = access.members.find(member => member.userId === access.ownerId);
  if (!owner || owner.role !== "owner") errors.push("A campanha precisa ter exatamente um proprietário.");
  if (access.members.filter(member => member.role === "owner").length !== 1) {
    errors.push("A campanha deve ter apenas um proprietário.");
  }
  return { valid: errors.length === 0, errors };
}
