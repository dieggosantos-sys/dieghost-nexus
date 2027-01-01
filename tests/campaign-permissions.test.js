import test from "node:test";
import assert from "node:assert/strict";
import {
  addCampaignMember,
  canCampaign,
  canViewCampaignContent,
  createCampaignAccess,
  removeCampaignMember,
  resolveCampaignPermissions,
  setCampaignMemberPermission,
  updateCampaignMemberRole,
  validateCampaignAccess
} from "../src/campaigns/permissions.js";

function setup() {
  let access = createCampaignAccess({ id: "campaign-1", ownerId: "owner" });
  access = addCampaignMember(access, "owner", "gm", "gm");
  access = addCampaignMember(access, "owner", "player", "player");
  access = addCampaignMember(access, "owner", "viewer", "spectator");
  return access;
}

test("campaign access starts with one immutable owner", () => {
  const access = createCampaignAccess({ ownerId: "owner" });
  assert.equal(validateCampaignAccess(access).valid, true);
  assert.equal(canCampaign(access, "owner", "campaign.delete"), true);
});

test("roles resolve different default permission sets", () => {
  const access = setup();
  assert.equal(canCampaign(access, "gm", "sessions.manage"), true);
  assert.equal(canCampaign(access, "gm", "campaign.delete"), false);
  assert.equal(canCampaign(access, "player", "dice.roll"), true);
  assert.equal(canCampaign(access, "player", "characters.create"), true);
  assert.equal(canCampaign(access, "player", "characters.editOwn"), true);
  assert.equal(canCampaign(access, "player", "characters.editAll"), false);
  assert.equal(canCampaign(access, "player", "content.delete"), false);
  assert.equal(canCampaign(access, "viewer", "characters.create"), false);
  assert.equal(canCampaign(access, "viewer", "maps.view"), true);
  assert.equal(canCampaign(access, "viewer", "combat.act"), false);
  assert.equal(canCampaign(access, "outsider", "campaign.view"), false);
});

test("members can only be invited by an authorized campaign manager", () => {
  const access = setup();
  assert.throws(() => addCampaignMember(access, "player", "new-user"), /gerenciar membros/);
  const updated = addCampaignMember(access, "gm", "new-user", "player");
  assert.equal(canCampaign(updated, "new-user", "dice.roll"), true);
  assert.throws(() => addCampaignMember(updated, "gm", "new-user"), /já participa/);
});

test("non-owner managers cannot grant elevated roles", () => {
  const access = setup();
  assert.throws(() => addCampaignMember(access, "gm", "new-gm", "gm"), /permissões elevadas/);
  assert.throws(() => addCampaignMember(access, "gm", "new-co", "co_gm"), /permissões elevadas/);
  assert.equal(canCampaign(addCampaignMember(access, "gm", "new-player", "player"), "new-player", "dice.roll"), true);
});

test("role changes require role-management permission", () => {
  const access = setup();
  assert.throws(() => updateCampaignMemberRole(access, "gm", "player", "co_gm"), /alterar cargos/);
  const updated = updateCampaignMemberRole(access, "owner", "player", "co_gm");
  assert.equal(canCampaign(updated, "player", "combat.manage"), true);
});

test("individual permission overrides are explicit and validated", () => {
  const access = setup();
  const updated = setCampaignMemberPermission(access, "owner", "player", "content.viewPrivate", true);
  assert.equal(canCampaign(updated, "player", "content.viewPrivate"), true);
  assert.throws(() => setCampaignMemberPermission(updated, "owner", "player", "unknown.permission", true), /desconhecida/);
});

test("owner cannot be removed or demoted", () => {
  const access = setup();
  assert.throws(() => removeCampaignMember(access, "owner", "owner"), /proprietário/);
  assert.throws(() => updateCampaignMemberRole(access, "owner", "owner", "player"), /proprietário/);
});

test("private and GM-only content visibility is role-aware", () => {
  const access = setup();
  assert.equal(canViewCampaignContent(access, "player", "public"), true);
  assert.equal(canViewCampaignContent(access, "player", "private"), false);
  assert.equal(canViewCampaignContent(access, "gm", "gm"), true);
  assert.equal(canViewCampaignContent(access, "viewer", "gm"), false);
  assert.equal(canViewCampaignContent(access, "outsider", "public"), false);
});

test("member removal and access validation work", () => {
  const access = removeCampaignMember(setup(), "owner", "viewer");
  assert.equal(resolveCampaignPermissions(access, "viewer")["campaign.view"], false);
  assert.equal(validateCampaignAccess(access).valid, true);
});
