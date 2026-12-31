import test from "node:test";
import assert from "node:assert/strict";
import {
  addAgendaItem,
  addSessionNote,
  addSessionParticipant,
  completeAgendaItem,
  createSession,
  getSessionProgress,
  getVisibleSessionNotes,
  reorderAgenda,
  transitionSession,
  updateAttendance,
  validateSession
} from "../src/sessions/sessions.js";

test("session defaults and validation are consistent", () => {
  const session = createSession({ campaignId: "c1", title: "Session Zero" });
  assert.equal(session.status, "planned");
  assert.equal(session.participants.length, 0);
  assert.equal(validateSession(session).valid, true);
});

test("session lifecycle records start and completion duration", () => {
  const live = transitionSession(createSession({ title: "Test" }), "live", 1000);
  assert.equal(live.startedAt, 1000);
  const done = transitionSession(live, "completed", 181000);
  assert.equal(done.endedAt, 181000);
  assert.equal(done.durationMinutes, 3);
  assert.throws(() => transitionSession(done, "live"), /Transição/);
});

test("participants are unique and attendance can be updated", () => {
  const session = addSessionParticipant(createSession(), {
    id: "p1", userId: "u1", name: "Player"
  });
  assert.throws(() => addSessionParticipant(session, {
    id: "p2", userId: "u1", name: "Duplicate"
  }), /já está/);
  const changed = updateAttendance(session, "p1", "present");
  assert.equal(changed.participants[0].attendance, "present");
  assert.throws(() => updateAttendance(changed, "p1", "maybe"), /Presença/);
});

test("agenda supports completion, ordering and progress", () => {
  let session = createSession();
  session = addAgendaItem(session, { id: "a", title: "Intro" });
  session = addAgendaItem(session, { id: "b", title: "Boss" });
  session = completeAgendaItem(session, "b");
  assert.deepEqual(getSessionProgress(session), {
    total: 2, completed: 1, remaining: 1, percentage: 50
  });
  session = reorderAgenda(session, ["b", "a"]);
  assert.equal(session.agenda[0].id, "b");
  assert.throws(() => reorderAgenda(session, ["b", "b"]), /todos os tópicos/);
});

test("private GM notes are hidden from players", () => {
  let session = createSession();
  session = addSessionNote(session, {
    id: "secret", title: "Plot twist", content: "Secret", visibility: "gm_only"
  });
  session = addSessionNote(session, {
    id: "public", title: "Recap", content: "Visible", visibility: "participants"
  });
  assert.deepEqual(getVisibleSessionNotes(session, { role: "player" }).map(n => n.id), ["public"]);
  assert.equal(getVisibleSessionNotes(session, { role: "gm" }).length, 2);
});

test("invalid session structures are rejected", () => {
  assert.equal(validateSession({ title: "", status: "unknown" }).valid, false);
});
