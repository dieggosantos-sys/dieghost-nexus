import test from "node:test";
import assert from "node:assert/strict";
import { FirestoreCollectionSync } from "../src/core/firestore-collection-sync.js";

test("initial sync merges local-only records and prefers newer remote records", () => {
  const local = [
    { id: "offline", ownerId: "user-a", name: "Offline map", updatedAt: 10 },
    { id: "shared-id", ownerId: "user-a", name: "Older local", updatedAt: 10 },
    { id: "newer-local", ownerId: "user-a", name: "Newer local", updatedAt: 30 }
  ];
  const remote = [
    { id: "shared-id", ownerId: "user-a", name: "Remote map", updatedAt: 20 },
    { id: "newer-local", ownerId: "user-a", name: "Older remote", updatedAt: 20 },
    { id: "remote-only", ownerId: "user-a", name: "Cloud map", updatedAt: 15 }
  ];
  const merged = FirestoreCollectionSync.mergeInitialRecords(local, remote, "user-a");
  const byId = new Map(merged.map(record => [record.id, record]));
  assert.equal(byId.size, 4);
  assert.equal(byId.get("offline").name, "Offline map");
  assert.equal(byId.get("shared-id").name, "Remote map");
  assert.equal(byId.get("newer-local").name, "Newer local");
  assert.equal(byId.get("remote-only").name, "Cloud map");
});

test("sync filters invalid owners and malformed records", () => {
  const merged = FirestoreCollectionSync.mergeInitialRecords([
    { id: "owned", ownerId: "user-a" },
    { id: "other", ownerId: "user-b" },
    { ownerId: "user-a" },
    { id: "with/slash", ownerId: "user-a" }
  ], [], "user-a");
  assert.deepEqual(merged.map(record => record.id), ["owned"]);
});

test("Firestore timestamps are normalized to milliseconds", () => {
  assert.equal(FirestoreCollectionSync.timestampValue(1000), 1000);
  assert.equal(FirestoreCollectionSync.timestampValue(new Date(2000)), 2000);
  assert.equal(FirestoreCollectionSync.timestampValue({ toMillis: () => 3000 }), 3000);
  assert.equal(FirestoreCollectionSync.timestampValue("invalid"), 0);
});
