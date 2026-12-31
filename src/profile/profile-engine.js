export const PROFILE_LIMITS = Object.freeze({
  displayName: 48,
  bio: 500,
  avatarUrl: 2048
});

export const PROFILE_PREFERENCES = Object.freeze({
  theme: ["dark", "light", "system"],
  density: ["comfortable", "compact"],
  diceStyle: ["classic", "2d", "3d"],
  language: ["pt-BR", "en", "es"]
});

const DEFAULT_PREFERENCES = Object.freeze({
  theme: "dark",
  density: "comfortable",
  diceStyle: "3d",
  language: "pt-BR",
  reducedMotion: false,
  soundEffects: true,
  desktopNotifications: false,
  showOnlineStatus: true
});

function text(value, max) {
  return String(value ?? "").normalize("NFKC").trim().slice(0, max);
}

export function sanitizeAvatarUrl(value) {
  const source = text(value, PROFILE_LIMITS.avatarUrl);
  if (!source) return "";
  try {
    const url = new URL(source);
    if (url.protocol !== "https:") return "";
    return url.toString();
  } catch {
    return "";
  }
}

export function normalizeProfile(input = {}, user = {}) {
  const displayName = text(input.displayName ?? user.displayName ?? "", PROFILE_LIMITS.displayName);
  const bio = text(input.bio, PROFILE_LIMITS.bio);
  const avatarUrl = sanitizeAvatarUrl(input.avatarUrl ?? user.photoURL ?? "");
  return {
    displayName: displayName || "Aventureiro",
    bio,
    avatarUrl,
    updatedAt: input.updatedAt ?? null
  };
}

export function normalizePreferences(input = {}) {
  const preferences = {};
  for (const [key, allowed] of Object.entries(PROFILE_PREFERENCES)) {
    preferences[key] = allowed.includes(input[key])
      ? input[key]
      : DEFAULT_PREFERENCES[key];
  }
  for (const key of [
    "reducedMotion",
    "soundEffects",
    "desktopNotifications",
    "showOnlineStatus"
  ]) {
    preferences[key] = typeof input[key] === "boolean"
      ? input[key]
      : DEFAULT_PREFERENCES[key];
  }
  return preferences;
}

export function createProfileDocument({ userId, profile, preferences = {}, now = null } = {}) {
  if (typeof userId !== "string" || !userId.trim() || userId.length > 128 ||
      /[/.#?\[\]]/.test(userId)) {
    throw new TypeError("Identificador de usuário inválido.");
  }
  return {
    ownerId: userId,
    ...normalizeProfile(profile),
    preferences: normalizePreferences(preferences),
    updatedAt: now
  };
}

export function validateProfile(input = {}) {
  const errors = [];
  if (String(input.displayName ?? "").trim().length > PROFILE_LIMITS.displayName) {
    errors.push("O nome deve ter no máximo 48 caracteres.");
  }
  if (String(input.bio ?? "").length > PROFILE_LIMITS.bio) {
    errors.push("A biografia deve ter no máximo 500 caracteres.");
  }
  if (input.avatarUrl && !sanitizeAvatarUrl(input.avatarUrl)) {
    errors.push("O endereço da imagem deve ser uma URL HTTPS válida.");
  }
  return { valid: errors.length === 0, errors };
}

export const DEFAULT_PROFILE_PREFERENCES = DEFAULT_PREFERENCES;
