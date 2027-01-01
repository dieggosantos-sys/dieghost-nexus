import test from "node:test";
import assert from "node:assert/strict";
import {
  buildModuleWriteMetadata,
  canEditModuleRecord,
  getModuleVisibilityValues,
  isModuleRecordInScope,
  normalizeModuleRecordData
} from "../src/modules/module-scope-engine.js";

const user = { uid: "player-1" };
const campaign = {
  id: "campaign-1",
  ownerId: "owner-1",
  membershipRole: "player"
};

test("personal and campaign scopes do not mix records", () => {
  const personal = { id: "p1", ownerId: "player-1" };
  const shared = {
    id: "s1",
    ownerId: "owner-1",
    campaignId: "campaign-1",
    createdBy: "player-1"
  };
  assert.equal(isModuleRecordInScope(personal, { userId: user.uid }), true);
  assert.equal(isModuleRecordInScope(shared, { userId: user.uid }), false);
  assert.equal(isModuleRecordInScope(shared, { userId: user.uid, campaign }), true);
});

test("campaign editors can edit shared data while players can edit only their own records", () => {
  const own = { id: "own", ownerId: "owner-1", campaignId: "campaign-1", createdBy: "player-1" };
  const other = { id: "other", ownerId: "owner-1", campaignId: "campaign-1", createdBy: "gm-1" };
  assert.equal(canEditModuleRecord(own, { userId: user.uid, campaign }), true);
  assert.equal(canEditModuleRecord(other, { userId: user.uid, campaign }), false);
  assert.equal(canEditModuleRecord(other, {
    userId: "gm-1",
    campaign: { ...campaign, membershipRole: "gm" }
  }), true);
  assert.equal(canEditModuleRecord(own, {
    userId: "watcher",
    campaign: { ...campaign, membershipRole: "spectator" }
  }), false);
});

test("write metadata associates new campaign rows with their owner and creator", () => {
  assert.deepEqual(buildModuleWriteMetadata({ user, campaign }), {
    campaignId: "campaign-1",
    ownerId: "owner-1",
    createdBy: "player-1",
    visibility: "campaign"
  });
  assert.deepEqual(buildModuleWriteMetadata({ user }), {
    ownerId: "player-1",
    createdBy: "player-1",
    visibility: "private"
  });
  assert.throws(() => buildModuleWriteMetadata({
    user,
    campaign: { ...campaign, membershipRole: "spectator" }
  }), /cargo/);
});

test("visibility query values are safe for each campaign role", () => {
  assert.ok(getModuleVisibilityValues("gm").includes("gm"));
  assert.ok(!getModuleVisibilityValues("player").includes("gm"));
  assert.ok(!getModuleVisibilityValues("spectator").includes("hidden"));
});

test("form data normalization validates numbers, lengths and required names", () => {
  const fields = [
    ["name", "Name", "text", true],
    ["weight", "Weight", "number"],
    ["description", "Description", "textarea"]
  ];
  assert.deepEqual(normalizeModuleRecordData({
    name: "Potion",
    weight: "2.5",
    description: "Heals."
  }, fields), {
    name: "Potion",
    weight: 2.5,
    description: "Heals."
  });
  assert.throws(() => normalizeModuleRecordData({
    name: "Potion", weight: "heavy"
  }, fields), /numérico/);
  assert.throws(() => normalizeModuleRecordData({
    name: " ".repeat(1), weight: 1
  }, fields), /nome/);
});
