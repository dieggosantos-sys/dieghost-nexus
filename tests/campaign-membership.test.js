import test from "node:test";
import assert from "node:assert/strict";
import {
  createMembership, normalizeMembership, validateMembership,
  canAccessCampaign, getMemberRole, getMembershipPermissions,
  canManageMembers, canAssignRole, canReadContent, canEditContent,
  canViewSecret, assertMembershipInvariant, updateMembershipRole
} from "../src/campaigns/membership.js";

const members = [
  createMembership({ campaignId: "c1", userId: "owner", role: "owner" }),
  createMembership({ campaignId: "c1", userId: "gm", role: "gm" }),
  createMembership({ campaignId: "c1", userId: "co", role: "co_gm" }),
  createMembership({ campaignId: "c1", userId: "player", role: "player" }),
  createMembership({ campaignId: "c1", userId: "spectator", role: "spectator" }),
  createMembership({ campaignId: "c1", userId: "paused", role: "player", status: "suspended" })
];

test("normalizes memberships and rejects mismatched identity", () => {
  assert.equal(normalizeMembership(members[1], { campaignId: "c1", userId: "gm" }).role, "gm");
  assert.throws(() => normalizeMembership(members[1], { campaignId: "c2" }));
  assert.equal(validateMembership(members[0]).valid, true);
});

test("only active members access the campaign", () => {
  assert.equal(canAccessCampaign(members, "player"), true);
  assert.equal(canAccessCampaign(members, "paused"), false);
  assert.equal(canAccessCampaign(members, "outsider"), false);
  assert.equal(getMemberRole(members, "paused"), null);
});

test("role permissions and safe role assignment are enforced", () => {
  assert.equal(canManageMembers(members, "gm"), true);
  assert.equal(canAssignRole(members, "gm", "player"), true);
  assert.equal(canAssignRole(members, "gm", "co_gm"), false);
  assert.equal(canAssignRole(members, "player", "spectator"), false);
  assert.equal(canAssignRole(members, "owner", "co_gm"), true);
  assert.equal(canAssignRole(members, "owner", "owner"), false);
  assert.equal(getMembershipPermissions(members, "paused")["campaign.view"], false);
});

test("content visibility distinguishes public, players, GM and private", () => {
  assert.equal(canReadContent(members, "player", { visibility: "public" }), true);
  assert.equal(canReadContent(members, "player", { visibility: "players" }), true);
  assert.equal(canReadContent(members, "spectator", { visibility: "players" }), true);
  assert.equal(canReadContent(members, "player", { visibility: "gm" }), false);
  assert.equal(canReadContent(members, "gm", { visibility: "gm" }), true);
  assert.equal(canReadContent(members, "player", { visibility: "private", allowedUserIds: ["player"] }), true);
  assert.equal(canReadContent(members, "player", { visibility: "private" }), false);
});

test("content edits and secret access are restricted", () => {
  assert.equal(canEditContent(members, "owner", {}), true);
  assert.equal(canEditContent(members, "player", { createdBy: "player" }), false);
  assert.equal(canEditContent(members, "gm", {}), true);
  assert.equal(canViewSecret(members, "co", {}), true);
  assert.equal(canViewSecret(members, "player", {}), false);
  assert.equal(canViewSecret(members, "player", { allowedUserIds: ["player"] }), true);
});

test("owner invariant prevents duplicate or missing owners", () => {
  assert.equal(assertMembershipInvariant(members.slice(0, 5), "owner"), true);
  assert.throws(() => assertMembershipInvariant(members.slice(1, 5), "owner"));
  assert.throws(() => assertMembershipInvariant([...members.slice(0, 5), members[0]], "owner"));
});

test("role changes cannot downgrade owner or escalate GM", () => {
  assert.throws(() => updateMembershipRole(members, "gm", "co", "gm"));
  assert.throws(() => updateMembershipRole(members, "owner", "owner", "player"));
  const updated = updateMembershipRole(members, "owner", "player", "co_gm");
  assert.equal(updated.find(item => item.userId === "player").role, "co_gm");
});
