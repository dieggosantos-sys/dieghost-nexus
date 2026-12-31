import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/sheets/character-sheets.js", import.meta.url), "utf8");

test("character sheet workspace loads only the current user's characters and templates", () => {
  assert.match(source, /where\("ownerId", "==", user\.uid\)/);
  assert.match(source, /collection\(db, "characters"\)/);
  assert.match(source, /collection\(db, "sheets"\)/);
});

test("character sheet workspace calculates and validates typed data before saving", () => {
  assert.match(source, /calculateDerivedFields\(/);
  assert.match(source, /validateCharacterSheetData\(/);
  assert.match(source, /sheetTemplateId: template\.id/);
  assert.match(source, /sheetData: sheet/);
});

test("character sheet workspace renders the supported field types", () => {
  for (const type of ["derived", "checkbox", "textarea", "select", "resource", "number"]) {
    assert.ok(source.includes('field.type === "' + type + '"'), "Missing field type " + type);
  }
});
