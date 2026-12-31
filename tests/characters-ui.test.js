import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(
  new URL("../src/characters/characters.js", import.meta.url),
  "utf8"
);

test("character workspace exposes search and campaign filters", () => {
  assert.match(source, /id="dnCharacterSearch"/);
  assert.match(source, /id="dnCharacterCampaignFilter"/);
  assert.match(source, /filterCharacters\(characters/);
  assert.match(source, /addEventListener\("input", handleSearchInput\)/);
  assert.match(source, /addEventListener\("change", handleCampaignFilterChange\)/);
});

test("character workspace removes filter listeners on destroy", () => {
  assert.match(source, /removeEventListener\("input", handleSearchInput\)/);
  assert.match(source, /removeEventListener\("change", handleCampaignFilterChange\)/);
});
