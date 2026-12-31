import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import {
  deleteObject,
  getBytes,
  ref,
  uploadBytes
} from "firebase/storage";

const PROJECT_ID = "demo-dieghost-nexus-storage";
const CAMPAIGN_ID = "storage-campaign";
let env;

function membership(userId, role) {
  return {
    campaignId: CAMPAIGN_ID,
    userId,
    ownerId: "owner-1",
    role,
    status: "active",
    overrides: {},
    createdBy: "owner-1",
    invitedBy: "",
    joinedAt: 1000,
    updatedAt: 1000
  };
}

async function seed() {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "campaigns", CAMPAIGN_ID), {
      name: "Storage campaign",
      ownerId: "owner-1",
      status: "active",
      visibility: "private"
    });
    for (const [uid, role] of [
      ["owner-1", "owner"],
      ["gm-1", "gm"],
      ["player-1", "player"],
      ["spectator-1", "spectator"]
    ]) {
      await setDoc(
        doc(db, "campaigns", CAMPAIGN_ID, "members", uid),
        membership(uid, role)
      );
    }
  });
}

function storageFor(uid) {
  return env.authenticatedContext(uid).storage();
}

before(async () => {
  const rules = await readFile(new URL("../../storage.rules", import.meta.url), "utf8");
  const firestoreRules = await readFile(new URL("../../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: firestoreRules,
      host: "127.0.0.1",
      port: 8080
    },
    storage: {
      rules,
      host: "127.0.0.1",
      port: 9199
    }
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await seed();
});

after(async () => {
  await env?.cleanup();
});

test("personal storage paths are private to the owning account", async () => {
  const file = new Uint8Array([1, 2, 3, 4]);
  const ownerStorage = storageFor("player-1");
  const ownerRef = ref(ownerStorage, "users/player-1/documents/private.pdf");
  await assertSucceeds(uploadBytes(ownerRef, file, { contentType: "application/pdf" }));
  await assertSucceeds(getBytes(ownerRef));
  await assertFails(getBytes(ref(storageFor("gm-1"), "users/player-1/documents/private.pdf")));
  await assertFails(uploadBytes(
    ref(storageFor("gm-1"), "users/player-1/documents/impersonated.pdf"),
    file,
    { contentType: "application/pdf" }
  ));
});

test("active campaign players may upload shared content but cannot delete it", async () => {
  const file = new Uint8Array([5, 6, 7, 8]);
  const playerRef = ref(
    storageFor("player-1"),
    `campaigns/${CAMPAIGN_ID}/documents/shared.pdf`
  );
  await assertSucceeds(uploadBytes(playerRef, file, { contentType: "application/pdf" }));
  await assertSucceeds(getBytes(ref(
    storageFor("gm-1"),
    `campaigns/${CAMPAIGN_ID}/documents/shared.pdf`
  )));
  await assertFails(deleteObject(playerRef));
  await assertFails(getBytes(ref(
    storageFor("outsider"),
    `campaigns/${CAMPAIGN_ID}/documents/shared.pdf`
  )));
});

test("spectators cannot upload and managers can delete campaign files", async () => {
  const file = new Uint8Array([9, 10, 11]);
  await assertFails(uploadBytes(
    ref(storageFor("spectator-1"), `campaigns/${CAMPAIGN_ID}/media/forbidden.bin`),
    file,
    { contentType: "application/pdf" }
  ));

  const gmRef = ref(
    storageFor("gm-1"),
    `campaigns/${CAMPAIGN_ID}/media/gm-file.pdf`
  );
  await assertSucceeds(uploadBytes(gmRef, file, { contentType: "application/pdf" }));
  await assertSucceeds(deleteObject(gmRef));
});

test("storage rejects unsupported content types", async () => {
  await assertFails(uploadBytes(
    ref(storageFor("player-1"), "users/player-1/media/script.js"),
    new Uint8Array([1, 2, 3]),
    { contentType: "application/javascript" }
  ));
});
