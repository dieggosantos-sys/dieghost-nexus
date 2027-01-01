import test from "node:test";
import assert from "node:assert/strict";
import {
  createSession,
  createSessionEvent,
  setAttendance,
  transitionSession
} from "../src/sessions/session-management-engine.js";

function session() {
  return createSession({
    campaignId: "campaign-1",
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "Session Zero",
    attendees: [{ userId: "player-1", status: "invited" }]
  });
}

test("session creation normalizes attendees and rejects duplicate identities", () => {
  const value = createSession({
    campaignId: "campaign-1",
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: " Session One ",
    attendees: [
      { userId: "player-1", status: "present" },
      { userId: "player-1", status: "late" }
    ]
  });
  assert.equal(value.title, "Session One");
  assert.equal(value.attendees.length, 1);
  assert.equal(value.attendees[0].status, "late");
});

test("session lifecycle follows scheduled, active, completed or cancelled transitions", () => {
  const scheduled = session();
  const active = transitionSession(scheduled, "active", 100);
  assert.equal(active.startedAt, 100);
  const completed = transitionSession(active, "completed", 200);
  assert.equal(completed.endedAt, 200);
  assert.throws(() => transitionSession(completed, "active", 300));
  assert.throws(() => transitionSession(scheduled, "completed", 300));
});

test("attendance changes require manager permission to add an attendee", () => {
  const value = session();
  const present = setAttendance(value, "player-1", "present", { now: 100 });
  assert.equal(present.attendees[0].status, "present");
  assert.throws(() => setAttendance(value, "player-2", "present"), /Somente mestres/);
  const added = setAttendance(value, "player-2", "invited", {
    canManage: true,
    now: 100
  });
  assert.equal(added.attendees.length, 2);
});

test("session event entries validate visibility and supported categories", () => {
  const event = createSessionEvent({
    sessionId: "session-1",
    campaignId: "campaign-1",
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "The map was found",
    description: "The group discovered a hidden passage.",
    visibility: "gm",
    category: "discovery",
    now: 100
  });
  assert.equal(event.visibility, "gm");
  assert.equal(event.category, "discovery");
  assert.throws(() => createSessionEvent({
    sessionId: "session-1",
    campaignId: "campaign-1",
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "Invalid",
    description: "Invalid",
    category: "javascript"
  }));
});
