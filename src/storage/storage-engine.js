export const STORAGE_LIMITS = Object.freeze({
  maxFileBytes: 20 * 1024 * 1024,
  maxFilesPerListing: 300,
  maxNameLength: 120
});

export const STORAGE_CATEGORIES = Object.freeze([
  "maps", "tokens", "characters", "documents", "media"
]);

export const ALLOWED_UPLOAD_TYPES = Object.freeze([
  "image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml",
  "audio/mpeg", "audio/ogg", "audio/wav", "audio/webm",
  "video/mp4", "video/webm",
  "application/pdf", "application/json", "text/plain", "text/markdown",
  "application/rtf", "application/zip"
]);

export function sanitizeStorageName(value) {
  const name = String(value ?? "")
    .normalize("NFKC")
    .replace(/[\\/\\\\]/g, "_")
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .replace(/\s+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+/, "")
    .slice(0, STORAGE_LIMITS.maxNameLength);
  return name || "arquivo";
}

export function validateUploadFile(file) {
  const errors = [];
  if (!file || typeof file !== "object") return { valid: false, errors: ["Selecione um arquivo."] };
  if (typeof file.name !== "string" || !file.name.trim()) errors.push("Nome de arquivo inválido.");
  if (!Number.isFinite(file.size) || file.size <= 0) errors.push("O arquivo está vazio ou tem tamanho inválido.");
  if (Number(file.size) > STORAGE_LIMITS.maxFileBytes) errors.push("O limite por arquivo é de 20 MB no armazenamento local deste navegador.");
  if (!ALLOWED_UPLOAD_TYPES.includes(String(file.type || "").toLowerCase())) {
    errors.push("Formato não permitido. Use imagem, áudio, vídeo, PDF, JSON ou texto.");
  }
  return {
    valid: errors.length === 0,
    errors,
    name: sanitizeStorageName(file.name)
  };
}

export function createStorageObjectPath({
  userId,
  campaignId = null,
  category = "media",
  fileName,
  uniqueId
} = {}) {
  const validId = value =>
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= 128 &&
    !/[/.#?\[\]]/.test(value.trim());
  if (!validId(userId)) throw new TypeError("Identificador de usuário inválido.");
  if (campaignId !== null && !validId(campaignId)) {
    throw new TypeError("Identificador de campanha inválido.");
  }
  if (!STORAGE_CATEGORIES.includes(category)) throw new TypeError("Categoria de arquivo inválida.");
  if (!validId(uniqueId)) throw new TypeError("Identificador único de arquivo inválido.");
  const safeName = sanitizeStorageName(fileName);
  return campaignId
    ? `campaigns/${campaignId}/users/${userId}/${category}/${uniqueId}_${safeName}`
    : `users/${userId}/${category}/${uniqueId}_${safeName}`;
}
