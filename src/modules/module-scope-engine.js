export const MODULE_MANAGER_ROLES = Object.freeze(["owner", "gm", "co_gm"]);
export const MODULE_MEMBER_ROLES = Object.freeze(["owner", "gm", "co_gm", "player"]);
export const MODULE_READER_ROLES = Object.freeze([...MODULE_MEMBER_ROLES, "spectator"]);

export function isModuleManager(role) {
  return MODULE_MANAGER_ROLES.includes(role);
}

export function getModuleVisibilityValues(role) {
  return isModuleManager(role)
    ? ["campaign", "players", "visible", "public", "gm", "hidden", "gm_only"]
    : ["campaign", "players", "visible", "public"];
}

export function isModuleRecordInScope(record, { userId, campaign = null } = {}) {
  if (!record || typeof record !== "object" || typeof userId !== "string") return false;
  if (campaign?.id) {
    return record.campaignId === campaign.id && record.ownerId === campaign.ownerId;
  }
  return !record.campaignId && record.ownerId === userId;
}

export function canEditModuleRecord(record, { userId, campaign = null } = {}) {
  if (!isModuleRecordInScope(record, { userId, campaign })) return false;
  if (!campaign) return record.ownerId === userId;
  const role = campaign.membershipRole;
  if (isModuleManager(role)) return true;
  return role === "player" && record.createdBy === userId;
}

export function buildModuleWriteMetadata({ user, campaign = null } = {}) {
  if (!user?.uid || typeof user.uid !== "string" || user.uid.length > 128) {
    throw new TypeError("Usuário inválido para criar registros.");
  }
  if (campaign?.id) {
    if (typeof campaign.ownerId !== "string" || !campaign.ownerId) {
      throw new TypeError("Proprietário da campanha inválido.");
    }
    if (!MODULE_MEMBER_ROLES.includes(campaign.membershipRole)) {
      throw new Error("Seu cargo não pode criar registros nesta campanha.");
    }
    return {
      campaignId: campaign.id,
      ownerId: campaign.ownerId,
      createdBy: user.uid,
      visibility: "campaign"
    };
  }
  return {
    ownerId: user.uid,
    createdBy: user.uid,
    visibility: "private"
  };
}

export function normalizeModuleRecordData(data, fields) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new TypeError("Dados do registro inválidos.");
  }
  const result = {};
  for (const [key, , type] of fields) {
    const value = data[key];
    if (type === "number") {
      const number = value === "" || value === null || value === undefined
        ? 0 : Number(value);
      if (!Number.isFinite(number)) throw new TypeError(`O campo "${key}" precisa ser numérico.`);
      result[key] = number;
    } else {
      const maxLength = type === "textarea" ? 5000 : 500;
      const text = String(value ?? "").trim();
      if (text.length > maxLength) {
        throw new RangeError(`O campo "${key}" ultrapassou o limite.`);
      }
      result[key] = text;
    }
  }
  if (!String(result.name || "").trim()) {
    throw new Error("Informe um nome para o registro.");
  }
  return result;
}
