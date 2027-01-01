import test from "node:test";
import assert from "node:assert/strict";
import { validateCampaignFileAccess } from "../functions/src/campaign-files-core.js";

const base = () => ({
  campaignId: "campaign-1",
  userId: "player-1",
  campaign: { ownerId: "owner-1", status: "active" },
  membership: {
    userId: "player-1",
    campaignId: "campaign-1",
    role: "player",
    status: "active"
  },
  metadata: {
    campaignId: "campaign-1",
    ownerId: "owner-1",
    uploadedBy: "gm-1",
    category: "documents",
    visibility: "campaign",
    path: "campaigns/campaign-1/users/gm-1/documents/file_report.pdf",
    size: 1024,
    contentType: "application/pdf",
    status: "ready",
    contentType: "application/pdf"
  },
  now: 1000
});

test("active campaign members can obtain short-lived links for campaign files", () => {
  const result = validateCampaignFileAccess(base());
  assert.equal(result.path, base().metadata.path);
  assert.equal(result.canDelete, false);
  assert.equal(result.expiresAt, 1000 + 15 * 60 * 1000);
});

test("GM-only files require a manager role unless the caller uploaded the file", () => {
  const input = base();
  input.metadata.visibility = "gm";
  assert.throws(() => validateCampaignFileAccess(input), /reservado/);

  input.membership.role = "gm";
  const manager = validateCampaignFileAccess(input);
  assert.equal(manager.canDelete, true);

  input.membership.role = "player";
  input.metadata.uploadedBy = "player-1";
  input.metadata.path = "campaigns/campaign-1/users/player-1/documents/private.pdf";
  const uploader = validateCampaignFileAccess(input);
  assert.equal(uploader.canDelete, true);
});

test("rejects suspended users, archived campaigns, wrong scopes and unsafe paths", () => {
  const suspended = base();
  suspended.membership.status = "suspended";
  assert.throws(() => validateCampaignFileAccess(suspended), /acesso ativo/);

  const archived = base();
  archived.campaign.status = "archived";
  assert.throws(() => validateCampaignFileAccess(archived), /arquivada/);

  const wrongCampaign = base();
  wrongCampaign.metadata.campaignId = "other";
  assert.throws(() => validateCampaignFileAccess(wrongCampaign), /não encontrado/);

  const unsafe = base();
  unsafe.metadata.path = "campaigns/campaign-1/users/other/../../secret";
  assert.throws(() => validateCampaignFileAccess(unsafe), /Caminho/);
});

test("pending campaign uploads cannot receive signed download links", () => {
  const input = base();
  input.metadata.status = "uploading";
  assert.throws(() => validateCampaignFileAccess(input), /finalizado/);
});

test("campaign file access rejects malformed uploader identifiers", () => {
  const input = base();
  input.metadata.uploadedBy = "../other";
  assert.throws(() => validateCampaignFileAccess(input), /Remetente/);
});
