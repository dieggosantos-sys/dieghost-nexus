export const VOICE_LIMITS = Object.freeze({
  maxParticipants: 8,
  heartbeatMs: 15000,
  staleAfterMs: 45000
});

export function createPeerKey(firstUserId, secondUserId) {
  if (typeof firstUserId !== "string" || !firstUserId.trim() ||
      typeof secondUserId !== "string" || !secondUserId.trim() ||
      firstUserId === secondUserId) {
    throw new TypeError("Os participantes da chamada são inválidos.");
  }
  return [firstUserId, secondUserId].sort().join("__");
}

export function canJoinVoiceRoom({ userId, membership, campaign }) {
  return Boolean(
    typeof userId === "string" && userId.trim() &&
    campaign && campaign.status !== "archived" &&
    membership && membership.userId === userId &&
    membership.status === "active" &&
    ["owner", "gm", "co_gm", "player", "spectator"].includes(membership.role)
  );
}

export function isStaleVoiceParticipant(participant, now = Date.now()) {
  if (!participant || !Number.isFinite(Number(participant.lastSeen))) return true;
  return now - Number(participant.lastSeen) > VOICE_LIMITS.staleAfterMs;
}

export function shouldInitiateOffer(localUserId, remoteUserId) {
  if (typeof localUserId !== "string" || typeof remoteUserId !== "string" ||
      !localUserId || !remoteUserId || localUserId === remoteUserId) {
    throw new TypeError("Participantes inválidos para negociação.");
  }
  return localUserId < remoteUserId;
}

export function normalizeVoiceError(error) {
  const name = String(error?.name || "");
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Permita o acesso ao microfone nas configurações do navegador.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Nenhum microfone foi encontrado neste dispositivo.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "O microfone está sendo usado por outro aplicativo.";
  }
  if (name === "NotSupportedError") {
    return "Este navegador não oferece suporte à chamada de voz.";
  }
  return error?.message || "Não foi possível iniciar a chamada de voz.";
}
