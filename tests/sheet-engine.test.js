import test from "node:test";
import assert from "node:assert/strict";
import {
  addSheetField,
  calculateDerivedFields,
  createCharacterSheetData,
  createSheetTemplate,
  removeSheetField,
  setSheetValue,
  updateSheetField,
  validateCharacterSheetData,
  validateSheetTemplate
} from "../src/sheets/sheet-engine.js";

function template() {
  return createSheetTemplate({
    id: "hero-sheet",
    name: "Hero",
    sections: [{ id: "main", title: "Principal" }],
    fields: [
      { id: "strength-id", key: "strength", label: "Força", type: "number", defaultValue: 4 },
      { id: "level-id", key: "level", label: "Nível", type: "number", defaultValue: 2 },
      { id: "power-id", key: "power", label: "Poder", type: "derived", formula: { op: "sum", fields: ["strength", "level"] } },
      { id: "class-id", key: "className", label: "Classe", type: "select", options: ["Mage", "Warrior"], defaultValue: "Mage" }
    ]
  });
}

test("sheet template validates and rejects unsafe or duplicate keys", () => {
  assert.equal(validateSheetTemplate(template()).valid, true);
  assert.throws(() => createSheetTemplate({ name: "Bad", fields: [{ key: "__proto__" }] }), /Identificador/);
  assert.throws(() => addSheetField(template(), { key: "strength", label: "Duplicado" }), /identificador/);
});

test("sheet fields can be added, edited and removed", () => {
  let model = addSheetField(template(), { id: "bio", key: "biography", label: "Biografia", type: "textarea" });
  model = updateSheetField(model, "bio", { label: "História" });
  assert.equal(model.fields.at(-1).label, "História");
  model = removeSheetField(model, "bio");
  assert.equal(model.fields.some(field => field.id === "bio"), false);
});

test("character sheet values use typed defaults and validation", () => {
  const model = template();
  let sheet = createCharacterSheetData(model);
  assert.equal(sheet.values.strength, 4);
  assert.equal(sheet.values.className, "Mage");
  sheet = setSheetValue(model, sheet, "strength", 9);
  assert.equal(sheet.values.strength, 9);
  assert.throws(() => setSheetValue(model, sheet, "className", "Rogue"), /Opção inválida/);
  assert.throws(() => setSheetValue(model, sheet, "power", 99), /calculados/);
});

test("required sheet values are validated and select fields get a safe default", () => {
  const model = createSheetTemplate({
    name: "Required",
    fields: [
      { key: "name", label: "Nome", type: "text", required: true },
      { key: "role", label: "Função", type: "select", options: ["Mage", "Scout"], defaultValue: "" }
    ]
  });
  const sheet = createCharacterSheetData(model);
  assert.equal(sheet.values.role, "Mage");
  assert.equal(validateCharacterSheetData(model, sheet).valid, false);
  const completed = setSheetValue(model, sheet, "name", "Ari");
  assert.equal(validateCharacterSheetData(model, completed).valid, true);
});
test("resource fields are clamped and numeric fields respect bounds", () => {
  const model = createSheetTemplate({
    name: "Resources",
    fields: [
      { key: "health", label: "Vida", type: "resource", defaultValue: { current: 5, max: 10 } },
      { key: "armor", label: "Armadura", type: "number", min: 0, max: 20 }
    ]
  });
  const sheet = createCharacterSheetData(model, { health: { current: 50, max: 10 }, armor: 10 });
  assert.deepEqual(sheet.values.health, { current: 10, max: 10 });
  assert.throws(() => setSheetValue(model, sheet, "armor", 50), /máximo/);
});

test("derived fields calculate dependencies without executing arbitrary code", () => {
  const model = template();
  const sheet = calculateDerivedFields(model, createCharacterSheetData(model));
  assert.equal(sheet.values.power, 6);
});

test("circular and invalid derived dependencies are rejected", () => {
  const model = createSheetTemplate({
    name: "Circular",
    fields: [
      { key: "a", type: "derived", formula: { op: "sum", fields: ["b"] } },
      { key: "b", type: "derived", formula: { op: "sum", fields: ["a"] } }
    ]
  });
  const sheet = createCharacterSheetData(model);
  assert.throws(() => calculateDerivedFields(model, sheet), /circular/);
  const invalid = createSheetTemplate({
    name: "Broken",
    fields: [{ key: "total", type: "derived", formula: { op: "sum", fields: ["missing"] } }]
  });
  assert.equal(validateSheetTemplate(invalid).valid, false);
});
