import test from "node:test";
import assert from "node:assert/strict";
import {
  createInvitation, validateInvitation, consumeInvitation,
  revokeInvitation, hashInvitationToken
} from "../src/campaigns/invitations.js";

test("creates secure invitations with hashed token and default expiry", async () => {
  const { invitation, token } = await createInvitation({
    campaignId: "campaign-1", createdBy: "owner", role: "player"
  }, { now: 1000 });
  assert.equal(token.length, 64);
  assert.notEqual(invitation.tokenHash, token);
  assert.equal(invitation.tokenHash, await hashInvitationToken(token));
  assert.equal(invitation.expiresAt, 1000 + 7 * 24 * 60 * 60 * 1000);
  assert.equal((await validateInvitation(invitation, token, { now: 1001 })).valid, true);
});

test("rejects invalid roles, excessive expiry and invalid usage limits", async () => {
  await assert.rejects(createInvitation({ campaignId: "c", createdBy: "o", role: "owner" }));
  await assert.rejects(createInvitation({ campaignId: "c", createdBy: "o", maxUses: 0 }));
  await assert.rejects(createInvitation({ campaignId: "c", createdBy: "o", maxUses: 1001 }));
  await assert.rejects(createInvitation({ campaignId: "c", createdBy: "o", expiresAt: 91 * 24 * 60 * 60 * 1000 }, { now: 0 }));
});

test("enforces token matching, expiry, revocation and use limits", async () => {
  const { invitation, token } = await createInvitation({
    campaignId: "campaign-1", createdBy: "owner", role: "spectator", maxUses: 2,
    expiresAt: 5000
  }, { now: 1000 });
  assert.equal((await validateInvitation(invitation, "f".repeat(64), { now: 1100 })).reason, "invalid_token");
  assert.equal((await validateInvitation(invitation, token, { now: 5000 })).reason, "expired");
  const once = await consumeInvitation(invitation, token, { now: 1200 });
  assert.equal(once.uses, 1);
  assert.equal(once.status, "active");
  const twice = await consumeInvitation(once, token, { now: 1300 });
  assert.equal(twice.uses, 2);
  assert.equal(twice.status, "exhausted");
  assert.equal((await validateInvitation(twice, token, { now: 1400 })).reason, "inactive");
  assert.throws(() => revokeInvitation(invitation, "intruder"));
  const revoked = revokeInvitation(invitation, "owner", { now: 1500 });
  assert.equal(revoked.status, "revoked");

  const managerCreated = await createInvitation({
    campaignId: "campaign-1", createdBy: "gm-1", role: "player"
  });
  assert.throws(() => revokeInvitation(managerCreated.invitation, "owner"));
  const ownerRevoked = revokeInvitation(managerCreated.invitation, "owner", {
    isOwner: true,
    now: 1600
  });
  assert.equal(ownerRevoked.status, "revoked");
  assert.throws(() => revokeInvitation(managerCreated.invitation, "intruder", {
    isOwner: false
  }));
});

test("invitation records never store a raw token", async () => {
  const { invitation, token } = await createInvitation({ campaignId: "c", createdBy: "o" });
  assert.equal(Object.hasOwn(invitation, "token"), false);
  assert.equal(invitation.tokenHash, await hashInvitationToken(token));
});
