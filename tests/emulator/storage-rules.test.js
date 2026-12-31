import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import {
  deleteObject,
  getBytes,
  ref,
  uploadBytes
} from "firebase/storage";

const PROJECT_ID = "demo-dieghost-nexus";
let env;

function storageFor(uid) {
  return env.authenticatedContext(uid).storage();
}

before(async () => {
  const rules = await readFile(new URL("../../storage.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    storage: {
      rules,
      host: "127.0.0.1",
      port: 9199
    }
  });
});

beforeEach(async () => {
  await env.clearStorage();
});

after(async () => {
  await env?.cleanup();
});

test("personal files are private and writable only by their owner", async () => {
  const file = new Uint8Array([1, 2, 3, 4]);
  const playerStorage = storageFor("player-1");
  const ownerRef = ref(playerStorage, "users/player-1/documents/private.pdf");
  await assertSucceeds(uploadBytes(ownerRef, file, { contentType: "application/pdf" }));
  await assertSucceeds(getBytes(ownerRef));
  await assertFails(getBytes(ref(storageFor("gm-1"), "users/player-1/documents/private.pdf")));
  await assertFails(uploadBytes(
    ref(storageFor("gm-1"), "users/player-1/documents/impersonated.pdf"),
    file,
    { contentType: "application/pdf" }
  ));
});

test("campaign uploads are private to the uploader at the Storage layer", async () => {
  const file = new Uint8Array([5, 6, 7, 8]);
  const playerRef = ref(
    storageFor("player-1"),
    "campaigns/campaign-1/users/player-1/documents/shared.pdf"
  );
  await assertSucceeds(uploadBytes(playerRef, file, { contentType: "application/pdf" }));
  await assertSucceeds(getBytes(playerRef));
  await assertFails(getBytes(ref(
    storageFor("gm-1"),
    "campaigns/campaign-1/users/player-1/documents/shared.pdf"
  )));
  await assertFails(deleteObject(ref(
    storageFor("gm-1"),
    "campaigns/campaign-1/users/player-1/documents/shared.pdf"
  )));
  await assertSucceeds(deleteObject(playerRef));
});

test("campaign paths cannot be impersonated or accessed by outsiders", async () => {
  const file = new Uint8Array([9, 10, 11]);
  await assertFails(uploadBytes(
    ref(storageFor("spectator-1"), "campaigns/campaign-1/users/player-1/media/forbidden.pdf"),
    file,
    { contentType: "application/pdf" }
  ));
  const gmRef = ref(
    storageFor("gm-1"),
    "campaigns/campaign-1/users/gm-1/media/gm-file.pdf"
  );
  await assertSucceeds(uploadBytes(gmRef, file, { contentType: "application/pdf" }));
  await assertSucceeds(deleteObject(gmRef));
});

test("storage rejects unsupported content types and files larger than 50 MB", async () => {
  const base = "users/player-1/media/";
  await assertFails(uploadBytes(
    ref(storageFor("player-1"), base + "script.js"),
    new Uint8Array([1, 2, 3]),
    { contentType: "application/javascript" }
  ));
  await assertFails(uploadBytes(
    ref(storageFor("player-1"), base + "large.pdf"),
    new Uint8Array(50 * 1024 * 1024 + 1),
    { contentType: "application/pdf" }
  ));
});
