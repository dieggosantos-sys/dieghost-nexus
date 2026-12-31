/**
 * DieGhost Nexus
 * Campaign Session Engine
 * Version: 1.0.0
 *
 * Motor local e independente para planejar e conduzir sessões.
 * Persistência remota e sincronização serão conectadas ao Firestore.
 */

export const SESSION_STATUSES = Object.freeze([
  "planned", "ready", "live", "paused", "completed", "cancelled"
]);

export const SESSION_VISIBILITIES = Object.freeze([
  "campaign", "participants", "gm_only"
]);

const MAX_PARTICIPANTS = 200;
const MAX_AGENDA_ITEMS = 300;
const MAX_NOTES = 1000;

const text = (value, max = 500) =>
  String(value ?? "").trim().slice(0, max);

const id = prefix =>
  globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

const finite = (value, fallback = 0) =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;

const clone = value => structuredClone(value);

export function createSessionParticipant(data = {}) {
  return {
    id: text(data.id, 160) || id("participant"),
    userId: text(data.userId, 160),
    characterId: text(data.characterId, 160),
    name: text(data.name, 100) || "Participante",
    role: ["gm", "player", "observer", "npc"].includes(data.role)
      ? data.role : "player",
    attendance: ["unknown", "present", "absent", "late"].includes(data.attendance)
      ? data.attendance : "unknown",
    joinedAt: data.joinedAt ?? null
  };
}

export function createAgendaItem(data = {}) {
  return {
    id: text(data.id, 160) || id("agenda"),
    title: text(data.title, 140) || "Novo tópico",
    description: text(data.description, 3000),
    order: Math.max(0, Math.floor(finite(data.order, 0))),
    completed: Boolean(data.completed),
    visibility: SESSION_VISIBILITIES.includes(data.visibility)
      ? data.visibility : "participants",
    estimatedMinutes: Math.max(0, Math.min(1440, Math.floor(finite(data.estimatedMinutes, 0)))),
    linkedEntityType: text(data.linkedEntityType, 60),
    linkedEntityId: text(data.linkedEntityId, 160)
  };
}

export function createSessionNote(data = {}) {
  return {
    id: text(data.id, 160) || id("note"),
    title: text(data.title, 140) || "Anotação",
    content: text(data.content, 12000),
    visibility: SESSION_VISIBILITIES.includes(data.visibility)
      ? data.visibility : "participants",
    authorId: text(data.authorId, 160),
    createdAt: finite(data.createdAt, Date.now()),
    updatedAt: Date.now(),
    pinned: Boolean(data.pinned)
  };
}

export function createSession(data = {}) {
  const status = SESSION_STATUSES.includes(data.status) ? data.status : "planned";
  return {
    id: text(data.id, 160) || id("session"),
    campaignId: text(data.campaignId, 160),
    title: text(data.title, 160) || "Nova sessão",
    summary: text(data.summary, 5000),
    status,
    visibility: SESSION_VISIBILITIES.includes(data.visibility)
      ? data.visibility : "participants",
    scheduledAt: data.scheduledAt == null ? null : finite(data.scheduledAt, null),
    startedAt: data.startedAt == null ? null : finite(data.startedAt, null),
    endedAt: data.endedAt == null ? null : finite(data.endedAt, null),
    durationMinutes: Math.max(0, Math.floor(finite(data.durationMinutes, 0))),
    participants: Array.isArray(data.participants)
      ? data.participants.slice(0, MAX_PARTICIPANTS).map(createSessionParticipant) : [],
    agenda: Array.isArray(data.agenda)
      ? data.agenda.slice(0, MAX_AGENDA_ITEMS).map(createAgendaItem) : [],
    notes: Array.isArray(data.notes)
      ? data.notes.slice(0, MAX_NOTES).map(createSessionNote) : [],
    tags: Array.isArray(data.tags)
      ? [...new Set(data.tags.map(item => text(item, 40)).filter(Boolean))].slice(0, 50) : [],
    recap: text(data.recap, 12000),
    createdAt: finite(data.createdAt, Date.now()),
    updatedAt: Date.now(),
    createdBy: text(data.createdBy, 160)
  };
}

function requireSession(session) {
  if (!session || typeof session !== "object") {
    throw new TypeError("Sessão inválida.");
  }
}

export function transitionSession(session, nextStatus, now = Date.now()) {
  requireSession(session);
  if (!SESSION_STATUSES.includes(nextStatus)) {
    throw new TypeError("Estado de sessão inválido.");
  }

  const allowed = {
    planned: ["ready", "live", "cancelled"],
    ready: ["planned", "live", "cancelled"],
    live: ["paused", "completed"],
    paused: ["live", "completed"],
    completed: [],
    cancelled: []
  };

  if (!allowed[session.status]?.includes(nextStatus)) {
    throw new Error(`Transição não permitida: ${session.status} → ${nextStatus}`);
  }

  const result = clone(session);
  const timestamp = finite(now, Date.now());

  if (nextStatus === "live" && result.startedAt == null) {
    result.startedAt = timestamp;
  }
  if (nextStatus === "completed") {
    result.endedAt = timestamp;
    if (result.startedAt != null) {
      result.durationMinutes = Math.max(0, Math.floor((timestamp - result.startedAt) / 60000));
    }
  }
  result.status = nextStatus;
  result.updatedAt = timestamp;
  return result;
}

export function addSessionParticipant(session, participantData) {
  requireSession(session);
  const result = clone(session);
  if (result.participants.length >= MAX_PARTICIPANTS) {
    throw new Error("Limite de participantes atingido.");
  }
  const participant = createSessionParticipant(participantData);
  if (result.participants.some(item => item.id === participant.id ||
      (participant.userId && item.userId === participant.userId))) {
    throw new Error("Participante já está nesta sessão.");
  }
  result.participants.push(participant);
  result.updatedAt = Date.now();
  return result;
}

export function updateAttendance(session, participantId, attendance) {
  requireSession(session);
  if (!["unknown", "present", "absent", "late"].includes(attendance)) {
    throw new TypeError("Presença inválida.");
  }
  const result = clone(session);
  const participant = result.participants.find(item => item.id === participantId);
  if (!participant) throw new Error("Participante não encontrado.");
  participant.attendance = attendance;
  result.updatedAt = Date.now();
  return result;
}

export function addAgendaItem(session, itemData) {
  requireSession(session);
  const result = clone(session);
  if (result.agenda.length >= MAX_AGENDA_ITEMS) {
    throw new Error("Limite de tópicos atingido.");
  }
  const item = createAgendaItem({ ...itemData, order: result.agenda.length });
  if (result.agenda.some(existing => existing.id === item.id)) {
    throw new Error("Tópico duplicado.");
  }
  result.agenda.push(item);
  result.updatedAt = Date.now();
  return result;
}

export function completeAgendaItem(session, itemId, completed = true) {
  requireSession(session);
  const result = clone(session);
  const item = result.agenda.find(entry => entry.id === itemId);
  if (!item) throw new Error("Tópico não encontrado.");
  item.completed = Boolean(completed);
  result.updatedAt = Date.now();
  return result;
}

export function reorderAgenda(session, orderedIds = []) {
  requireSession(session);
  if (!Array.isArray(orderedIds) || orderedIds.length !== session.agenda.length ||
      new Set(orderedIds).size !== orderedIds.length) {
    throw new TypeError("A ordem deve conter todos os tópicos uma única vez.");
  }
  const byId = new Map(session.agenda.map(item => [item.id, item]));
  if (orderedIds.some(itemId => !byId.has(itemId))) {
    throw new TypeError("A ordem contém um tópico desconhecido.");
  }
  const result = clone(session);
  result.agenda = orderedIds.map((itemId, index) => ({
    ...byId.get(itemId), order: index
  }));
  result.updatedAt = Date.now();
  return result;
}

export function addSessionNote(session, noteData) {
  requireSession(session);
  const result = clone(session);
  if (result.notes.length >= MAX_NOTES) throw new Error("Limite de anotações atingido.");
  const note = createSessionNote(noteData);
  if (result.notes.some(item => item.id === note.id)) throw new Error("Anotação duplicada.");
  result.notes.push(note);
  result.updatedAt = Date.now();
  return result;
}

export function getVisibleSessionNotes(session, viewer = {}) {
  const isGM = viewer.role === "gm" || viewer.role === "owner";
  return (session?.notes || []).filter(note =>
    note.visibility !== "gm_only" || isGM
  );
}

export function getSessionProgress(session) {
  const total = session?.agenda?.length || 0;
  const completed = (session?.agenda || []).filter(item => item.completed).length;
  return {
    total,
    completed,
    remaining: Math.max(0, total - completed),
    percentage: total ? Math.round((completed / total) * 100) : 0
  };
}

export function validateSession(session) {
  const errors = [];
  if (!session || typeof session !== "object") {
    return { valid: false, errors: ["Sessão inválida."] };
  }
  if (!text(session.title, 160)) errors.push("A sessão precisa de um título.");
  if (!SESSION_STATUSES.includes(session.status)) errors.push("Estado inválido.");
  if (!Array.isArray(session.participants)) errors.push("Participantes inválidos.");
  if (!Array.isArray(session.agenda)) errors.push("Agenda inválida.");
  if (!Array.isArray(session.notes)) errors.push("Anotações inválidas.");
  if (session.endedAt != null && session.startedAt == null) {
    errors.push("Uma sessão encerrada precisa ter horário de início.");
  }
  return { valid: errors.length === 0, errors };
}
