import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import {
  doc,
  setDoc,
  updateDoc
} from "firebase/firestore";
import {
  deleteObject,
  getBytes,
  ref,
  uploadBytes
} from "firebase/storage";

const PROJECT_ID = "demo-dieghost-nexus";
const CAMPAIGN_ID = "campaign-1";
const OWNER_ID = "owner-1";
const FILES = {
  player: {
    id: "file-1",
    uploaderId: "player-1",
    category: "documents",
    visibility: "campaign",
    name: "shared.pdf",
    contentType: "application/pdf",
    size: 4
  },
  gm: {
    id: "gm-file",
    uploaderId: "gm-1",
    category: "media",
    visibility: "gm",
    name: "gm-audio.pdf",
    contentType: "application/pdf",
    size: 4
  },
  pending: {
    id: "pending-file",
    uploaderId: "player-1",
    category: "documents",
    visibility: "campaign",
    name: "cancelled.pdf",
    contentType: "application/pdf",
    size: 4
  }
};
let env;

function storageFor(uid) {
  return env.authenticatedContext(uid).storage();
}

function filePath(file) {
  return `campaigns/${CAMPAIGN_ID}/users/${file.uploaderId}/${file.category}/${file.id}_${file.name}`;
}

function uploadMetadata(file) {
  return {
    campaignId: CAMPAIGN_ID,
    fileId: file.id,
    uploadedBy: file.uploaderId,
    category: file.category,
    originalName: file.name
  };
}

async function seedFile(db, file) {
  await setDoc(doc(db, "campaigns", CAMPAIGN_ID, "files", file.id), {
    campaignId: CAMPAIGN_ID,
    ownerId: OWNER_ID,
    uploadedBy: file.uploaderId,
    category: file.category,
    visibility: file.visibility,
    path: filePath(file),
    name: file.name,
    contentType: file.contentType,
    size: file.size,
    status: "uploading",
    createdAt: new Date(),
    updatedAt: new Date()
  });
}

async function seedCampaign() {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "campaigns", CAMPAIGN_ID), {
      ownerId: OWNER_ID,
      status: "active",
      visibility: "private",
      name: "Storage Rules Test"
    });
    for (const [uid, role] of [["player-1", "player"], ["gm-1", "gm"]]) {
      await setDoc(doc(db, "campaigns", CAMPAIGN_ID, "members", uid), {
        campaignId: CAMPAIGN_ID,
        userId: uid,
        ownerId: OWNER_ID,
        role,
        status: "active"
      });
    }
    await seedFile(db, FILES.player);
    await seedFile(db, FILES.gm);
    await seedFile(db, FILES.pending);
  });
}

before(async () => {
  const [storageRules, firestoreRules] = await Promise.all([
    readFile(new URL("../../storage.rules", import.meta.url), "utf8"),
    readFile(new URL("../../firestore.rules", import.meta.url), "utf8")
  ]);
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: firestoreRules,
      host: "127.0.0.1",
      port: 8080
    },
    storage: {
      rules: storageRules,
      host: "127.0.0.1",
      port: 9199
    }
  });
});

beforeEach(async () => {
  await Promise.all([env.clearStorage(), env.clearFirestore()]);
  await seedCampaign();
});

after(async () => {
  await env?.cleanup();
});

test("personal files can be listed, read and changed only by their owner", async () => {
  const file = new Uint8Array([1, 2, 3, 4]);
  const playerRef = ref(storageFor("player-1"), "users/player-1/documents/private.pdf");
  await assertSucceeds(uploadBytes(playerRef, file, {
    contentType: "application/pdf",
    customMetadata: { uploadedBy: "player-1", category: "documents" }
  }));
  await assertSucceeds(getBytes(playerRef));
  await assertSucceeds(uploadBytes(playerRef, new Uint8Array([4, 3, 2, 1]), {
    contentType: "application/pdf",
    customMetadata: { uploadedBy: "player-1", category: "documents" }
  }));
  await assertFails(getBytes(ref(storageFor("gm-1"), "users/player-1/documents/private.pdf")));
  await assertFails(uploadBytes(
    ref(storageFor("gm-1"), "users/player-1/documents/impersonated.pdf"),
    file,
    {
      contentType: "application/pdf",
      customMetadata: { uploadedBy: "player-1", category: "documents" }
    }
  ));
});

test("campaign uploads require matching pending metadata and remain private at the Storage layer", async () => {
  const file = new Uint8Array([5, 6, 7, 8]);
  const metadata = uploadMetadata(FILES.player);
  const playerRef = ref(storageFor("player-1"), filePath(FILES.player));

  await assertSucceeds(uploadBytes(playerRef, file, {
    contentType: FILES.player.contentType,
    customMetadata: metadata
  }));

  // Campaign downloads must use the signed-URL Cloud Function, never direct Storage reads.
  await assertFails(getBytes(playerRef));
  await assertFails(getBytes(ref(storageFor("gm-1"), filePath(FILES.player))));

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await updateDoc(doc(db, "campaigns", CAMPAIGN_ID, "files", FILES.player.id), {
      status: "ready",
      updatedAt: new Date()
    });
  });

  await assertFails(deleteObject(playerRef));
  await assertFails(getBytes(playerRef));
});

test("a campaign upload can be rolled back only while its metadata remains pending", async () => {
  const file = new Uint8Array([9, 8, 7, 6]);
  const pendingRef = ref(storageFor("player-1"), filePath(FILES.pending));
  await assertSucceeds(uploadBytes(pendingRef, file, {
    contentType: FILES.pending.contentType,
    customMetadata: uploadMetadata(FILES.pending)
  }));
  await assertSucceeds(deleteObject(pendingRef));
});

test("campaign uploads reject impersonation and keep GM-only uploads restricted", async () => {
  const file = new Uint8Array([1, 2, 3, 4]);

  await assertFails(uploadBytes(
    ref(storageFor("outsider-1"), filePath(FILES.player)),
    file,
    {
      contentType: FILES.player.contentType,
      customMetadata: uploadMetadata(FILES.player)
    }
  ));

  await assertFails(uploadBytes(
    ref(storageFor("player-1"), filePath(FILES.gm)),
    file,
    {
      contentType: FILES.gm.contentType,
      customMetadata: uploadMetadata(FILES.gm)
    }
  ));

  const gmRef = ref(storageFor("gm-1"), filePath(FILES.gm));
  await assertSucceeds(uploadBytes(gmRef, file, {
    contentType: FILES.gm.contentType,
    customMetadata: uploadMetadata(FILES.gm)
  }));

  // Once finalized, a campaign object can only be removed by the trusted callable.
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(
      doc(context.firestore(), "campaigns", CAMPAIGN_ID, "files", FILES.gm.id),
      { status: "ready", updatedAt: new Date() }
    );
  });
  await assertFails(deleteObject(gmRef));
});

test("Storage rejects unsupported file types and files larger than 50 MB", async () => {
  await assertFails(uploadBytes(
    ref(storageFor("player-1"), "users/player-1/media/script.js"),
    new Uint8Array([1, 2, 3]),
    {
      contentType: "application/javascript",
      customMetadata: { uploadedBy: "player-1", category: "media" }
    }
  ));
  await assertFails(uploadBytes(
    ref(storageFor("player-1"), "users/player-1/media/large.pdf"),
    new Uint8Array(50 * 1024 * 1024 + 1),
    {
      contentType: "application/pdf",
      customMetadata: { uploadedBy: "player-1", category: "media" }
    }
  ));
});
