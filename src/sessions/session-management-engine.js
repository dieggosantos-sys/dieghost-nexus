export const SESSION_LIMITS = Object.freeze({
  title: 100,
  summary: 2000,
  location: 120,
  attendees: 100,
  eventTitle: 100,
  eventDescription: 1500
});

const SESSION_STATUSES = new Set(["scheduled", "active", "completed", "cancelled"]);
const ATTENDANCE_STATUSES = new Set(["invited", "present", "absent", "late"]);
const EVENT_VISIBILITY = new Set(["campaign", "gm"]);

function cleanText(value, max) {
  return String(value ?? "").normalize("NFKC").trim().slice(0, max);
}
function safeId(value, field) {
  if (typeof value !== "string" || !value.trim() || value.length > 128 ||
      /[/.#?\[\]]/.test(value)) throw new TypeError(`${field} inválido.`);
  return value.trim();
}

export function createSession(input = {}) {
  const campaignId = safeId(input.campaignId, "Campanha");
  const ownerId = safeId(input.ownerId, "Proprietário");
  const createdBy = safeId(input.createdBy, "Criador");
  const title = cleanText(input.title, SESSION_LIMITS.title);
  if (!title) throw new Error("A sessão precisa de um título.");
  const attendees = Array.isArray(input.attendees)
    ? input.attendees.slice(0, SESSION_LIMITS.attendees).map(item => ({
        userId: safeId(item.userId, "Participante"),
        status: ATTENDANCE_STATUSES.has(item.status) ? item.status : "invited",
        characterId: item.characterId ? safeId(item.characterId, "Personagem") : null,
        note: cleanText(item.note, 300)
      }))
    : [];
  const unique = new Map(attendees.map(item => [item.userId, item]));
  const startsAt = input.startsAt instanceof Date
    ? input.startsAt.toISOString()
    : typeof input.startsAt === "string" ? input.startsAt : null;
  if (startsAt && !Number.isFinite(Date.parse(startsAt))) {
    throw new TypeError("Data de início inválida.");
  }
  return {
    campaignId,
    ownerId,
    createdBy,
    title,
    summary: cleanText(input.summary, SESSION_LIMITS.summary),
    location: cleanText(input.location, SESSION_LIMITS.location),
    chapter: cleanText(input.chapter, 100),
    status: SESSION_STATUSES.has(input.status) ? input.status : "scheduled",
    visibility: input.visibility === "gm" ? "gm" : "campaign",
    startsAt,
    startedAt: input.startedAt ?? null,
    endedAt: input.endedAt ?? null,
    attendees: [...unique.values()],
    createdAt: input.createdAt ?? null,
    updatedAt: input.updatedAt ?? null
  };
}

export function transitionSession(session, nextStatus, now = null) {
  if (!session || !SESSION_STATUSES.has(nextStatus)) {
    throw new TypeError("Estado de sessão inválido.");
  }
  const allowed = {
    scheduled: ["active", "cancelled"],
    active: ["completed", "cancelled"],
    completed: [],
    cancelled: []
  };
  if (!allowed[session.status]?.includes(nextStatus)) {
    throw new Error(`Não é possível alterar uma sessão de ${session.status} para ${nextStatus}.`);
  }
  return {
    ...session,
    status: nextStatus,
    startedAt: nextStatus === "active" ? now : session.startedAt,
    endedAt: ["completed", "cancelled"].includes(nextStatus) ? now : session.endedAt,
    updatedAt: now
  };
}

export function setAttendance(session, userId, status, options = {}) {
  safeId(userId, "Participante");
  if (!ATTENDANCE_STATUSES.has(status)) throw new TypeError("Presença inválida.");
  if (!session || !Array.isArray(session.attendees)) throw new TypeError("Sessão inválida.");
  const existing = session.attendees.find(item => item.userId === userId);
  if (!existing && options.canManage !== true) {
    throw new Error("Somente mestres podem adicionar participantes à sessão.");
  }
  const attendees = existing
    ? session.attendees.map(item => item.userId === userId ? { ...item, status } : item)
    : [...session.attendees, { userId, status, characterId: null, note: "" }];
  if (attendees.length > SESSION_LIMITS.attendees) throw new RangeError("Limite de participantes atingido.");
  return { ...session, attendees, updatedAt: options.now ?? session.updatedAt };
}

export function createSessionEvent({
  sessionId,
  campaignId,
  ownerId,
  createdBy,
  title,
  description,
  visibility = "campaign",
  category = "event",
  now = null
} = {}) {
  const safeVisibility = EVENT_VISIBILITY.has(visibility) ? visibility : "campaign";
  if (!["event", "combat", "discovery", "decision", "reward", "note"].includes(category)) {
    throw new TypeError("Categoria de evento inválida.");
  }
  const safeTitle = cleanText(title, SESSION_LIMITS.eventTitle);
  const safeDescription = cleanText(description, SESSION_LIMITS.eventDescription);
  if (!safeTitle || !safeDescription) throw new Error("O evento precisa de título e descrição.");
  return {
    sessionId: safeId(sessionId, "Sessão"),
    campaignId: safeId(campaignId, "Campanha"),
    ownerId: safeId(ownerId, "Proprietário"),
    createdBy: safeId(createdBy, "Criador do evento"),
    title: safeTitle,
    description: safeDescription,
    visibility: safeVisibility,
    category,
    createdAt: now
  };
}
