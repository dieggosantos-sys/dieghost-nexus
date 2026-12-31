/**
 * DieGhost Nexus
 * Campaign Access & Permissions Engine
 * Version: 1.0.0
 *
 * Política declarativa de acesso para campanhas e mesas.
 * Este módulo orienta a interface; a autorização real deve
 * ser repetida nas regras do Firestore antes de operações remotas.
 */

export const CAMPAIGN_ROLES = Object.freeze({
  OWNER: "owner",
  GM: "gm",
  PLAYER: "player",
  OBSERVER: "observer",
  CUSTOM: "custom"
});

export const CAMPAIGN_PERMISSIONS = Object.freeze([
  "campaign.view",
  "campaign.edit",
  "campaign.delete",
  "members.view",
  "members.invite",
  "members.remove",
  "members.manage_roles",
  "sessions.view",
  "sessions.manage",
  "characters.view_all",
  "characters.create",
  "characters.edit_own",
  "characters.edit_all",
  "characters.delete_own",
  "characters.delete_all",
  "maps.view",
  "maps.manage",
  "tokens.view",
  "tokens.move_own",
  "tokens.move_all",
  "tokens.manage",
  "chat.send",
  "chat.moderate",
  "rolls.public",
  "rolls.private",
  "journal.view_public",
  "journal.view_private",
  "journal.manage",
  "rules.view",
  "rules.manage",
  "library.use",
  "library.publish",
  "settings.manage"
]);

const ALL = new Set(CAMPAIGN_PERMISSIONS);

const ROLE_DEFAULTS = Object.freeze({
  [CAMPAIGN_ROLES.OWNER]: CAMPAIGN_PERMISSIONS,
  [CAMPAIGN_ROLES.GM]: CAMPAIGN_PERMISSIONS.filter(permission =>
    !["campaign.delete", "settings.manage"].includes(permission)
  ),
  [CAMPAIGN_ROLES.PLAYER]: [
    "campaign.view", "members.view", "sessions.view",
    "characters.view_all", "characters.create", "characters.edit_own",
    "characters.delete_own", "maps.view", "tokens.view", "tokens.move_own",
    "chat.send", "rolls.public", "journal.view_public", "rules.view",
    "library.use"
  ],
  [CAMPAIGN_ROLES.OBSERVER]: [
    "campaign.view", "members.view", "sessions.view",
    "characters.view_all", "maps.view", "tokens.view",
    "journal.view_public", "rules.view"
  ],
  [CAMPAIGN_ROLES.CUSTOM]: ["campaign.view"]
});

const cleanId = value => typeof value === "string" ? value.trim().slice(0, 160) : "";

export function createMembership(data = {}) {
  const role = Object.values(CAMPAIGN_ROLES).includes(data.role)
    ? data.role
    : CAMPAIGN_ROLES.PLAYER;

  const overrides = {};
  if (data.overrides && typeof data.overrides === "object" && !Array.isArray(data.overrides)) {
    for (const [permission, allowed] of Object.entries(data.overrides)) {
      if (ALL.has(permission) && typeof allowed === "boolean") {
        overrides[permission] = allowed;
      }
    }
  }

  return {
    id: cleanId(data.id),
    campaignId: cleanId(data.campaignId),
    userId: cleanId(data.userId),
    role,
    status: ["pending", "active", "suspended", "removed"].includes(data.status)
      ? data.status : "pending",
    overrides,
    joinedAt: data.joinedAt ?? null,
    invitedBy: cleanId(data.invitedBy),
    displayName: String(data.displayName || "").trim().slice(0, 80)
  };
}

export function getRolePermissions(role) {
  return [...(ROLE_DEFAULTS[role] || ROLE_DEFAULTS[CAMPAIGN_ROLES.CUSTOM])];
}

export function hasCampaignPermission({
  campaign,
  userId,
  membership = null,
  permission
} = {}) {
  const uid = cleanId(userId);
  if (!campaign || !uid || !ALL.has(permission)) return false;

  const ownerId = cleanId(campaign.ownerId);
  if (ownerId && uid === ownerId) return true;

  const visibility = ["private", "public", "invite"].includes(campaign.visibility)
    ? campaign.visibility : "private";

  const member = membership ? createMembership(membership) : null;
  const isActiveMember = Boolean(
    member &&
    member.userId === uid &&
    member.campaignId === cleanId(campaign.id) &&
    member.status === "active"
  );

  if (visibility === "public" && permission === "campaign.view") return true;
  if (!isActiveMember) return false;

  if (Object.hasOwn(member.overrides, permission)) {
    return member.overrides[permission];
  }

  return ROLE_DEFAULTS[member.role]?.includes(permission) ?? false;
}

export function canAccessCampaign({ campaign, userId, membership = null } = {}) {
  return hasCampaignPermission({
    campaign, userId, membership, permission: "campaign.view"
  });
}

export function explainPermission({
  campaign,
  userId,
  membership = null,
  permission
} = {}) {
  const uid = cleanId(userId);
  if (!campaign || !uid) return { allowed: false, reason: "missing_context" };
  if (cleanId(campaign.ownerId) === uid) return { allowed: true, reason: "owner" };

  const member = membership ? createMembership(membership) : null;
  if (campaign.visibility === "public" && permission === "campaign.view") {
    return { allowed: true, reason: "public_campaign" };
  }
  if (!member || member.userId !== uid || member.campaignId !== cleanId(campaign.id)) {
    return { allowed: false, reason: "not_a_member" };
  }
  if (member.status !== "active") {
    return { allowed: false, reason: member.status };
  }
  if (!ALL.has(permission)) return { allowed: false, reason: "unknown_permission" };

  const allowed = Object.hasOwn(member.overrides, permission)
    ? member.overrides[permission]
    : (ROLE_DEFAULTS[member.role]?.includes(permission) ?? false);

  return {
    allowed,
    reason: Object.hasOwn(member.overrides, permission)
      ? (allowed ? "explicit_allow" : "explicit_deny")
      : (allowed ? "role_default" : "not_granted")
  };
}

export function createInvite({
  campaignId,
  invitedBy,
  email,
  role = CAMPAIGN_ROLES.PLAYER,
  expiresAt = null
} = {}) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new TypeError("E-mail de convite inválido.");
  }
  if (![CAMPAIGN_ROLES.GM, CAMPAIGN_ROLES.PLAYER, CAMPAIGN_ROLES.OBSERVER].includes(role)) {
    throw new TypeError("Cargo inválido para convite.");
  }
  if (!cleanId(campaignId) || !cleanId(invitedBy)) {
    throw new TypeError("Campanha e responsável pelo convite são obrigatórios.");
  }

  return {
    campaignId: cleanId(campaignId),
    invitedBy: cleanId(invitedBy),
    email: normalizedEmail,
    role,
    status: "pending",
    createdAt: Date.now(),
    expiresAt: Number.isFinite(Number(expiresAt)) ? Number(expiresAt) : null
  };
}

export function isInviteUsable(invite, now = Date.now()) {
  if (!invite || invite.status !== "pending") return false;
  if (!cleanId(invite.campaignId) || !cleanId(invite.email)) return false;
  return invite.expiresAt == null || Number(invite.expiresAt) > Number(now);
}

export function listEffectivePermissions({ campaign, userId, membership } = {}) {
  return CAMPAIGN_PERMISSIONS.filter(permission =>
    hasCampaignPermission({ campaign, userId, membership, permission })
  );
}
