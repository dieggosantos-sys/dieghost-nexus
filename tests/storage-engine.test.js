import test from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_UPLOAD_TYPES,
  STORAGE_LIMITS,
  createStorageObjectPath,
  sanitizeStorageName,
  validateUploadFile
} from "../src/storage/storage-engine.js";

test("storage upload validation accepts supported file types within the size limit", () => {
  const result = validateUploadFile({
    name: "Mapa da Campanha.webp",
    type: "image/webp",
    size: 1024
  });
  assert.equal(result.valid, true);
  assert.equal(result.name, "Mapa-da-Campanha.webp");
  assert.ok(ALLOWED_UPLOAD_TYPES.includes("application/pdf"));
});

test("storage upload validation rejects invalid, empty, oversized and unsupported files", () => {
  assert.equal(validateUploadFile(null).valid, false);
  assert.equal(validateUploadFile({ name: "", type: "image/png", size: 1 }).valid, false);
  assert.equal(validateUploadFile({ name: "vazio.png", type: "image/png", size: 0 }).valid, false);
  assert.equal(validateUploadFile({
    name: "grande.mp4",
    type: "video/mp4",
    size: STORAGE_LIMITS.maxFileBytes + 1
  }).valid, false);
  assert.equal(validateUploadFile({
    name: "script.js",
    type: "application/javascript",
    size: 10
  }).valid, false);
});

test("storage names neutralize path traversal and unsafe characters", () => {
  const name = sanitizeStorageName("../../<imagem> teste.png");
  assert.equal(name.includes("/"), false);
  assert.equal(name.includes(".."), false);
  assert.equal(name.includes("<"), false);
  assert.ok(name.length <= STORAGE_LIMITS.maxNameLength);
});

test("storage object paths are scoped to users or campaigns and reject invalid identifiers", () => {
  assert.equal(
    createStorageObjectPath({
      userId: "user-1",
      category: "maps",
      fileName: "mapa.png",
      uniqueId: "file-1"
    }),
    "users/user-1/maps/file-1_mapa.png"
  );
  assert.equal(
    createStorageObjectPath({
      userId: "user-1",
      campaignId: "campaign-1",
      category: "documents",
      fileName: "regras.pdf",
      uniqueId: "file-2"
    }),
    "campaigns/campaign-1/users/user-1/documents/file-2_regras.pdf"
  );
  assert.throws(() => createStorageObjectPath({
    userId: "user/attacker",
    category: "maps",
    fileName: "x.png",
    uniqueId: "id"
  }));
  assert.throws(() => createStorageObjectPath({
    userId: "user-1",
    category: "../campaigns",
    fileName: "x.png",
    uniqueId: "id"
  }));
});
