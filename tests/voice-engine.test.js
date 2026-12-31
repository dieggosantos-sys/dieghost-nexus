import test from "node:test";
import assert from "node:assert/strict";
import {
  VOICE_LIMITS,
  canJoinVoiceRoom,
  createPeerKey,
  isStaleVoiceParticipant,
  normalizeVoiceError,
  shouldInitiateOffer
} from "../src/voice/voice-engine.js";

test("peer keys are deterministic and reject self connections", () => {
  assert.equal(createPeerKey("user-b", "user-a"), "user-a__user-b");
  assert.equal(createPeerKey("user-a", "user-b"), createPeerKey("user-b", "user-a"));
  assert.throws(() => createPeerKey("user-a", "user-a"));
  assert.throws(() => createPeerKey("", "user-b"));
});

test("only active campaign members can join voice rooms", () => {
  const campaign = { status: "active" };
  const membership = { userId: "user-a", status: "active", role: "player" };
  assert.equal(canJoinVoiceRoom({ userId: "user-a", membership, campaign }), true);
  assert.equal(canJoinVoiceRoom({
    userId: "user-a",
    membership: { ...membership, status: "suspended" },
    campaign
  }), false);
  assert.equal(canJoinVoiceRoom({
    userId: "other",
    membership,
    campaign
  }), false);
  assert.equal(canJoinVoiceRoom({
    userId: "user-a",
    membership,
    campaign: { status: "archived" }
  }), false);
});

test("offer ownership is deterministic so each peer pair has one offerer", () => {
  assert.equal(shouldInitiateOffer("user-a", "user-b"), true);
  assert.equal(shouldInitiateOffer("user-b", "user-a"), false);
  assert.throws(() => shouldInitiateOffer("same", "same"));
});

test("voice presence expires stale participants", () => {
  assert.equal(isStaleVoiceParticipant({ lastSeen: 1000 }, 1000 + VOICE_LIMITS.staleAfterMs + 1), true);
  assert.equal(isStaleVoiceParticipant({ lastSeen: 1000 }, 1000 + VOICE_LIMITS.staleAfterMs - 1), false);
  assert.equal(isStaleVoiceParticipant({}), true);
});

test("microphone errors are translated into actionable messages", () => {
  assert.match(normalizeVoiceError({ name: "NotAllowedError" }), /Permita/);
  assert.match(normalizeVoiceError({ name: "NotFoundError" }), /microfone/);
});
