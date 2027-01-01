import test from "node:test";
import assert from "node:assert/strict";
import {
  addJournalChapter,
  addJournalEntry,
  archiveJournalEntry,
  createJournal,
  getVisibleJournalEntries,
  revealJournalEntry,
  searchJournalEntries,
  updateJournalEntry,
  validateJournal
} from "../src/journal/journal.js";

test("journal creates valid entries and chapters", () => {
  const journal = createJournal({ campaignId: "c1" });
  const withChapter = addJournalChapter(journal, { id: "ch1", title: "The Beginning" });
  const withEntry = addJournalEntry(withChapter, {
    id: "e1", title: "First clue", type: "clue", tags: ["Mysterious", "Door"]
  });
  assert.equal(validateJournal(withEntry).valid, true);
  assert.equal(withEntry.entries[0].tags[0], "mysterious");
});

test("GM-only and unrevealed entries stay hidden from players", () => {
  let journal = createJournal();
  journal = addJournalEntry(journal, { id: "secret", visibility: "gm_only" });
  journal = addJournalEntry(journal, { id: "reveal", visibility: "revealed", revealed: false });
  journal = addJournalEntry(journal, { id: "open", visibility: "participants" });
  assert.deepEqual(getVisibleJournalEntries(journal, { role: "player" }).map(e => e.id), ["open"]);
  assert.equal(getVisibleJournalEntries(journal, { role: "gm" }).length, 3);
});

test("co-GMs can read GM-only and unrevealed entries", () => {
  let journal = createJournal();
  journal = addJournalEntry(journal, { id: "gm-only", visibility: "gm_only" });
  journal = addJournalEntry(journal, { id: "unrevealed", visibility: "revealed", revealed: false });
  const visible = getVisibleJournalEntries(journal, { role: "co_gm" });
  assert.deepEqual(new Set(visible.map(entry => entry.id)), new Set(["gm-only", "unrevealed"]));
});

test("revealing and archiving entries update visibility", () => {
  let journal = createJournal();
  journal = addJournalEntry(journal, { id: "secret", visibility: "gm_only" });
  journal = revealJournalEntry(journal, "secret");
  assert.equal(getVisibleJournalEntries(journal, { role: "player" }).length, 1);
  journal = archiveJournalEntry(journal, "secret");
  assert.equal(getVisibleJournalEntries(journal, { role: "player" }).length, 0);
  assert.equal(getVisibleJournalEntries(journal, { role: "gm" }).length, 1);
});

test("entries can be updated without changing identity or creation time", () => {
  let journal = addJournalEntry(createJournal(), { id: "e1", title: "Old" });
  const createdAt = journal.entries[0].createdAt;
  journal = updateJournalEntry(journal, "e1", { title: "New" });
  assert.equal(journal.entries[0].title, "New");
  assert.equal(journal.entries[0].createdAt, createdAt);
  assert.throws(() => updateJournalEntry(journal, "missing", {}), /não encontrada/);
});

test("journal search filters text, tags, type and chapter", () => {
  let journal = createJournal();
  journal = addJournalEntry(journal, {
    id: "a", title: "Ancient Key", type: "clue", tags: ["vault"], chapterId: "ch1"
  });
  journal = addJournalEntry(journal, {
    id: "b", title: "Market", type: "location", tags: ["city"], chapterId: "ch2"
  });
  assert.equal(searchJournalEntries(journal, "vault")[0].id, "a");
  assert.equal(searchJournalEntries(journal, "", { type: "location" })[0].id, "b");
  assert.equal(searchJournalEntries(journal, "", { chapterId: "ch1" })[0].id, "a");
});

test("journal rejects duplicate entry IDs and invalid structures", () => {
  const journal = addJournalEntry(createJournal(), { id: "same" });
  assert.throws(() => addJournalEntry(journal, { id: "same" }), /duplicada/);
  assert.equal(validateJournal({ entries: [], chapters: [] }).valid, true);
});
