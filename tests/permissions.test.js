import test from "node:test";
import assert from "node:assert/strict";
import {
  CAMPAIGN_ROLES,
  canAccessCampaign,
  createInvite,
  createMembership,
  explainPermission,
  getRolePermissions,
  hasCampaignPermission,
  isInviteUsable,
  listEffectivePermissions
} from "../src/permissions/permissions.js";

const campaign = { id: "camp-1", ownerId: "owner-1", visibility: "invite" };
const member = createMembership({
  id: "member-1", campaignId: "camp-1", userId: "player-1",
  role: CAMPAIGN_ROLES.PLAYER, status: "active"
});

test("owner always has campaign management permissions", () => {
  assert.equal(hasCampaignPermission({
    campaign, userId: "owner-1", permission: "campaign.delete"
  }), true);
});

test("private and invite campaigns reject non-members", () => {
  assert.equal(canAccessCampaign({ campaign, userId: "stranger" }), false);
  assert.equal(canAccessCampaign({ campaign, userId: "player-1", membership: member }), true);
});

test("public campaign grants viewing but not editing", () => {
  const publicCampaign = { ...campaign, visibility: "public" };
  assert.equal(canAccessCampaign({ campaign: publicCampaign, userId: "visitor" }), true);
  assert.equal(hasCampaignPermission({
    campaign: publicCampaign, userId: "visitor", permission: "campaign.edit"
  }), false);
});

test("suspended and pending memberships have no permissions", () => {
  for (const status of ["pending", "suspended", "removed"]) {
    const inactive = { ...member, status };
    assert.equal(canAccessCampaign({ campaign, userId: "player-1", membership: inactive }), false);
  }
});

test("role permissions and explicit overrides work", () => {
  assert.ok(getRolePermissions(CAMPAIGN_ROLES.GM).includes("maps.manage"));
  const restricted = { ...member, overrides: { "maps.view": false, "maps.manage": true } };
  assert.equal(hasCampaignPermission({
    campaign, userId: "player-1", membership: restricted, permission: "maps.view"
  }), false);
  assert.equal(hasCampaignPermission({
    campaign, userId: "player-1", membership: restricted, permission: "maps.manage"
  }), true);
});

test("membership normalization drops unknown and malformed overrides", () => {
  const normalized = createMembership({
    ...member,
    overrides: { "campaign.delete": "yes", "unknown.permission": true, "maps.view": false }
  });
  assert.deepEqual(normalized.overrides, { "maps.view": false });
});

test("permission explanations identify why access was denied", () => {
  assert.deepEqual(explainPermission({
    campaign, userId: "stranger", permission: "maps.view"
  }), { allowed: false, reason: "not_a_member" });
});

test("invites validate email, role and expiry", () => {
  const invite = createInvite({
    campaignId: "camp-1", invitedBy: "owner-1",
    email: " Player@Example.com ", role: CAMPAIGN_ROLES.PLAYER,
    expiresAt: 2000
  });
  assert.equal(invite.email, "player@example.com");
  assert.equal(isInviteUsable(invite, 1000), true);
  assert.equal(isInviteUsable(invite, 2000), false);
  assert.throws(() => createInvite({
    campaignId: "camp-1", invitedBy: "owner-1", email: "invalid"
  }), /E-mail/);
  assert.throws(() => createInvite({
    campaignId: "camp-1", invitedBy: "owner-1",
    email: "ok@example.com", role: CAMPAIGN_ROLES.OWNER
  }), /Cargo/);
});

test("effective permission list only contains granted permissions", () => {
  const permissions = listEffectivePermissions({
    campaign, userId: "player-1", membership: member
  });
  assert.ok(permissions.includes("tokens.move_own"));
  assert.ok(!permissions.includes("campaign.delete"));
});
