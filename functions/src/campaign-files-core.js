const ALLOWED_CAMPAIGN_ROLES = new Set(["owner", "gm", "co_gm", "player"]);
const MANAGER_ROLES = new Set(["owner", "gm", "co_gm"]);
const MAX_FILE_BYTES = 50 * 1024 * 1024;

function requireId(value, field) {
  if (typeof value !== "string" || !value.trim() ||
      value.trim().length > 128 || /[/.#?\[\]]/.test(value.trim())) {
    throw new TypeError(`${field} inválido.`);
  }
  return value.trim();
}

export function validateCampaignFileAccess({
  campaignId,
  userId,
  campaign,
  membership,
  metadata,
  now = Date.now()
}) {
  campaignId = requireId(campaignId, "Campanha");
  userId = requireId(userId, "Usuário");
  if (!campaign || campaign.status === "archived") {
    throw new Error("Campanha não encontrada ou arquivada.");
  }
  if (!membership || membership.userId !== userId ||
      membership.campaignId !== campaignId || membership.status !== "active" ||
      !ALLOWED_CAMPAIGN_ROLES.has(membership.role)) {
    throw new Error("Você não possui acesso ativo a esta campanha.");
  }
  if (!metadata || metadata.campaignId !== campaignId ||
      metadata.ownerId !== campaign.ownerId) {
    throw new Error("Arquivo não encontrado nesta campanha.");
  }
  if (metadata.status !== "ready") {
    throw new Error("Este arquivo ainda não foi finalizado.");
  }
  metadata.uploadedBy = requireId(metadata.uploadedBy, "Remetente");
  if (metadata.visibility !== "campaign" &&
      metadata.visibility !== "gm" &&
      metadata.uploadedBy !== userId) {
    throw new Error("Você não pode acessar este arquivo.");
  }
  if (metadata.visibility === "gm" &&
      !MANAGER_ROLES.has(membership.role) &&
      metadata.uploadedBy !== userId) {
    throw new Error("Este arquivo é reservado à equipe de mestres.");
  }
  if (typeof metadata.path !== "string" ||
      !metadata.path.startsWith(`campaigns/${campaignId}/users/${metadata.uploadedBy}/`) ||
      metadata.path.includes("..") ||
      metadata.path.startsWith("/")) {
    throw new Error("Caminho de arquivo inválido.");
  }
  if (!Number.isInteger(metadata.size) ||
      metadata.size <= 0 || metadata.size > MAX_FILE_BYTES) {
    throw new Error("Tamanho de arquivo inválido.");
  }
  if (typeof now !== "number" || !Number.isFinite(now)) {
    throw new TypeError("Data de validação inválida.");
  }
  return {
    campaignId,
    userId,
    role: membership.role,
    path: metadata.path,
    uploadedBy: metadata.uploadedBy,
    canDelete: MANAGER_ROLES.has(membership.role) || metadata.uploadedBy === userId,
    expiresAt: now + 15 * 60 * 1000
  };
}
