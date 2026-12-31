import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  buildInvitationAcceptance,
  hashInvitationToken
} from "../functions/src/invitation-core.js";

const token = "a".repeat(64);
const tokenHash = createHash("sha256").update(token).digest("hex");
const fixture = () => ({
  campaignId: "campaign-1",
  userId: "player-1",
  token,
  campaign: { ownerId: "owner-1", status: "active" },
  invitation: {
    campaignId: "campaign-1",
    createdBy: "gm-1",
    role: "player",
    tokenHash,
    status: "active",
    uses: 0,
    maxUses: 2,
    expiresAt: 5000
  },
  now: 1000
});

test("server validates the token and builds a membership without storing the raw token", () => {
  const accepted = buildInvitationAcceptance(fixture());
  assert.equal(accepted.membership.userId, "player-1");
  assert.equal(accepted.membership.role, "player");
  assert.equal(accepted.membership.ownerId, "owner-1");
  assert.equal(accepted.invitationUpdate.uses, 1);
  assert.equal(accepted.invitationUpdate.status, "active");
  assert.equal(Object.hasOwn(accepted.membership, "token"), false);
  assert.equal(Object.hasOwn(accepted.membership, "tokenHash"), false);
});

test("last allowed use exhausts the invitation atomically", () => {
  const input = fixture();
  input.invitation.uses = 1;
  const accepted = buildInvitationAcceptance(input);
  assert.equal(accepted.invitationUpdate.uses, 2);
  assert.equal(accepted.invitationUpdate.status, "exhausted");
});

test("rejects mismatched tokens, expired invites, duplicate members and invalid roles", () => {
  const mismatch = fixture();
  mismatch.token = "b".repeat(64);
  assert.throws(() => buildInvitationAcceptance(mismatch), /Token/);

  const expired = fixture();
  expired.now = 5000;
  assert.throws(() => buildInvitationAcceptance(expired), /expirado/);

  const duplicate = fixture();
  duplicate.memberExists = true;
  assert.throws(() => buildInvitationAcceptance(duplicate), /associação/);

  const invalidRole = fixture();
  invalidRole.invitation.role = "owner";
  assert.throws(() => buildInvitationAcceptance(invalidRole), /Cargo/);
});

test("rejects revoked, exhausted, malformed and archived records", () => {
  const revoked = fixture();
  revoked.invitation.status = "revoked";
  assert.throws(() => buildInvitationAcceptance(revoked), /ativo/);

  const exhausted = fixture();
  exhausted.invitation.uses = 2;
  assert.throws(() => buildInvitationAcceptance(exhausted), /esgotado/);

  const archived = fixture();
  archived.campaign.status = "archived";
  assert.throws(() => buildInvitationAcceptance(archived), /arquivada/);

  assert.throws(() => hashInvitationToken("too-short"), /Token/);
});
