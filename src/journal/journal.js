/**
 * DieGhost Nexus
 * Campaign Journal & Lore Engine
 * Version: 1.0.0
 *
 * Diário de campanha, lore, pistas, capítulos e segredos.
 * A filtragem aqui é de interface; Firestore deve impor acesso.
 */

export const JOURNAL_TYPES = Object.freeze([
  "session", "lore", "clue", "quest", "location",
  "character", "faction", "secret", "recap", "custom"
]);

export const JOURNAL_VISIBILITY = Object.freeze([
  "public", "participants", "gm_only", "revealed"
]);

const MAX_ENTRIES = 5000;
const clean = (value, max = 500) => String(value ?? "").trim().slice(0, max);
const id = () => globalThis.crypto?.randomUUID?.() ||
  `journal_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
const clone = value => structuredClone(value);

export function createJournalEntry(data = {}) {
  return {
    id: clean(data.id, 160) || id(),
    campaignId: clean(data.campaignId, 160),
    title: clean(data.title, 180) || "Nova anotação",
    content: clean(data.content, 50000),
    type: JOURNAL_TYPES.includes(data.type) ? data.type : "custom",
    visibility: JOURNAL_VISIBILITY.includes(data.visibility)
      ? data.visibility : "participants",
    revealed: Boolean(data.revealed),
    pinned: Boolean(data.pinned),
    archived: Boolean(data.archived),
    chapterId: clean(data.chapterId, 160),
    authorId: clean(data.authorId, 160),
    tags: Array.isArray(data.tags)
      ? [...new Set(data.tags.map(tag => clean(tag, 40).toLowerCase()).filter(Boolean))].slice(0, 40)
      : [],
    links: Array.isArray(data.links)
      ? data.links.slice(0, 100).map(link => ({
          type: clean(link?.type, 60),
          id: clean(link?.id, 160),
          label: clean(link?.label, 100)
        })).filter(link => link.type && link.id)
      : [],
    createdAt: Number.isFinite(Number(data.createdAt)) ? Number(data.createdAt) : Date.now(),
    updatedAt: Date.now()
  };
}

export function createJournalChapter(data = {}) {
  return {
    id: clean(data.id, 160) || id(),
    title: clean(data.title, 160) || "Novo capítulo",
    description: clean(data.description, 3000),
    order: Math.max(0, Math.floor(Number(data.order) || 0)),
    archived: Boolean(data.archived),
    createdAt: Number.isFinite(Number(data.createdAt)) ? Number(data.createdAt) : Date.now()
  };
}

export function createJournal(data = {}) {
  return {
    id: clean(data.id, 160) || id(),
    campaignId: clean(data.campaignId, 160),
    title: clean(data.title, 160) || "Diário da campanha",
    entries: Array.isArray(data.entries)
      ? data.entries.slice(0, MAX_ENTRIES).map(createJournalEntry) : [],
    chapters: Array.isArray(data.chapters)
      ? data.chapters.map(createJournalChapter) : [],
    updatedAt: Date.now()
  };
}

export function addJournalEntry(journal, data) {
  if (!journal || !Array.isArray(journal.entries)) throw new TypeError("Diário inválido.");
  if (journal.entries.length >= MAX_ENTRIES) throw new Error("Limite de anotações atingido.");
  const entry = createJournalEntry({ ...data, campaignId: journal.campaignId });
  if (journal.entries.some(item => item.id === entry.id)) throw new Error("Anotação duplicada.");
  const result = clone(journal);
  result.entries.push(entry);
  result.updatedAt = Date.now();
  return result;
}

export function updateJournalEntry(journal, entryId, changes = {}) {
  if (!journal || !Array.isArray(journal.entries)) throw new TypeError("Diário inválido.");
  const result = clone(journal);
  const index = result.entries.findIndex(entry => entry.id === entryId);
  if (index < 0) throw new Error("Anotação não encontrada.");
  const previous = result.entries[index];
  result.entries[index] = createJournalEntry({
    ...previous, ...changes, id: previous.id,
    campaignId: previous.campaignId, createdAt: previous.createdAt
  });
  result.updatedAt = Date.now();
  return result;
}

export function revealJournalEntry(journal, entryId, revealed = true) {
  return updateJournalEntry(journal, entryId, {
    revealed: Boolean(revealed),
    visibility: revealed ? "revealed" : "gm_only"
  });
}

export function archiveJournalEntry(journal, entryId, archived = true) {
  return updateJournalEntry(journal, entryId, { archived: Boolean(archived) });
}

export function addJournalChapter(journal, chapterData = {}) {
  if (!journal || !Array.isArray(journal.chapters)) throw new TypeError("Diário inválido.");
  const result = clone(journal);
  const chapter = createJournalChapter({ ...chapterData, order: result.chapters.length });
  if (result.chapters.some(item => item.id === chapter.id)) throw new Error("Capítulo duplicado.");
  result.chapters.push(chapter);
  result.updatedAt = Date.now();
  return result;
}

export function getVisibleJournalEntries(journal, viewer = {}) {
  const isGM = viewer.role === "owner" || viewer.role === "gm";
  return (journal?.entries || []).filter(entry => {
    if (entry.archived && !isGM) return false;
    if (entry.visibility === "gm_only") return isGM;
    if (entry.visibility === "revealed") return entry.revealed || isGM;
    return true;
  });
}

export function searchJournalEntries(journal, query, options = {}) {
  const term = clean(query, 200).toLowerCase();
  const entries = options.viewer
    ? getVisibleJournalEntries(journal, options.viewer)
    : (journal?.entries || []);
  return entries.filter(entry => {
    if (!term) return true;
    return entry.title.toLowerCase().includes(term) ||
      entry.content.toLowerCase().includes(term) ||
      entry.tags.some(tag => tag.includes(term));
  }).filter(entry => !options.type || entry.type === options.type)
    .filter(entry => !options.chapterId || entry.chapterId === options.chapterId)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
}

export function validateJournal(journal) {
  const errors = [];
  if (!journal || typeof journal !== "object") {
    return { valid: false, errors: ["Diário inválido."] };
  }
  if (!Array.isArray(journal.entries)) errors.push("Lista de anotações inválida.");
  if (!Array.isArray(journal.chapters)) errors.push("Lista de capítulos inválida.");
  const ids = new Set();
  for (const entry of journal.entries || []) {
    if (!entry?.id || ids.has(entry.id)) errors.push("ID de anotação ausente ou duplicado.");
    ids.add(entry?.id);
    if (!JOURNAL_TYPES.includes(entry?.type)) errors.push("Tipo de anotação inválido.");
    if (!JOURNAL_VISIBILITY.includes(entry?.visibility)) errors.push("Visibilidade inválida.");
  }
  return { valid: errors.length === 0, errors };
}
