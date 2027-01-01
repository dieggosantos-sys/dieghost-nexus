import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import {
  collection,
  collectionGroup,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  query,
  setDoc,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch
} from "firebase/firestore";

const PROJECT_ID = "demo-dieghost-nexus";
const CAMPAIGN_ID = "campaign-emulator";
let env;

const campaign = {
  name: "Campaign Emulator",
  ownerId: "owner-1",
  visibility: "private",
  status: "active",
  schemaVersion: 2
};

function membership(userId, role, status = "active") {
  return {
    campaignId: CAMPAIGN_ID,
    userId,
    ownerId: "owner-1",
    role,
    status,
    overrides: {},
    createdBy: "owner-1",
    invitedBy: "",
    joinedAt: 1000,
    updatedAt: 1000
  };
}

async function seed(data = {}) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "campaigns", CAMPAIGN_ID), data.campaign || campaign);
    for (const member of data.members || [
      membership("owner-1", "owner"),
      membership("gm-1", "gm"),
      membership("player-1", "player"),
      membership("suspended-1", "player", "suspended")
    ]) {
      await setDoc(
        doc(db, "campaigns", CAMPAIGN_ID, "members", member.userId),
        member
      );
      await setDoc(
        doc(db, "campaigns", CAMPAIGN_ID, "participants", member.userId),
        {
          campaignId: CAMPAIGN_ID,
          userId: member.userId,
          role: member.role,
          status: member.status,
          updatedAt: 1000
        }
      );
    }
    for (const invitation of data.invitations || []) {
      await setDoc(
        doc(db, "campaigns", CAMPAIGN_ID, "invitations", invitation.id),
        invitation.value
      );
    }
    for (const content of data.content || []) {
      await setDoc(doc(db, content.path), content.value);
    }
  });
}

function dbFor(uid) {
  return env.authenticatedContext(uid).firestore();
}

async function deleteObjectForFileTest(reference) {
  const snapshot = await getDoc(reference);
  if (!snapshot.exists()) throw new Error("File metadata not found.");
  await import("firebase/firestore").then(({ deleteDoc }) => deleteDoc(reference));
}

before(async () => {
  const rules = await readFile(new URL("../../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules }
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});

after(async () => {
  await env?.cleanup();
});

test("campaign maps can be created by content creators but Fog of War metadata is master-only", async () => {
  const playerDb = dbFor("player-1");
  const mapRef = doc(playerDb, "maps", "campaign-map-1");
  const map = {
    id: "campaign-map-1",
    name: "Old Fortress",
    description: "",
    type: "custom",
    visibility: "campaign",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    dimensions: { width: 1000, height: 800 },
    grid: { enabled: true, type: "square", size: 50 },
    background: { imageUrl: "", color: "#171923", fit: "contain" },
    settings: { showGrid: true, allowMovement: true },
    layers: [],
    regions: [],
    points: [],
    elements: [],
    metadata: {
      fogState: {
        enabled: true, width: 1000, height: 800, cellSize: 50,
        columns: 20, rows: 16, revealed: ["0:0"],
        visibilityMode: "shared", revealedByUser: {}, updatedAt: 1000
      }
    },
    createdAt: 1000,
    updatedAt: 1000,
    engineVersion: "4.0"
  };

  await assertSucceeds(setDoc(mapRef, map));
  await assertSucceeds(getDoc(mapRef));

  await assertFails(updateDoc(mapRef, {
    metadata: {
      fogState: {
        ...map.metadata.fogState,
        revealed: ["0:0", "1:0"],
        updatedAt: 2000
      }
    },
    updatedAt: 2000
  }));

  const managerRef = doc(dbFor("gm-1"), "maps", "campaign-map-1");
  await assertSucceeds(updateDoc(managerRef, {
    metadata: {
      fogState: {
        ...map.metadata.fogState,
        revealed: ["0:0", "1:0"],
        updatedAt: 2000
      }
    },
    updatedAt: 2000
  }));

  await assertFails(updateDoc(mapRef, { visibility: "gm", updatedAt: 3000 }));
});

test("personal map owners can persist their own Fog of War metadata", async () => {
  const ownerDb = dbFor("player-1");
  const mapRef = doc(ownerDb, "maps", "personal-map-1");
  const map = {
    id: "personal-map-1",
    name: "My Dungeon",
    description: "",
    type: "custom",
    visibility: "private",
    campaignId: null,
    ownerId: "player-1",
    createdBy: "player-1",
    dimensions: { width: 600, height: 400 },
    grid: { enabled: true, type: "square", size: 50 },
    background: { imageUrl: "", color: "#171923", fit: "contain" },
    settings: {},
    layers: [],
    regions: [],
    points: [],
    elements: [],
    metadata: {
      fogState: {
        enabled: true, width: 600, height: 400, cellSize: 50,
        columns: 12, rows: 8, revealed: [], visibilityMode: "shared",
        revealedByUser: {}, updatedAt: 1000
      }
    },
    createdAt: 1000,
    updatedAt: 1000,
    engineVersion: "4.0"
  };
  await assertSucceeds(setDoc(mapRef, map));
  await assertSucceeds(updateDoc(mapRef, {
    metadata: {
      fogState: {
        ...map.metadata.fogState,
        revealed: ["0:0"],
        updatedAt: 2000
      }
    },
    updatedAt: 2000
  }));
  await assertFails(getDoc(doc(dbFor("gm-1"), "maps", "personal-map-1")));
});

test("combat sessions are private by default and campaign encounters require combat managers", async () => {
  const playerDb = dbFor("player-1");
  const playerCombat = {
    name: "Private encounter",
    campaignId: "",
    visibility: "private",
    description: "",
    status: "preparing",
    round: 0,
    currentTurn: 0,
    participants: [],
    log: [],
    ownerId: "player-1",
    createdBy: "player-1",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  const privateRef = doc(playerDb, "combatSessions", "private-combat");
  await assertSucceeds(setDoc(privateRef, playerCombat));
  await assertSucceeds(getDoc(privateRef));
  await assertFails(getDoc(doc(dbFor("gm-1"), "combatSessions", "private-combat")));

  const managerCombat = {
    ...playerCombat,
    name: "Campaign encounter",
    campaignId: CAMPAIGN_ID,
    visibility: "gm",
    ownerId: "gm-1",
    createdBy: "gm-1",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  const managerRef = doc(dbFor("gm-1"), "combatSessions", "gm-combat");
  await assertSucceeds(setDoc(managerRef, managerCombat));
  await assertSucceeds(getDoc(doc(dbFor("owner-1"), "combatSessions", "gm-combat")));
  await assertFails(getDoc(doc(playerDb, "combatSessions", "gm-combat")));
  await assertFails(updateDoc(doc(playerDb, "combatSessions", "gm-combat"), {
    status: "active",
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(managerRef, {
    status: "active",
    round: 1,
    updatedAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(playerDb, "combatSessions", "spoofed-campaign-combat"), {
    ...managerCombat,
    ownerId: "player-1",
    createdBy: "player-1"
  }));
});

test("character records can be created and edited only by their owner", async () => {
  const ownerDb = dbFor("owner-1");
  const characterRef = doc(ownerDb, "characters", "character-1");
  const character = {
    name: "Kael",
    concept: "Investigador",
    race: "Humano",
    className: "Explorador",
    level: 1,
    campaignId: CAMPAIGN_ID,
    campaignName: "Campaign Emulator",
    description: "",
    sheetData: { attributes: { agility: 2 } },
    ownerId: "owner-1",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await assertSucceeds(setDoc(characterRef, character));
  await assertSucceeds(getDoc(characterRef));
  await assertSucceeds(updateDoc(characterRef, {
    name: "Kael Mirror",
    level: 2,
    xp: 45,
    totalXP: 245,
    rank: "C",
    attributes: { strength: 4 },
    health: 18,
    maxHealth: 30,
    energy: 7,
    maxEnergy: 12,
    statuses: [{ id: "poison", name: "Veneno" }],
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(characterRef, {
    ownerId: "player-1",
    updatedAt: serverTimestamp()
  }));
  await assertFails(deleteDoc(doc(dbFor("player-1"), "characters", "character-1")));
  await assertFails(getDoc(doc(dbFor("player-1"), "characters", "character-1")));
  await assertSucceeds(getDoc(doc(dbFor("gm-1"), "characters", "character-1")));
});

test("players can create standalone and campaign characters but cannot assign them to campaigns they do not join", async () => {
  const playerDb = dbFor("player-1");
  const standalone = {
    name: "Mira",
    concept: "",
    race: "",
    className: "",
    level: 1,
    campaignId: "",
    campaignName: "",
    description: "",
    sheetData: {},
    ownerId: "player-1",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await assertSucceeds(setDoc(doc(playerDb, "characters", "standalone-1"), standalone));
  await assertSucceeds(getDocs(query(
    collection(playerDb, "characters"),
    where("ownerId", "==", "player-1")
  )));
  await assertFails(setDoc(doc(playerDb, "characters", "spoofed-owner"), {
    ...standalone,
    ownerId: "owner-1"
  }));
  await assertSucceeds(setDoc(doc(playerDb, "characters", "campaign-character"), {
    ...standalone,
    name: "Mira da Campanha",
    campaignId: CAMPAIGN_ID,
    campaignName: "Campaign Emulator"
  }));

  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "campaigns", "other-campaign"), {
      name: "Other Campaign",
      ownerId: "owner-2",
      visibility: "private",
      status: "active",
      schemaVersion: 2
    });
  });
  await assertFails(setDoc(doc(playerDb, "characters", "unauthorized-campaign"), {
    ...standalone,
    campaignId: "other-campaign",
    campaignName: "Other Campaign"
  }));
});

test("initial campaign and owner membership must be created atomically", async () => {
  const db = dbFor("new-owner");
  const batch = writeBatch(db);
  const campaignRef = doc(db, "campaigns", "new-campaign");
  const memberRef = doc(db, "campaigns", "new-campaign", "members", "new-owner");
  const participantRef = doc(db, "campaigns", "new-campaign", "participants", "new-owner");
  batch.set(campaignRef, {
    name: "New Campaign",
    ownerId: "new-owner",
    visibility: "private",
    status: "active",
    schemaVersion: 2
  });
  batch.set(memberRef, {
    campaignId: "new-campaign",
    userId: "new-owner",
    ownerId: "new-owner",
    role: "owner",
    status: "active",
    overrides: {},
    createdBy: "new-owner",
    invitedBy: "",
    joinedAt: 1000,
    updatedAt: 1000
  });
  batch.set(participantRef, {
    campaignId: "new-campaign",
    userId: "new-owner",
    role: "owner",
    status: "active",
    updatedAt: 1000
  });
  await assertSucceeds(batch.commit());
});

test("campaign reads require an active member unless the campaign is public", async () => {
  await assertSucceeds(getDoc(doc(dbFor("player-1"), "campaigns", CAMPAIGN_ID)));
  await assertFails(getDoc(doc(dbFor("suspended-1"), "campaigns", CAMPAIGN_ID)));
  await assertFails(getDoc(doc(dbFor("outsider"), "campaigns", CAMPAIGN_ID)));
});

test("members can read their own membership, but not another player's record", async () => {
  const db = dbFor("player-1");
  await assertSucceeds(getDoc(doc(db, "campaigns", CAMPAIGN_ID, "members", "player-1")));
  await assertFails(getDoc(doc(db, "campaigns", CAMPAIGN_ID, "members", "gm-1")));
});

test("full membership reads stay restricted while active members see the minimal participant directory", async () => {
  const db = dbFor("player-1");
  const ownQuery = query(
    collection(db, "campaigns", CAMPAIGN_ID, "members"),
    where("userId", "==", "player-1")
  );
  await assertSucceeds(getDocs(ownQuery));
  await assertFails(getDocs(collection(db, "campaigns", CAMPAIGN_ID, "members")));

  const directoryRef = collection(db, "campaigns", CAMPAIGN_ID, "participants");
  const directory = await assertSucceeds(getDocs(directoryRef));
  assert.equal(directory.size, 4);
  assert.equal(directory.docs.every(item =>
    Object.keys(item.data()).every(key =>
      ["campaignId", "userId", "role", "status", "updatedAt"].includes(key)
    )
  ), true);

  await assertFails(getDocs(collection(dbFor("outsider"), "campaigns", CAMPAIGN_ID, "participants")));
  await assertFails(getDocs(collection(dbFor("suspended-1"), "campaigns", CAMPAIGN_ID, "participants")));

  const ownMemberships = query(
    collectionGroup(db, "members"),
    where("userId", "==", "player-1"),
    where("status", "==", "active")
  );
  await assertSucceeds(getDocs(ownMemberships));
  await assertFails(getDocs(collectionGroup(db, "members")));
});

test("GM can manage players but cannot promote them or create a second owner", async () => {
  const db = dbFor("gm-1");
  const playerRef = doc(db, "campaigns", CAMPAIGN_ID, "members", "player-1");
  const player = (await getDoc(playerRef)).data();
  const participantRef = doc(db, "campaigns", CAMPAIGN_ID, "participants", "player-1");
  const participant = (await getDoc(participantRef)).data();
  const suspendBatch = writeBatch(db);
  suspendBatch.update(playerRef, { ...player, status: "suspended" });
  suspendBatch.update(participantRef, { ...participant, status: "suspended" });
  await assertSucceeds(suspendBatch.commit());

  const promoteBatch = writeBatch(db);
  promoteBatch.update(playerRef, { ...player, role: "co_gm" });
  promoteBatch.update(participantRef, { ...participant, role: "co_gm" });
  await assertFails(promoteBatch.commit());

  const ownerBatch = writeBatch(db);
  ownerBatch.update(playerRef, { ...player, role: "owner" });
  ownerBatch.update(participantRef, { ...participant, role: "owner" });
  await assertFails(ownerBatch.commit());

  const newOwnerRef = doc(db, "campaigns", CAMPAIGN_ID, "members", "attacker");
  await assertFails(setDoc(newOwnerRef, membership("attacker", "owner")));
});

test("GM cannot change or remove another GM or the campaign owner", async () => {
  const db = dbFor("gm-1");
  const otherGmRef = doc(db, "campaigns", CAMPAIGN_ID, "members", "other-gm");
  await env.withSecurityRulesDisabled(async context => {
    const adminRef = doc(
      context.firestore(),
      "campaigns",
      CAMPAIGN_ID,
      "members",
      "other-gm"
    );
    await setDoc(adminRef, membership("other-gm", "gm"));
  });
  const otherGm = (await getDoc(otherGmRef)).data();
  await assertFails(updateDoc(otherGmRef, { ...otherGm, status: "suspended" }));
  await assertFails(updateDoc(
    doc(db, "campaigns", CAMPAIGN_ID, "members", "owner-1"),
    { ...membership("owner-1", "owner"), status: "suspended" }
  ));
});

test("campaign-scoped content requires membership and permission, even for its creator", async () => {
  const db = dbFor("player-1");
  const contentRef = doc(db, "documents", "campaign-document");
  await assertSucceeds(setDoc(contentRef, {
    id: "campaign-document",
    name: "Campaign document",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    visibility: "campaign"
  }));
  await assertSucceeds(getDoc(contentRef));

  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "campaigns", CAMPAIGN_ID, "members", "player-1"), {
      ...membership("player-1", "player"),
      status: "suspended"
    });
  });
  await assertFails(getDoc(contentRef));
});

test("token visibility hides hidden and GM-only tokens from players", async () => {
  await seed({
    content: [
      { path: "tokens/visible", value: { campaignId: CAMPAIGN_ID, ownerId: "owner-1", createdBy: "owner-1", visibility: "visible" } },
      { path: "tokens/hidden", value: { campaignId: CAMPAIGN_ID, ownerId: "owner-1", createdBy: "owner-1", visibility: "hidden" } },
      { path: "tokens/gm-only", value: { campaignId: CAMPAIGN_ID, ownerId: "owner-1", createdBy: "owner-1", visibility: "gm_only" } }
    ]
  });
  const playerDb = dbFor("player-1");
  await assertSucceeds(getDoc(doc(playerDb, "tokens", "visible")));
  await assertFails(getDoc(doc(playerDb, "tokens", "hidden")));
  await assertFails(getDoc(doc(playerDb, "tokens", "gm-only")));
  const gmDb = dbFor("gm-1");
  await assertSucceeds(getDoc(doc(gmDb, "tokens", "hidden")));
  await assertSucceeds(getDoc(doc(gmDb, "tokens", "gm-only")));
});

test("invitation records cannot be read by ordinary players or outsiders", async () => {
  const invitation = {
    id: "invite-1",
    value: {
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      createdBy: "owner-1",
      role: "player",
      tokenHash: "a".repeat(64),
      status: "active",
      uses: 0,
      maxUses: 1,
      expiresAt: Date.now() + 86400000
    }
  };
  await seed({ invitations: [invitation] });
  await assertSucceeds(getDoc(doc(dbFor("gm-1"), "campaigns", CAMPAIGN_ID, "invitations", "invite-1")));
  await assertFails(getDoc(doc(dbFor("player-1"), "campaigns", CAMPAIGN_ID, "invitations", "invite-1")));
  await assertFails(getDoc(doc(dbFor("outsider"), "campaigns", CAMPAIGN_ID, "invitations", "invite-1")));
});

test("personal documents remain private and campaign metadata cannot be changed by a member", async () => {
  const db = dbFor("player-1");
  const personalRef = doc(db, "notes", "private-note");
  await assertSucceeds(setDoc(personalRef, { ownerId: "player-1", title: "My note" }));
  await assertFails(getDoc(doc(dbFor("outsider"), "notes", "private-note")));

  const campaignRef = doc(db, "campaigns", CAMPAIGN_ID);
  const original = (await getDoc(campaignRef)).data();
  await assertFails(updateDoc(campaignRef, { ...original, ownerId: "player-1" }));
});


test("players can move only tokens they created or control, without editing token properties", async () => {
  await seed({
    content: [
      {
        path: "tokens/player-token",
        value: {
          campaignId: CAMPAIGN_ID,
          mapId: "map-1",
          ownerId: "owner-1",
          createdBy: "player-1",
          controlledBy: [],
          visibility: "visible",
          locked: false,
          position: { x: 10, y: 10 },
          rotation: 0
        }
      },
      {
        path: "tokens/uncontrolled-token",
        value: {
          campaignId: CAMPAIGN_ID,
          mapId: "map-1",
          ownerId: "owner-1",
          createdBy: "owner-1",
          controlledBy: [],
          visibility: "visible",
          locked: false,
          position: { x: 20, y: 20 },
          rotation: 0
        }
      },
      {
        path: "tokens/controlled-token",
        value: {
          campaignId: CAMPAIGN_ID,
          mapId: "map-1",
          ownerId: "owner-1",
          createdBy: "owner-1",
          controlledBy: ["player-1"],
          visibility: "visible",
          locked: false,
          position: { x: 30, y: 30 },
          rotation: 0
        }
      }
    ]
  });

  const db = dbFor("player-1");
  await assertSucceeds(updateDoc(
    doc(db, "tokens", "player-token"),
    { position: { x: 50, y: 50 } }
  ));
  await assertSucceeds(updateDoc(
    doc(db, "tokens", "controlled-token"),
    { position: { x: 60, y: 60 }, rotation: 90 }
  ));
  await assertFails(updateDoc(
    doc(db, "tokens", "uncontrolled-token"),
    { position: { x: 70, y: 70 } }
  ));
  await assertFails(updateDoc(
    doc(db, "tokens", "player-token"),
    { visibility: "hidden" }
  ));
  await assertFails(updateDoc(
    doc(db, "tokens", "player-token"),
    { locked: true }
  ));
  await assertFails(updateDoc(
    doc(db, "tokens", "player-token"),
    { ownerId: "player-1", position: { x: 80, y: 80 } }
  ));
});

test("GMs can move unlocked campaign tokens but cannot move locked tokens", async () => {
  await seed({
    content: [
      {
        path: "tokens/gm-token",
        value: {
          campaignId: CAMPAIGN_ID,
          mapId: "map-1",
          ownerId: "owner-1",
          createdBy: "player-1",
          controlledBy: [],
          visibility: "visible",
          locked: false,
          position: { x: 10, y: 10 },
          rotation: 0
        }
      },
      {
        path: "tokens/locked-token",
        value: {
          campaignId: CAMPAIGN_ID,
          mapId: "map-1",
          ownerId: "owner-1",
          createdBy: "player-1",
          controlledBy: [],
          visibility: "visible",
          locked: true,
          position: { x: 10, y: 10 },
          rotation: 0
        }
      }
    ]
  });

  const db = dbFor("gm-1");
  await assertSucceeds(updateDoc(
    doc(db, "tokens", "gm-token"),
    { position: { x: 100, y: 100 } }
  ));
  await assertFails(updateDoc(
    doc(db, "tokens", "locked-token"),
    { position: { x: 100, y: 100 } }
  ));
});


test("campaign chat is readable by active members and only members can send", async () => {
  await seed({
    content: [
      {
        path: `campaigns/${CAMPAIGN_ID}/messages/message-1`,
        value: {
          campaignId: CAMPAIGN_ID,
          senderId: "gm-1",
          body: "Welcome to the campaign.",
          type: "text",
          visibility: "campaign",
          createdAt: new Date()
        }
      }
    ]
  });

  const playerDb = dbFor("player-1");
  await assertSucceeds(getDocs(collection(playerDb, "campaigns", CAMPAIGN_ID, "messages")));
  await assertSucceeds(setDoc(
    doc(playerDb, "campaigns", CAMPAIGN_ID, "messages", "player-message"),
    {
      campaignId: CAMPAIGN_ID,
      senderId: "player-1",
      body: "Ready to play.",
      type: "text",
      visibility: "campaign",
      createdAt: serverTimestamp()
    }
  ));
  await assertFails(getDocs(collection(dbFor("outsider"), "campaigns", CAMPAIGN_ID, "messages")));
  await assertFails(setDoc(
    doc(dbFor("outsider"), "campaigns", CAMPAIGN_ID, "messages", "outsider-message"),
    {
      campaignId: CAMPAIGN_ID,
      senderId: "outsider",
      body: "Intrusion.",
      type: "text",
      visibility: "campaign",
      createdAt: serverTimestamp()
    }
  ));
  await assertFails(setDoc(
    doc(playerDb, "campaigns", CAMPAIGN_ID, "messages", "spoofed-message"),
    {
      campaignId: CAMPAIGN_ID,
      senderId: "gm-1",
      body: "Spoofed.",
      type: "text",
      visibility: "campaign",
      createdAt: serverTimestamp()
    }
  ));
});





test("active campaign members can create and join protected voice rooms", async () => {
  const db = dbFor("player-1");
  const roomRef = doc(db, "campaigns", CAMPAIGN_ID, "voiceRooms", "main");
  await assertSucceeds(setDoc(roomRef, {
    campaignId: CAMPAIGN_ID,
    createdBy: "player-1",
    status: "active",
    sessionId: "voice-session-123456",
    updatedAt: serverTimestamp()
  }));

  const participantRef = doc(
    db,
    "campaigns",
    CAMPAIGN_ID,
    "voiceRooms",
    "main",
    "participants",
    "player-1"
  );
  await assertSucceeds(setDoc(participantRef, {
    userId: "player-1",
    role: "player",
    sessionId: "voice-session-123456",
    muted: false,
    joinedAt: serverTimestamp(),
    lastSeen: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(participantRef, {
    muted: true,
    lastSeen: serverTimestamp()
  }));
  await assertFails(updateDoc(participantRef, {
    role: "gm",
    muted: true,
    lastSeen: serverTimestamp()
  }));

  await assertSucceeds(getDoc(roomRef));
  await assertFails(setDoc(
    doc(dbFor("outsider"), "campaigns", CAMPAIGN_ID, "voiceRooms", "main", "participants", "outsider"),
    {
      userId: "outsider",
      role: "player",
      sessionId: "voice-session-123456",
      muted: false,
      joinedAt: serverTimestamp(),
      lastSeen: serverTimestamp()
    }
  ));
});

test("WebRTC offers, answers and ICE candidates are limited to the two call participants", async () => {
  const sessionId = "voice-session-pair-123456";
  await seed({
    content: [
      {
        path: `campaigns/${CAMPAIGN_ID}/voiceRooms/main`,
        value: {
          campaignId: CAMPAIGN_ID,
          createdBy: "owner-1",
          status: "active",
          sessionId,
          updatedAt: new Date()
        }
      },
      ...["gm-1", "player-1"].map(userId => ({
        path: `campaigns/${CAMPAIGN_ID}/voiceRooms/main/participants/${userId}`,
        value: {
          userId,
          role: userId === "gm-1" ? "gm" : "player",
          sessionId,
          muted: false,
          joinedAt: new Date(),
          lastSeen: new Date()
        }
      }))
    ]
  });

  const gmDb = dbFor("gm-1");
  const playerDb = dbFor("player-1");
  const outsiderDb = dbFor("outsider");
  const connectionRef = doc(
    gmDb,
    "campaigns",
    CAMPAIGN_ID,
    "voiceRooms",
    "main",
    "connections",
    "voice-session_pair"
  );
  await assertSucceeds(setDoc(connectionRef, {
    campaignId: CAMPAIGN_ID,
    roomId: "main",
    sessionId,
    offerer: "gm-1",
    answerer: "player-1",
    offer: { type: "offer", sdp: "test-offer" },
    createdAt: serverTimestamp()
  }));

  const playerConnection = doc(
    playerDb,
    "campaigns",
    CAMPAIGN_ID,
    "voiceRooms",
    "main",
    "connections",
    "voice-session_pair"
  );
  await assertSucceeds(getDoc(playerConnection));
  await assertFails(getDoc(doc(
    outsiderDb,
    "campaigns",
    CAMPAIGN_ID,
    "voiceRooms",
    "main",
    "connections",
    "voice-session_pair"
  )));
  await assertSucceeds(updateDoc(playerConnection, {
    answer: { type: "answer", sdp: "test-answer" },
    answeredAt: serverTimestamp()
  }));
  await assertFails(updateDoc(connectionRef, {
    answer: { type: "answer", sdp: "spoofed-answer" },
    answeredAt: serverTimestamp()
  }));

  const gmCandidates = collection(connectionRef, "candidates");
  const candidateRef = doc(gmCandidates, "candidate-1");
  await assertSucceeds(setDoc(candidateRef, {
    fromUid: "gm-1",
    toUid: "player-1",
    candidate: { candidate: "candidate:1 1 UDP 1 127.0.0.1 1234 typ host" },
    createdAt: serverTimestamp()
  }));
  const playerCandidates = query(
    collection(playerDb, "campaigns", CAMPAIGN_ID, "voiceRooms", "main", "connections", "voice-session_pair", "candidates"),
    where("toUid", "==", "player-1")
  );
  const candidates = await assertSucceeds(getDocs(playerCandidates));
  assert.equal(candidates.size, 1);
  await assertFails(setDoc(
    doc(outsiderDb, "campaigns", CAMPAIGN_ID, "voiceRooms", "main", "connections", "voice-session_pair", "candidates", "spoof"),
    {
      fromUid: "outsider",
      toUid: "player-1",
      candidate: { candidate: "spoof" },
      createdAt: serverTimestamp()
    }
  ));
});

test("campaign file metadata is limited by membership and visibility", async () => {
  await seed({
    content: [
      {
        path: `campaigns/${CAMPAIGN_ID}/files/public-file`,
        value: {
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          uploadedBy: "gm-1",
          category: "documents",
          visibility: "campaign",
          path: `campaigns/${CAMPAIGN_ID}/users/gm-1/documents/public.pdf`,
          name: "public.pdf",
          contentType: "application/pdf",
          size: 1024,
          status: "ready",
          createdAt: new Date(),
          updatedAt: new Date()
        }
      },
      {
        path: `campaigns/${CAMPAIGN_ID}/files/gm-file`,
        value: {
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          uploadedBy: "gm-1",
          category: "documents",
          visibility: "gm",
          path: `campaigns/${CAMPAIGN_ID}/users/gm-1/documents/gm.pdf`,
          name: "gm.pdf",
          contentType: "application/pdf",
          size: 1024,
          status: "ready",
          createdAt: new Date(),
          updatedAt: new Date()
        }
      }
    ]
  });

  const playerDb = dbFor("player-1");
  await assertSucceeds(getDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "files", "public-file")));
  await assertFails(getDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "files", "gm-file")));
  const playerQuery = query(
    collection(playerDb, "campaigns", CAMPAIGN_ID, "files"),
    where("visibility", "in", ["campaign"]),
    where("status", "==", "ready")
  );
  const playerFiles = await assertSucceeds(getDocs(playerQuery));
  assert.equal(playerFiles.size, 1);

  const gmDb = dbFor("gm-1");
  const gmQuery = query(
    collection(gmDb, "campaigns", CAMPAIGN_ID, "files"),
    where("visibility", "in", ["campaign", "gm"]),
    where("status", "==", "ready")
  );
  const gmFiles = await assertSucceeds(getDocs(gmQuery));
  assert.equal(gmFiles.size, 2);
  await assertFails(getDocs(collection(dbFor("outsider"), "campaigns", CAMPAIGN_ID, "files")));
});

test("campaign members can create only their own file metadata and cannot rewrite or delete it", async () => {
  const db = dbFor("player-1");
  const validMetadata = {
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    uploadedBy: "player-1",
    category: "documents",
    visibility: "campaign",
    path: `campaigns/${CAMPAIGN_ID}/users/player-1/documents/player.pdf`,
    name: "player.pdf",
    contentType: "application/pdf",
    size: 1024,
    status: "uploading",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  const fileRef = doc(db, "campaigns", CAMPAIGN_ID, "files", "player-file");
  await assertSucceeds(setDoc(fileRef, validMetadata));
  await assertFails(getDoc(fileRef));
  await assertFails(updateDoc(fileRef, { name: "changed.pdf" }));
  await assertSucceeds(updateDoc(fileRef, {
    status: "ready",
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(fileRef));
  await assertFails(deleteObjectForFileTest(fileRef));
});

test("private chat threads and messages are visible only to their participants", async () => {
  const threadId = "private-thread";
  await seed({
    content: [
      {
        path: `campaigns/${CAMPAIGN_ID}/privateChats/${threadId}`,
        value: {
          campaignId: CAMPAIGN_ID,
          participants: ["gm-1", "player-1"],
          createdBy: "player-1",
          createdAt: new Date(),
          updatedAt: new Date()
        }
      },
      {
        path: `campaigns/${CAMPAIGN_ID}/privateChats/${threadId}/messages/private-message`,
        value: {
          senderId: "player-1",
          recipientId: "gm-1",
          body: "This is private.",
          type: "text",
          createdAt: new Date()
        }
      }
    ]
  });

  const playerDb = dbFor("player-1");
  const ownerDb = dbFor("owner-1");
  const messagesPath = ["campaigns", CAMPAIGN_ID, "privateChats", threadId, "messages"];
  await assertSucceeds(getDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "privateChats", threadId)));
  await assertSucceeds(getDocs(collection(playerDb, ...messagesPath)));
  await assertFails(getDoc(doc(ownerDb, "campaigns", CAMPAIGN_ID, "privateChats", threadId)));
  await assertFails(getDocs(collection(ownerDb, ...messagesPath)));
});

test("active campaign members can create direct threads only with another active member", async () => {
  const playerDb = dbFor("player-1");
  await assertSucceeds(setDoc(
    doc(playerDb, "campaigns", CAMPAIGN_ID, "privateChats", "valid-thread"),
    {
      campaignId: CAMPAIGN_ID,
      participants: ["gm-1", "player-1"],
      createdBy: "player-1",
      createdAt: new Date(),
      updatedAt: new Date()
    }
  ));
  await assertFails(setDoc(
    doc(playerDb, "campaigns", CAMPAIGN_ID, "privateChats", "invalid-thread"),
    {
      campaignId: CAMPAIGN_ID,
      participants: ["outsider", "player-1"],
      createdBy: "player-1",
      createdAt: new Date(),
      updatedAt: new Date()
    }
  ));
});


test("published community templates are readable while drafts and private records stay hidden", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    for (const [id, visibility, status] of [
      ["public-model", "public", "published"],
      ["unlisted-model", "unlisted", "published"],
      ["hidden-model", "public", "hidden"]
    ]) {
      await setDoc(doc(adminDb, "communityTemplates", id), {
        ownerId: "author-1",
        authorId: "author-1",
        authorName: "Author",
        title: id,
        description: "A reusable model.",
        category: "rules",
        tags: ["fantasy"],
        payload: { rules: { initiative: "1d20" } },
        visibility,
        status,
        ratingAverage: 0,
        ratingCount: 0,
        downloads: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      });
    }
  });

  const reader = dbFor("reader-1");
  await assertSucceeds(getDoc(doc(reader, "communityTemplates", "public-model")));
  await assertSucceeds(getDoc(doc(reader, "communityTemplates", "unlisted-model")));
  await assertFails(getDoc(doc(reader, "communityTemplates", "hidden-model")));
  const publicQuery = query(
    collection(reader, "communityTemplates"),
    where("status", "==", "published"),
    where("visibility", "==", "public")
  );
  const visible = await assertSucceeds(getDocs(publicQuery));
  assert.equal(visible.size, 1);
});

test("community creators cannot forge ratings, download counters or review documents", async () => {
  const db = dbFor("author-1");
  const now = serverTimestamp();
  const templateRef = doc(db, "communityTemplates", "author-model");
  await assertSucceeds(setDoc(templateRef, {
    ownerId: "author-1",
    authorId: "author-1",
    authorName: "Author",
    title: "My model",
    description: "A safe reusable model.",
    category: "rules",
    tags: ["fantasy"],
    payload: { rules: { initiative: "1d20" } },
    visibility: "public",
    status: "published",
    ratingAverage: 0,
    ratingCount: 0,
    downloads: 0,
    createdAt: now,
    updatedAt: now
  }));
  await assertFails(updateDoc(templateRef, { ratingAverage: 5, ratingCount: 1 }));
  await assertFails(updateDoc(templateRef, { downloads: 1000 }));
  await assertFails(setDoc(
    doc(db, "communityTemplates", "author-model", "ratings", "reviewer-1"),
    { userId: "reviewer-1", stars: 5, comment: "Great" }
  ));
  await assertFails(setDoc(
    doc(db, "communityTemplates", "author-model", "ratings", "author-1"),
    { userId: "author-1", stars: 5, comment: "Self rating" }
  ));
});

test("community reports are created only by the authenticated reporter and remain private", async () => {
  const db = dbFor("reporter-1");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "communityTemplates", "reported-model"), {
      ownerId: "author-1",
      authorId: "author-1",
      title: "Reported",
      description: "A model.",
      category: "other",
      tags: [],
      payload: { sample: true },
      visibility: "public",
      status: "published",
      ratingAverage: 0,
      ratingCount: 0,
      downloads: 0,
      createdAt: new Date(),
      updatedAt: new Date()
    });
  });
  const reportRef = doc(db, "communityReports", "report-1");
  await assertSucceeds(setDoc(reportRef, {
    ownerId: "reporter-1",
    reporterId: "reporter-1",
    templateId: "reported-model",
    reason: "This model contains inappropriate content.",
    status: "open",
    createdAt: serverTimestamp()
  }));
  await assertFails(getDoc(reportRef));
  await assertFails(updateDoc(reportRef, { status: "closed" }));
  await assertFails(setDoc(doc(dbFor("other-user"), "communityReports", "forged"), {
    ownerId: "reporter-1",
    reporterId: "reporter-1",
    templateId: "reported-model",
    reason: "Forged report",
    status: "open",
    createdAt: serverTimestamp()
  }));
});


test("NPC memories protect GM secrets and private creator notes", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "npcs", "npc-campaign"), {
      id: "npc-campaign",
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      createdBy: "player-1",
      visibility: "campaign",
      name: "Mira",
      status: "alive"
    });
  });

  const playerDb = dbFor("player-1");
  const gmDb = dbFor("gm-1");
  const basePath = ["npcs", "npc-campaign", "memories"];
  const playerMemory = doc(playerDb, ...basePath, "player-memory");
  await assertSucceeds(setDoc(playerMemory, {
    npcId: "npc-campaign",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    id: null,
    summary: "The party met the informant.",
    category: "event",
    significance: 2,
    visibility: "campaign",
    source: "manual",
    createdAt: serverTimestamp()
  }));

  const secretMemory = doc(playerDb, ...basePath, "spoofed-gm-memory");
  await assertFails(setDoc(secretMemory, {
    npcId: "npc-campaign",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    id: null,
    summary: "Hidden secret",
    category: "secret",
    significance: 5,
    visibility: "gm",
    source: "manual",
    createdAt: serverTimestamp()
  }));

  const gmSecret = doc(gmDb, ...basePath, "gm-memory");
  await assertSucceeds(setDoc(gmSecret, {
    npcId: "npc-campaign",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    id: null,
    summary: "The informant works for the duke.",
    category: "secret",
    significance: 5,
    visibility: "gm",
    source: "manual",
    createdAt: serverTimestamp()
  }));

  await assertFails(getDoc(doc(playerDb, ...basePath, "gm-memory")));
  await assertSucceeds(getDoc(doc(gmDb, ...basePath, "gm-memory")));
  await assertSucceeds(getDoc(playerMemory));
  await assertFails(updateDoc(playerMemory, { summary: "Tampered memory" }));
});

test("NPC private memories are readable only by the creator and managers cannot reveal them", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "npcs", "npc-private"), {
      id: "npc-private",
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      createdBy: "player-1",
      visibility: "campaign",
      name: "Secret Keeper",
      status: "alive"
    });
  });
  const playerDb = dbFor("player-1");
  const privateRef = doc(playerDb, "npcs", "npc-private", "memories", "private-note");
  await assertSucceeds(setDoc(privateRef, {
    npcId: "npc-private",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    id: null,
    summary: "A personal interpretation.",
    category: "conversation",
    significance: 1,
    visibility: "private",
    source: "manual",
    createdAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(privateRef));
  await assertFails(getDoc(doc(
    dbFor("gm-1"),
    "npcs",
    "npc-private",
    "memories",
    "private-note"
  )));
});


test("campaign faction and relationship networks are readable by members but writable only by managers", async () => {
  const gmDb = dbFor("gm-1");
  const networkRef = doc(gmDb, "factionNetworks", CAMPAIGN_ID);
  await assertSucceeds(setDoc(networkRef, {
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    visibility: "campaign",
    payload: {
      factions: [{ id: "guild", name: "Guild" }],
      relations: []
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));

  const playerDb = dbFor("player-1");
  const playerRead = await assertSucceeds(getDoc(
    doc(playerDb, "factionNetworks", CAMPAIGN_ID)
  ));
  assert.equal(playerRead.data().payload.factions[0].name, "Guild");
  await assertFails(setDoc(doc(playerDb, "relationshipNetworks", CAMPAIGN_ID), {
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    visibility: "campaign",
    payload: { relationships: [] },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(
    doc(playerDb, "factionNetworks", CAMPAIGN_ID),
    { payload: { factions: [], relations: [] }, updatedAt: serverTimestamp() }
  ));

  const current = playerRead.data();
  await assertFails(updateDoc(
    doc(gmDb, "factionNetworks", CAMPAIGN_ID),
    {
      ...current,
      ownerId: "gm-1",
      updatedAt: serverTimestamp()
    }
  ));
});

test("GM-only campaign network visibility is hidden from players", async () => {
  const gmDb = dbFor("gm-1");
  await assertSucceeds(setDoc(doc(gmDb, "relationshipNetworks", CAMPAIGN_ID), {
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    visibility: "gm",
    payload: { relationships: [] },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(
    doc(gmDb, "relationshipNetworks", CAMPAIGN_ID)
  ));
  await assertFails(getDoc(
    doc(dbFor("player-1"), "relationshipNetworks", CAMPAIGN_ID)
  ));
});


test("campaign quests allow manager metadata edits and archive but keep progression server-only", async () => {
  const gmDb = dbFor("gm-1");
  const playerDb = dbFor("player-1");
  const questRef = doc(gmDb, "quests", "quest-shared");
  const now = serverTimestamp();
  const baseQuest = {
    id: "quest-shared",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "Find the missing map",
    description: "Search the old archive.",
    giver: "Mira",
    location: "Old archive",
    visibility: "campaign",
    objectives: [
      {
        id: "clue",
        title: "Find a clue",
        description: "",
        type: "checkbox",
        target: 1,
        progress: 0,
        required: true,
        dependencies: [],
        status: "available",
        visibility: "campaign"
      }
    ],
    rewards: [{ type: "xp", amount: 100, name: "Experience", description: "" }],
    prerequisites: [],
    status: "available",
    rewardClaimed: false,
    createdAt: now,
    updatedAt: now
  };
  await assertSucceeds(setDoc(questRef, baseQuest));
  await assertSucceeds(getDoc(doc(playerDb, "quests", "quest-shared")));

  await assertFails(setDoc(doc(playerDb, "quests", "forged-quest"), {
    ...baseQuest,
    id: "forged-quest",
    createdBy: "player-1"
  }));

  await assertSucceeds(updateDoc(questRef, {
    title: "Find the lost map",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(questRef, {
    objectives: [{ ...baseQuest.objectives[0], target: 5 }],
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(questRef, {
    rewards: [{ type: "xp", amount: 999999, name: "Forged", description: "" }],
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(questRef, {
    prerequisites: ["another-quest"],
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(questRef, {
    rewardClaimed: true,
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(questRef, {
    status: "completed",
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(questRef, {
    status: "archived",
    updatedAt: serverTimestamp()
  }));

  await assertFails(updateDoc(doc(playerDb, "quests", "quest-shared"), {
    title: "Changed by player",
    updatedAt: serverTimestamp()
  }));
  await assertFails(deleteDoc(doc(gmDb, "quests", "quest-shared")));
});

test("GM-only quests are hidden from players and outsiders", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "quests", "quest-gm-only"), {
      id: "quest-gm-only",
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      createdBy: "gm-1",
      title: "Hidden plan",
      description: "A secret objective.",
      giver: "",
      location: "",
      visibility: "gm",
      objectives: [{
        id: "hidden",
        title: "Prepare the ambush",
        description: "",
        type: "checkbox",
        target: 1,
        progress: 0,
        required: true,
        dependencies: [],
        status: "available",
        visibility: "gm"
      }],
      rewards: [],
      status: "available",
      rewardClaimed: false,
      createdAt: new Date(),
      updatedAt: new Date()
    });
  });
  await assertFails(getDoc(doc(dbFor("player-1"), "quests", "quest-gm-only")));
  await assertSucceeds(getDoc(doc(dbFor("gm-1"), "quests", "quest-gm-only")));
  await assertFails(getDoc(doc(dbFor("outsider"), "quests", "quest-gm-only")));
});


test("campaign quests are readable according to visibility and writable only by managers", async () => {
  await seed({
    content: [
      {
        path: "quests/quest-public",
        value: {
          id: "quest-public",
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          createdBy: "gm-1",
          title: "Find the lost map",
          description: "Follow the clues.",
          giver: "Archivist",
          location: "Old Library",
          category: "main",
          visibility: "campaign",
          prerequisites: [],
          objectives: [{ id: "clue", title: "Find clue", target: 1 }],
          rewards: [],
          status: "available",
          rewardClaimed: false,
          createdAt: new Date(),
          updatedAt: new Date()
        }
      },
      {
        path: "quests/quest-secret",
        value: {
          id: "quest-secret",
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          createdBy: "gm-1",
          title: "The hidden pact",
          description: "Only the masters know.",
          giver: "Unknown",
          location: "Sanctum",
          category: "secret",
          visibility: "gm",
          prerequisites: [],
          objectives: [{ id: "secret", title: "Secret clue", target: 1 }],
          rewards: [],
          status: "available",
          rewardClaimed: false,
          createdAt: new Date(),
          updatedAt: new Date()
        }
      }
    ]
  });

  const playerDb = dbFor("player-1");
  await assertSucceeds(getDoc(doc(playerDb, "quests", "quest-public")));
  await assertFails(getDoc(doc(playerDb, "quests", "quest-secret")));
  await assertSucceeds(getDoc(doc(dbFor("gm-1"), "quests", "quest-secret")));

  await assertFails(setDoc(doc(playerDb, "quests", "player-quest"), {
    id: "player-quest",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    title: "Player-created quest",
    visibility: "campaign",
    prerequisites: [],
    objectives: [{ id: "a", title: "A", target: 1 }],
    rewards: [],
    status: "available",
    rewardClaimed: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(
    doc(playerDb, "quests", "quest-public"),
    { title: "Changed by player", updatedAt: serverTimestamp() }
  ));
  await assertFails(deleteDoc(doc(playerDb, "quests", "quest-public")));
});

test("quest progress records are private to each participant and server-managed", async () => {
  await seed({
    content: [
      {
        path: "quests/quest-progress",
        value: {
          id: "quest-progress",
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          createdBy: "gm-1",
          title: "Track the relic",
          visibility: "campaign",
          prerequisites: [],
          objectives: [{ id: "relic", title: "Find relic", target: 1 }],
          rewards: [],
          status: "available",
          rewardClaimed: false
        }
      },
      {
        path: `quests/quest-progress/participants/player-1`,
        value: {
          questId: "quest-progress",
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          userId: "player-1",
          createdBy: "player-1",
          objectiveProgress: { relic: 0 },
          completedObjectives: [],
          status: "active",
          rewardClaimed: false,
          startedAt: new Date(),
          updatedAt: new Date()
        }
      }
    ]
  });
  const playerDb = dbFor("player-1");
  const ownProgress = doc(playerDb, "quests", "quest-progress", "participants", "player-1");
  const otherProgress = doc(playerDb, "quests", "quest-progress", "participants", "gm-1");
  await assertSucceeds(getDoc(ownProgress));
  await assertFails(getDoc(otherProgress));
  await assertFails(setDoc(otherProgress, {
    questId: "quest-progress",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    userId: "gm-1",
    createdBy: "player-1",
    objectiveProgress: { relic: 1 },
    completedObjectives: ["relic"],
    status: "completed",
    rewardClaimed: false
  }));
  await assertFails(updateDoc(ownProgress, {
    objectiveProgress: { relic: 1 },
    status: "completed"
  }));
  await assertFails(deleteDoc(ownProgress));

  const gmDb = dbFor("gm-1");
  await assertSucceeds(getDoc(ownProgress));
  const participants = await assertSucceeds(getDocs(
    collection(gmDb, "quests", "quest-progress", "participants")
  ));
  assert.equal(participants.size, 1);
});

test("reward claims are visible only to the recipient and managers and cannot be forged", async () => {
  await seed({
    content: [
      {
        path: `campaigns/${CAMPAIGN_ID}/rewardClaims/claim-1`,
        value: {
          campaignId: CAMPAIGN_ID,
          questId: "quest-progress",
          userId: "player-1",
          ownerId: "owner-1",
          createdBy: "player-1",
          status: "pending",
          rewards: [{ type: "xp", amount: 100 }],
          createdAt: new Date()
        }
      }
    ]
  });
  const playerDb = dbFor("player-1");
  await assertSucceeds(getDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "rewardClaims", "claim-1")));
  await assertFails(setDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "rewardClaims", "fake"), {
    campaignId: CAMPAIGN_ID,
    questId: "quest-progress",
    userId: "player-1",
    ownerId: "owner-1",
    createdBy: "player-1",
    status: "pending",
    rewards: [],
    createdAt: serverTimestamp()
  }));
  await assertFails(getDoc(doc(dbFor("outsider"), "campaigns", CAMPAIGN_ID, "rewardClaims", "claim-1")));
  await assertSucceeds(getDoc(doc(dbFor("gm-1"), "campaigns", CAMPAIGN_ID, "rewardClaims", "claim-1")));
});


test("campaign NPC profiles enforce campaign, GM-only and creator-private visibility", async () => {
  const playerDb = dbFor("player-1");
  const gmDb = dbFor("gm-1");
  const publicNPC = {
    ownerId: "owner-1",
    campaignId: CAMPAIGN_ID,
    createdBy: "player-1",
    name: "Mira",
    role: "Informant",
    species: "Human",
    archetype: "Guide",
    alignment: "",
    biography: "A cautious guide.",
    personality: ["cautious"],
    motivations: ["protect her family"],
    fears: ["fire"],
    speechStyle: "",
    location: "Market",
    status: "alive",
    visibility: "campaign",
    relationships: [],
    memories: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  const publicRef = doc(playerDb, "npcs", "npc-public");
  await assertSucceeds(setDoc(publicRef, { ...publicNPC, id: "npc-public" }));
  await assertSucceeds(getDoc(doc(gmDb, "npcs", "npc-public")));

  const gmOnlyRef = doc(gmDb, "npcs", "npc-gm");
  await assertSucceeds(setDoc(gmOnlyRef, {
    ...publicNPC,
    id: "npc-gm",
    createdBy: "gm-1",
    visibility: "gm"
  }));
  await assertFails(getDoc(doc(playerDb, "npcs", "npc-gm")));
  await assertSucceeds(getDoc(gmOnlyRef));

  const privateRef = doc(playerDb, "npcs", "npc-private");
  await assertSucceeds(setDoc(privateRef, {
    ...publicNPC,
    id: "npc-private",
    visibility: "private"
  }));
  await assertSucceeds(getDoc(privateRef));
  await assertFails(getDoc(doc(gmDb, "npcs", "npc-private")));
  await assertFails(setDoc(doc(dbFor("outsider"), "npcs", "npc-forged"), {
    ...publicNPC,
    id: "npc-forged",
    createdBy: "outsider"
  }));
});


test("campaign sessions enforce manager lifecycle and protect GM-only event notes", async () => {
  const gmDb = dbFor("gm-1");
  const playerDb = dbFor("player-1");
  const sessionRef = doc(gmDb, "campaignSessions", "session-1");
  await assertSucceeds(setDoc(sessionRef, {
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "Session Zero",
    summary: "Prepare the campaign.",
    location: "Virtual table",
    chapter: "Prologue",
    status: "scheduled",
    visibility: "campaign",
    startsAt: null,
    startedAt: null,
    endedAt: null,
    attendees: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(playerDb, "campaignSessions", "session-1")));
  await assertFails(setDoc(doc(playerDb, "campaignSessions", "forged-session"), {
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    title: "Forged",
    summary: "",
    location: "",
    chapter: "",
    status: "scheduled",
    visibility: "campaign",
    startsAt: null,
    startedAt: null,
    endedAt: null,
    attendees: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));

  await assertSucceeds(updateDoc(sessionRef, {
    status: "active",
    startedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(sessionRef, {
    status: "completed",
    startedAt: (await getDoc(sessionRef)).data().startedAt,
    endedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(sessionRef, {
    status: "active",
    updatedAt: serverTimestamp()
  }));

  const publicEvent = doc(gmDb, "campaignSessions", "session-1", "events", "public-event");
  await assertSucceeds(setDoc(publicEvent, {
    sessionId: "session-1",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "The group arrived",
    description: "The party reached the town.",
    visibility: "campaign",
    category: "event",
    createdAt: serverTimestamp()
  }));
  const privateEvent = doc(gmDb, "campaignSessions", "session-1", "events", "gm-event");
  await assertSucceeds(setDoc(privateEvent, {
    sessionId: "session-1",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "Hidden motive",
    description: "The patron is secretly working for the duke.",
    visibility: "gm",
    category: "note",
    createdAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(playerDb, "campaignSessions", "session-1", "events", "public-event")));
  await assertFails(getDoc(doc(playerDb, "campaignSessions", "session-1", "events", "gm-event")));
  await assertSucceeds(getDoc(privateEvent));
});


test("campaign journal entries enforce participant, GM-only and revealed visibility", async () => {
  await seed({
    content: [
      {
        path: "journalEntries/journal-public",
        value: {
          id: "journal-public",
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          createdBy: "gm-1",
          authorId: "gm-1",
          title: "Public recap",
          content: "The group found an ancient map.",
          type: "recap",
          visibility: "public",
          revealed: false,
          pinned: false,
          archived: false,
          chapterId: "",
          tags: [],
          links: [],
          createdAt: new Date(),
          updatedAt: new Date()
        }
      },
      {
        path: "journalEntries/journal-gm",
        value: {
          id: "journal-gm",
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          createdBy: "gm-1",
          authorId: "gm-1",
          title: "GM secret",
          content: "The patron is a traitor.",
          type: "secret",
          visibility: "gm_only",
          revealed: false,
          pinned: false,
          archived: false,
          chapterId: "",
          tags: [],
          links: [],
          createdAt: new Date(),
          updatedAt: new Date()
        }
      },
      {
        path: "journalEntries/journal-revealed-hidden",
        value: {
          id: "journal-revealed-hidden",
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          createdBy: "gm-1",
          authorId: "gm-1",
          title: "Not yet revealed",
          content: "A secret.",
          type: "secret",
          visibility: "revealed",
          revealed: false,
          pinned: false,
          archived: false,
          chapterId: "",
          tags: [],
          links: [],
          createdAt: new Date(),
          updatedAt: new Date()
        }
      },
      {
        path: "journalEntries/journal-revealed",
        value: {
          id: "journal-revealed",
          campaignId: CAMPAIGN_ID,
          ownerId: "owner-1",
          createdBy: "gm-1",
          authorId: "gm-1",
          title: "Revealed clue",
          content: "The lighthouse is the entrance.",
          type: "clue",
          visibility: "revealed",
          revealed: true,
          pinned: false,
          archived: false,
          chapterId: "",
          tags: [],
          links: [],
          createdAt: new Date(),
          updatedAt: new Date()
        }
      }
    ]
  });

  const playerDb = dbFor("player-1");
  await assertSucceeds(getDoc(doc(playerDb, "journalEntries", "journal-public")));
  await assertFails(getDoc(doc(playerDb, "journalEntries", "journal-gm")));
  await assertFails(getDoc(doc(playerDb, "journalEntries", "journal-revealed-hidden")));
  await assertSucceeds(getDoc(doc(playerDb, "journalEntries", "journal-revealed")));

  const playerSharedQuery = query(
    collection(playerDb, "journalEntries"),
    where("campaignId", "==", CAMPAIGN_ID),
    where("visibility", "in", ["public", "participants"])
  );
  const playerShared = await assertSucceeds(getDocs(playerSharedQuery));
  assert.equal(playerShared.size, 1);

  const revealedQuery = query(
    collection(playerDb, "journalEntries"),
    where("campaignId", "==", CAMPAIGN_ID),
    where("visibility", "==", "revealed"),
    where("revealed", "==", true)
  );
  const playerRevealed = await assertSucceeds(getDocs(revealedQuery));
  assert.equal(playerRevealed.size, 1);

  const gmDb = dbFor("gm-1");
  await assertSucceeds(getDoc(doc(gmDb, "journalEntries", "journal-gm")));
  const gmOnlyQuery = query(
    collection(gmDb, "journalEntries"),
    where("campaignId", "==", CAMPAIGN_ID),
    where("visibility", "==", "gm_only")
  );
  const gmOnly = await assertSucceeds(getDocs(gmOnlyQuery));
  assert.equal(gmOnly.size, 1);
});

test("players may create and edit their own participant notes but cannot publish secrets", async () => {
  const playerDb = dbFor("player-1");
  const newEntry = {
    id: "player-note",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    authorId: "player-1",
    title: "My note",
    content: "I noticed a strange symbol.",
    type: "clue",
    visibility: "participants",
    revealed: false,
    pinned: false,
    archived: false,
    chapterId: "",
    tags: ["symbol"],
    links: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  const ownRef = doc(playerDb, "journalEntries", "player-note");
  await assertSucceeds(setDoc(ownRef, newEntry));
  await assertSucceeds(updateDoc(ownRef, {
    content: "The symbol appears on the old gate.",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(ownRef, {
    visibility: "gm_only",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(ownRef, {
    revealed: true,
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(deleteDoc(ownRef));

  await assertFails(setDoc(doc(playerDb, "journalEntries", "fake-secret"), {
    ...newEntry,
    id: "fake-secret",
    visibility: "gm_only"
  }));
});

test("journal chapters are readable by members and writable only by campaign managers", async () => {
  await seed({
    content: [{
      path: "journalChapters/chapter-one",
      value: {
        id: "chapter-one",
        campaignId: CAMPAIGN_ID,
        ownerId: "owner-1",
        createdBy: "gm-1",
        title: "The Beginning",
        description: "The opening arc.",
        order: 0,
        archived: false,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    }]
  });
  const playerDb = dbFor("player-1");
  await assertSucceeds(getDoc(doc(playerDb, "journalChapters", "chapter-one")));
  await assertFails(setDoc(doc(playerDb, "journalChapters", "player-chapter"), {
    id: "player-chapter",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "player-1",
    title: "Player chapter",
    description: "",
    order: 1,
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  const gmDb = dbFor("gm-1");
  await assertSucceeds(setDoc(doc(gmDb, "journalChapters", "chapter-two"), {
    id: "chapter-two",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "The Next Arc",
    description: "Second chapter.",
    order: 1,
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});


test("campaign shops are visible by role while balances and transactions remain server-managed", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    for (const [id, visibility] of [["shop-public", "campaign"], ["shop-gm", "gm"]]) {
      await setDoc(doc(adminDb, "shops", id), {
        id,
        campaignId: CAMPAIGN_ID,
        ownerId: "owner-1",
        createdBy: "gm-1",
        name: id,
        description: "",
        location: "Market",
        visibility,
        maxDiscountBasisPoints: 500,
        bargainingEnabled: true,
        items: [],
        active: true,
        createdAt: new Date(),
        updatedAt: new Date()
      });
    }
    await setDoc(doc(adminDb, "campaigns", CAMPAIGN_ID, "marketWallets", "player-1"), {
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      userId: "player-1",
      balances: { gold: 100 },
      items: [],
      updatedAt: new Date()
    });
    await setDoc(doc(adminDb, "campaigns", CAMPAIGN_ID, "marketWallets", "player-2"), {
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      userId: "player-2",
      balances: { gold: 100 },
      items: [],
      updatedAt: new Date()
    });
  });
  const playerDb = dbFor("player-1");
  const otherDb = dbFor("player-2");
  const gmDb = dbFor("gm-1");
  await assertSucceeds(getDoc(doc(playerDb, "shops", "shop-public")));
  await assertFails(getDoc(doc(playerDb, "shops", "shop-gm")));
  await assertSucceeds(getDoc(doc(gmDb, "shops", "shop-gm")));
  await assertFails(updateDoc(doc(playerDb, "shops", "shop-public"), { active: false }));
  await assertSucceeds(getDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "marketWallets", "player-1")));
  await assertFails(getDoc(doc(otherDb, "campaigns", CAMPAIGN_ID, "marketWallets", "player-1")));
  await assertFails(updateDoc(
    doc(playerDb, "campaigns", CAMPAIGN_ID, "marketWallets", "player-1"),
    { "balances.gold": 999999 }
  ));
  await assertFails(setDoc(
    doc(playerDb, "campaigns", CAMPAIGN_ID, "marketWallets", "player-1"),
    { balances: { gold: 999999 } },
    { merge: true }
  ));
});

test("trade offers can only be read by their two participants or campaign managers", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(
      doc(context.firestore(), "campaigns", CAMPAIGN_ID, "members", "player-2"),
      membership("player-2", "player")
    );
    await setDoc(
      doc(context.firestore(), "campaigns", CAMPAIGN_ID, "participants", "player-2"),
      {
        campaignId: CAMPAIGN_ID,
        userId: "player-2",
        role: "player",
        status: "active",
        updatedAt: 1000
      }
    );
    await setDoc(doc(context.firestore(), "tradeOffers", "trade-1"), {
      id: "trade-1",
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      makerId: "player-1",
      targetId: "player-2",
      status: "pending"
    });
  });
  await assertSucceeds(getDoc(doc(dbFor("player-1"), "tradeOffers", "trade-1")));
  await assertSucceeds(getDoc(doc(dbFor("player-2"), "tradeOffers", "trade-1")));
  await assertSucceeds(getDoc(doc(dbFor("gm-1"), "tradeOffers", "trade-1")));
  await assertFails(getDoc(doc(dbFor("outsider"), "tradeOffers", "trade-1")));
  await assertFails(updateDoc(
    doc(dbFor("player-2"), "tradeOffers", "trade-1"),
    { status: "accepted" }
  ));
  await assertFails(setDoc(doc(dbFor("player-1"), "tradeOffers", "forged"), {
    id: "forged",
    campaignId: CAMPAIGN_ID,
    makerId: "player-1",
    targetId: "player-2",
    status: "accepted"
  }));
});


test("auction listings and bids are readable by campaign members but server-managed", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "auctions", "auction-1"), {
      id: "auction-1",
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      sellerId: "player-1",
      itemId: "relic",
      itemName: "Ancient Relic",
      quantity: 1,
      currency: "gold",
      startPrice: 100,
      minimumIncrement: 10,
      highestBid: 100,
      highestBidderId: "player-2",
      bidsCount: 1,
      endsAt: Date.now() + 3600000,
      status: "open",
      visibility: "campaign",
      createdAt: new Date(),
      updatedAt: new Date()
    });
    await setDoc(doc(adminDb, "auctions", "auction-1", "bids", "bid-1"), {
      campaignId: CAMPAIGN_ID,
      auctionId: "auction-1",
      bidderId: "player-2",
      amount: 100,
      currency: "gold",
      createdAt: new Date()
    });
  });
  const playerDb = dbFor("player-1");
  await assertSucceeds(getDoc(doc(playerDb, "auctions", "auction-1")));
  await assertSucceeds(getDoc(doc(playerDb, "auctions", "auction-1", "bids", "bid-1")));
  await assertFails(getDoc(doc(dbFor("outsider"), "auctions", "auction-1")));
  await assertFails(updateDoc(doc(playerDb, "auctions", "auction-1"), { highestBid: 999999 }));
  await assertFails(setDoc(doc(playerDb, "auctions", "forged"), {
    campaignId: CAMPAIGN_ID,
    sellerId: "player-1",
    status: "sold",
    visibility: "campaign"
  }));
  await assertFails(setDoc(doc(playerDb, "auctions", "auction-1", "bids", "fake-bid"), {
    bidderId: "player-1",
    amount: 999999
  }));
});


test("campaign timeline separates public events from GM-only secrets", async () => {
  const gmDb = dbFor("gm-1");
  const playerDb = dbFor("player-1");
  const publicEntry = {
    id: "timeline-public",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    type: "discovery",
    title: "The hidden gate",
    summary: "The group found a hidden gate.",
    chapter: "Prologue",
    location: "Old ruins",
    worldTime: "Year 12, Day 4",
    realTime: null,
    sequence: 10,
    visibility: "campaign",
    tags: ["mystery"],
    participants: ["player-1"],
    sessionId: null,
    questId: null,
    pinned: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  const publicRef = doc(gmDb, "campaignTimeline", "timeline-public");
  await assertSucceeds(setDoc(publicRef, publicEntry));
  await assertSucceeds(getDoc(doc(playerDb, "campaignTimeline", "timeline-public")));

  const secretRef = doc(gmDb, "campaignTimeline", "timeline-secret");
  await assertSucceeds(setDoc(secretRef, {
    ...publicEntry,
    id: "timeline-secret",
    type: "secret",
    title: "The patron's true identity",
    summary: "The patron is the exiled heir.",
    visibility: "gm"
  }));
  await assertFails(getDoc(doc(playerDb, "campaignTimeline", "timeline-secret")));
  await assertSucceeds(getDoc(secretRef));

  await assertFails(setDoc(doc(playerDb, "campaignTimeline", "player-forged"), {
    ...publicEntry,
    id: "player-forged",
    createdBy: "player-1"
  }));
  await assertSucceeds(updateDoc(publicRef, {
    pinned: true,
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(playerDb, "campaignTimeline", "timeline-public"), {
    pinned: false,
    updatedAt: serverTimestamp()
  }));
});


test("character progression rewards and quest claim ledgers are server-managed", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "characters", "character-player-1"), {
      id: "character-player-1",
      ownerId: "player-1",
      campaignId: CAMPAIGN_ID,
      name: "Aria"
    });
    await setDoc(doc(adminDb, "characters", "character-player-1", "progression", "state"), {
      campaignId: CAMPAIGN_ID,
      ownerId: "player-1",
      characterId: "character-player-1",
      experience: 250,
      rank: "B"
    });
    await setDoc(doc(adminDb, "characters", "character-player-1", "progressionEvents", "event-1"), {
      id: "event-1",
      campaignId: CAMPAIGN_ID,
      ownerId: "player-1",
      characterId: "character-player-1",
      actorId: "gm-1",
      experienceDelta: 100,
      previousExperience: 150,
      nextExperience: 250,
      previousRank: "C",
      nextRank: "B",
      reason: "Session reward",
      source: "quest_reward",
      createdAt: new Date()
    });
    await setDoc(doc(adminDb, "questRewardClaims", "claim-1"), {
      id: "claim-1",
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      questId: "quest-1",
      characterId: "character-player-1",
      userId: "player-1",
      grant: { experience: 100, currency: { gold: 20 } },
      createdAt: new Date()
    });
  });
  const playerDb = dbFor("player-1");
  const otherPlayerDb = dbFor("player-2");
  const progressionRef = doc(playerDb, "characters", "character-player-1", "progression", "state");
  await assertSucceeds(getDoc(progressionRef));
  await assertFails(updateDoc(progressionRef, { experience: 999999 }));
  await assertFails(setDoc(
    doc(playerDb, "characters", "character-player-1", "progression", "forged"),
    { experience: 999999, rank: "S" }
  ));
  await assertSucceeds(getDoc(doc(playerDb, "characters", "character-player-1", "progressionEvents", "event-1")));
  await assertFails(setDoc(
    doc(playerDb, "characters", "character-player-1", "progressionEvents", "forged-event"),
    { experienceDelta: 999999, reason: "Forged" }
  ));
  await assertSucceeds(getDoc(doc(playerDb, "questRewardClaims", "claim-1")));
  await assertFails(getDoc(doc(otherPlayerDb, "questRewardClaims", "claim-1")));
  await assertFails(setDoc(doc(playerDb, "questRewardClaims", "forged-claim"), {
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    questId: "quest-1",
    userId: "player-1",
    grant: { experience: 999999 }
  }));
});


test("campaign maps and tokens are shared by role and protect ownership", async () => {
  const gmDb = dbFor("gm-1");
  const playerDb = dbFor("player-1");
  const mapRef = doc(gmDb, "campaignMaps", "map-share-1");
  await assertSucceeds(setDoc(mapRef, {
    id: "map-share-1",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "The Old Ruins",
    description: "A shared battle map.",
    width: 2400,
    height: 1600,
    background: "",
    backgroundUrl: "",
    settings: { showGrid: true },
    grid: { type: "square" },
    layers: [],
    regions: [],
    points: [],
    elements: [],
    visibility: "campaign",
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(playerDb, "campaignMaps", "map-share-1")));

  const tokenRef = doc(playerDb, "campaignTokens", "token-player-1");
  await assertSucceeds(setDoc(tokenRef, {
    id: "token-player-1",
    campaignId: CAMPAIGN_ID,
    mapId: "map-share-1",
    ownerId: "owner-1",
    createdBy: "player-1",
    name: "Aria",
    imageUrl: "",
    x: 200,
    y: 300,
    width: 64,
    height: 64,
    rotation: 0,
    locked: false,
    visible: true,
    layerId: null,
    visibility: "campaign",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(gmDb, "campaignTokens", "token-player-1")));
  await assertSucceeds(updateDoc(tokenRef, {
    x: 400,
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(dbFor("player-2"), "campaignTokens", "token-player-1"), {
    x: 900,
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(gmDb, "campaignMaps", "map-share-1"), {
    ownerId: "player-1",
    updatedAt: serverTimestamp()
  }));
  await assertFails(getDoc(doc(dbFor("outsider"), "campaignMaps", "map-share-1")));
});

test("GM-only campaign maps and tokens remain hidden from players", async () => {
  const gmDb = dbFor("gm-1");
  const mapRef = doc(gmDb, "campaignMaps", "map-gm-only");
  await assertSucceeds(setDoc(mapRef, {
    id: "map-gm-only",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "Hidden Chamber",
    description: "Secret map.",
    width: 1000,
    height: 1000,
    background: "",
    backgroundUrl: "",
    settings: {},
    grid: {},
    layers: [],
    regions: [],
    points: [],
    elements: [],
    visibility: "gm",
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertFails(getDoc(doc(dbFor("player-1"), "campaignMaps", "map-gm-only")));
});


test("campaign journeys are manager-created and event visibility is enforced", async () => {
  const gmDb = dbFor("gm-1");
  const playerDb = dbFor("player-1");
  const journeyRef = doc(gmDb, "campaignJourneys", "journey-1");
  const journey = {
    id: "journey-1",
    campaignId: CAMPAIGN_ID,
    ownerId: "owner-1",
    createdBy: "gm-1",
    title: "Road to the Old City",
    description: "A long journey through the forest.",
    status: "planned",
    visibility: "campaign",
    waypoints: [
      { id: "start", name: "Village", distanceFromPrevious: 0, terrain: "road" },
      { id: "end", name: "City", distanceFromPrevious: 100, terrain: "forest" }
    ],
    legs: [{ distance: 100, totalDays: 3 }],
    currentWaypointIndex: 0,
    distanceTravelled: 0,
    totalDistance: 100,
    estimatedDays: 3,
    elapsedDays: 0,
    baseSpeed: 30,
    pace: "normal",
    weather: "clear",
    suppliesPerDay: 1,
    suppliesRequired: 3,
    suppliesConsumed: 0,
    events: [],
    startedAt: null,
    completedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await assertSucceeds(setDoc(journeyRef, journey));
  await assertSucceeds(getDoc(doc(playerDb, "campaignJourneys", "journey-1")));
  await assertFails(updateDoc(doc(playerDb, "campaignJourneys", "journey-1"), {
    status: "completed",
    updatedAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(playerDb, "campaignJourneys", "forged"), {
    ...journey,
    id: "forged",
    createdBy: "player-1"
  }));
  await assertSucceeds(updateDoc(journeyRef, {
    status: "travelling",
    startedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));

  const publicEvent = doc(gmDb, "campaignJourneys", "journey-1", "events", "public-event");
  await assertSucceeds(setDoc(publicEvent, {
    id: "public-event",
    campaignId: CAMPAIGN_ID,
    journeyId: "journey-1",
    ownerId: "owner-1",
    createdBy: "gm-1",
    type: "discovery",
    title: "Hidden trail",
    description: "The party finds an old trail.",
    visibility: "campaign",
    day: 1,
    createdAt: serverTimestamp()
  }));
  const secretEvent = doc(gmDb, "campaignJourneys", "journey-1", "events", "secret-event");
  await assertSucceeds(setDoc(secretEvent, {
    id: "secret-event",
    campaignId: CAMPAIGN_ID,
    journeyId: "journey-1",
    ownerId: "owner-1",
    createdBy: "gm-1",
    type: "note",
    title: "Secret encounter",
    description: "A hidden watcher follows the group.",
    visibility: "gm",
    day: 2,
    createdAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(playerDb, "campaignJourneys", "journey-1", "events", "public-event")));
  await assertFails(getDoc(doc(playerDb, "campaignJourneys", "journey-1", "events", "secret-event")));
});


test("community catalog only exposes approved content and prevents client moderation", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "nexusCommunityCatalog", "approved-template"), {
      id: "approved-template",
      authorId: "creator-1",
      authorDisplayName: "Creator",
      title: "Universal Dice",
      description: "A reusable dice profile.",
      category: "dice",
      tags: ["dice"],
      content: { faces: [1, 2, 3, 4, 5, 6] },
      status: "approved",
      visibility: "public",
      downloads: 10,
      ratingCount: 2,
      ratingSum: 9,
      averageRating: 4.5,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    await setDoc(doc(adminDb, "nexusCommunityCatalog", "pending-template"), {
      id: "pending-template",
      authorId: "creator-1",
      authorDisplayName: "Creator",
      title: "Pending Map",
      description: "Awaiting review.",
      category: "map",
      tags: ["map"],
      content: { width: 1000, height: 1000 },
      status: "pending",
      visibility: "public",
      downloads: 0,
      ratingCount: 0,
      ratingSum: 0,
      averageRating: 0,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date()
    });
  });
  const outsider = dbFor("player-1");
  const author = dbFor("creator-1");
  await assertSucceeds(getDoc(doc(outsider, "nexusCommunityCatalog", "approved-template")));
  await assertFails(getDoc(doc(outsider, "nexusCommunityCatalog", "pending-template")));
  await assertSucceeds(getDoc(doc(author, "nexusCommunityCatalog", "pending-template")));
  await assertFails(updateDoc(doc(author, "nexusCommunityCatalog", "pending-template"), {
    status: "approved",
    updatedAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(author, "nexusCommunityCatalog", "forged-approved"), {
    id: "forged-approved",
    authorId: "creator-1",
    title: "Forged",
    description: "Trying to bypass moderation.",
    category: "dice",
    tags: [],
    content: { faces: [1, 2] },
    status: "approved",
    visibility: "public",
    downloads: 0,
    ratingCount: 0,
    ratingSum: 0,
    averageRating: 0,
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});

test("community ratings, reports and installed library are server-managed", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "nexusCommunityCatalog", "rated-template"), {
      id: "rated-template",authorId:"creator-1",title:"Rules",description:"Rules",
      category:"rules",tags:[],content:{rule:"x"},status:"approved",visibility:"public",
      downloads:0,ratingCount:0,ratingSum:0,averageRating:0,version:1,
      createdAt:new Date(),updatedAt:new Date()
    });
    await setDoc(doc(adminDb, "nexusCommunityLibrary", "player-1", "items", "rated-template"), {
      id:"rated-template",title:"Rules",content:{rule:"x"},installedAt:new Date()
    });
    await setDoc(doc(adminDb, "nexusCommunityReports", "report-1"), {
      id:"report-1",templateId:"rated-template",reporterId:"player-1",
      reason:"Review this resource.",status:"open",createdAt:new Date()
    });
  });
  const playerDb=dbFor("player-1");
  const otherDb=dbFor("player-2");
  await assertSucceeds(getDoc(doc(playerDb,"nexusCommunityLibrary","player-1","items","rated-template")));
  await assertFails(getDoc(doc(otherDb,"nexusCommunityLibrary","player-1","items","rated-template")));
  await assertFails(setDoc(doc(playerDb,"nexusCommunityLibrary","player-1","items","forged"),{
    id:"forged",content:{unlocked:true}
  }));
  await assertFails(setDoc(doc(playerDb,"nexusCommunityCatalog","rated-template","ratings","player-1"),{
    userId:"player-1",rating:5,comment:"Great."
  }));
  await assertFails(setDoc(doc(playerDb,"nexusCommunityReports","forged"),{
    reporterId:"player-1",reason:"Forged"
  }));
  await assertFails(getDoc(doc(playerDb,"nexusCommunityReports","report-1")));
});


test("shared campaign dice rolls are visible by audience but cannot be forged by clients", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "campaigns", CAMPAIGN_ID, "sharedRolls", "roll-1"), {
      id: "roll-1",
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      userId: "player-1",
      count: 2,
      sides: 20,
      modifier: 3,
      faces: [17, 4],
      rawTotal: 21,
      total: 24,
      criticalCount: 0,
      failureCount: 0,
      formula: "2d20+3",
      reason: "Attack test",
      visibility: "campaign",
      createdAt: new Date()
    });
    await setDoc(doc(context.firestore(), "campaigns", CAMPAIGN_ID, "sharedRolls", "roll-secret"), {
      id: "roll-secret",
      campaignId: CAMPAIGN_ID,
      ownerId: "owner-1",
      userId: "gm-1",
      count: 1,
      sides: 20,
      modifier: 0,
      faces: [20],
      rawTotal: 20,
      total: 20,
      criticalCount: 1,
      failureCount: 0,
      formula: "1d20+0",
      reason: "Secret NPC test",
      visibility: "gm",
      createdAt: new Date()
    });
  });
  const playerDb = dbFor("player-1");
  const gmDb = dbFor("gm-1");
  await assertSucceeds(getDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "sharedRolls", "roll-1")));
  await assertFails(getDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "sharedRolls", "roll-secret")));
  await assertSucceeds(getDoc(doc(gmDb, "campaigns", CAMPAIGN_ID, "sharedRolls", "roll-secret")));
  await assertFails(setDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "sharedRolls", "forged"), {
    id: "forged",
    campaignId: CAMPAIGN_ID,
    userId: "player-1",
    faces: [20],
    total: 20,
    visibility: "campaign"
  }));
  await assertFails(updateDoc(doc(playerDb, "campaigns", CAMPAIGN_ID, "sharedRolls", "roll-1"), {
    total: 999999
  }));
});


test("campaign invitation records and hashed lookup documents are server-only", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb=context.firestore();
    await setDoc(doc(adminDb,"campaigns",CAMPAIGN_ID,"invitations","invite-1"),{
      id:"invite-1",campaignId:CAMPAIGN_ID,ownerId:"owner-1",
      createdBy:"gm-1",role:"player",tokenHash:"a".repeat(64),
      status:"active",uses:0,maxUses:1,expiresAt:new Date(Date.now()+86400000),
      createdAt:new Date(),updatedAt:new Date()
    });
    await setDoc(doc(adminDb,"campaignInviteLookups","a".repeat(64)),{
      campaignId:CAMPAIGN_ID,invitationId:"invite-1",createdAt:new Date()
    });
  });
  const gmDb=dbFor("gm-1");
  const playerDb=dbFor("player-1");
  await assertSucceeds(getDoc(doc(gmDb,"campaigns",CAMPAIGN_ID,"invitations","invite-1")));
  await assertFails(getDoc(doc(playerDb,"campaigns",CAMPAIGN_ID,"invitations","invite-1")));
  await assertFails(getDoc(doc(playerDb,"campaignInviteLookups","a".repeat(64))));
  await assertFails(setDoc(doc(gmDb,"campaignInviteLookups","forged"),{
    campaignId:CAMPAIGN_ID,invitationId:"invite-1"
  }));
  await assertFails(updateDoc(doc(gmDb,"campaigns",CAMPAIGN_ID,"invitations","invite-1"),{
    uses:999
  }));
});

test("campaign membership documents are readable to members but cannot be forged", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(),"campaigns",CAMPAIGN_ID,"members","player-1"),{
      campaignId:CAMPAIGN_ID,ownerId:"owner-1",userId:"player-1",
      role:"player",status:"active",joinedAt:new Date(),createdAt:new Date()
    });
  });
  const playerDb=dbFor("player-1");
  const anotherPlayerDb=dbFor("player-2");
  const gmDb=dbFor("gm-1");
  await assertSucceeds(getDoc(doc(playerDb,"campaigns",CAMPAIGN_ID,"members","player-1")));
  await assertFails(getDoc(doc(anotherPlayerDb,"campaigns",CAMPAIGN_ID,"members","player-1")));
  await assertSucceeds(getDoc(doc(gmDb,"campaigns",CAMPAIGN_ID,"members","player-1")));
  await assertFails(updateDoc(doc(playerDb,"campaigns",CAMPAIGN_ID,"members","player-1"),{
    role:"gm"
  }));
  await assertFails(setDoc(doc(playerDb,"campaigns",CAMPAIGN_ID,"members","forged"),{
    userId:"player-1",role:"owner",status:"active"
  }));
});


test("campaign dice presets are visible by audience and writable only by trusted functions", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb=context.firestore();
    await setDoc(doc(adminDb,"campaignDice","die-public"),{
      id:"die-public",campaignId:CAMPAIGN_ID,ownerId:"owner-1",createdBy:"gm-1",
      name:"Fortune Die",description:"Weighted die.",
      faces:[
        {id:"low",label:"Low",result:1,weight:5,type:"normal",effect:""},
        {id:"high",label:"High",result:10,weight:1,type:"critical",effect:"Bonus"}
      ],
      totalWeight:6,visibility:"campaign",createdAt:new Date(),updatedAt:new Date()
    });
    await setDoc(doc(adminDb,"campaignDice","die-secret"),{
      id:"die-secret",campaignId:CAMPAIGN_ID,ownerId:"owner-1",createdBy:"gm-1",
      name:"GM Die",description:"Hidden.",
      faces:[{id:"a",label:"A",result:1,weight:1,type:"normal",effect:""},{id:"b",label:"B",result:2,weight:1,type:"normal",effect:""}],
      totalWeight:2,visibility:"gm",createdAt:new Date(),updatedAt:new Date()
    });
  });
  const playerDb=dbFor("player-1");
  const gmDb=dbFor("gm-1");
  await assertSucceeds(getDoc(doc(playerDb,"campaignDice","die-public")));
  await assertFails(getDoc(doc(playerDb,"campaignDice","die-secret")));
  await assertSucceeds(getDoc(doc(gmDb,"campaignDice","die-secret")));
  await assertFails(setDoc(doc(gmDb,"campaignDice","forged"),{
    id:"forged",campaignId:CAMPAIGN_ID,ownerId:"owner-1",createdBy:"gm-1",
    name:"Forged Die",faces:[],visibility:"campaign"
  }));
});


test("NPC behavior profiles and private memories are visible only to campaign masters", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(),"campaigns",CAMPAIGN_ID,"npcBrains","npc-1"),{
      id:"npc-1",npcId:"npc-1",campaignId:CAMPAIGN_ID,ownerId:"owner-1",createdBy:"gm-1",
      brain:{
        npcId:"npc-1",name:"Mira",emotion:"suspicious",stress:40,
        personality:{traits:{courage:20,empathy:80}},
        goals:[{id:"secret",title:"Hide the relic",secret:true}],
        relationships:[{id:"rel-1",targetId:"player-1",trust:-50}],
        memories:[{id:"memory-1",text:"A secret meeting",visibility:"gm",importance:10,turn:1}]
      },
      createdAt:new Date(),updatedAt:new Date()
    });
  });
  const playerDb=dbFor("player-1");
  const gmDb=dbFor("gm-1");
  await assertFails(getDoc(doc(playerDb,"campaigns",CAMPAIGN_ID,"npcBrains","npc-1")));
  await assertSucceeds(getDoc(doc(gmDb,"campaigns",CAMPAIGN_ID,"npcBrains","npc-1")));
  await assertFails(setDoc(doc(gmDb,"campaigns",CAMPAIGN_ID,"npcBrains","forged"),{
    id:"forged",npcId:"npc-1",campaignId:CAMPAIGN_ID,brain:{memories:[]}
  }));
});


test("campaign chat is shared with members and GM-only messages stay private", async () => {
  const playerDb=dbFor("player-1");
  const gmDb=dbFor("gm-1");
  const publicMessage=doc(playerDb,"campaigns",CAMPAIGN_ID,"messages","player-message");
  await assertSucceeds(setDoc(publicMessage,{
    campaignId:CAMPAIGN_ID,
    ownerId:"owner-1",
    userId:"player-1",
    displayName:"Player One",
    channel:"general",
    visibility:"campaign",
    type:"text",
    text:"The gate is open.",
    createdAt:serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(gmDb,"campaigns",CAMPAIGN_ID,"messages","player-message")));

  const secretMessage=doc(gmDb,"campaigns",CAMPAIGN_ID,"messages","secret-message");
  await assertSucceeds(setDoc(secretMessage,{
    campaignId:CAMPAIGN_ID,
    ownerId:"owner-1",
    userId:"gm-1",
    displayName:"Game Master",
    channel:"general",
    visibility:"gm",
    type:"text",
    text:"The guardian is an illusion.",
    createdAt:serverTimestamp()
  }));
  await assertSucceeds(getDoc(secretMessage));
  await assertFails(getDoc(doc(playerDb,"campaigns",CAMPAIGN_ID,"messages","secret-message")));
  await assertFails(setDoc(doc(playerDb,"campaigns",CAMPAIGN_ID,"messages","forged"),{
    campaignId:CAMPAIGN_ID,ownerId:"owner-1",userId:"gm-1",
    displayName:"Game Master",channel:"general",visibility:"campaign",
    type:"text",text:"Forged",createdAt:serverTimestamp()
  }));
  await assertFails(setDoc(doc(playerDb,"campaigns",CAMPAIGN_ID,"messages","oversized"),{
    campaignId:CAMPAIGN_ID,ownerId:"owner-1",userId:"player-1",
    displayName:"Player One",channel:"general",visibility:"campaign",
    type:"text",text:"x".repeat(2001),createdAt:serverTimestamp()
  }));
  await assertFails(updateDoc(publicMessage,{text:"Edited by client"}));
});
