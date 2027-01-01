import test from "node:test";
import assert from "node:assert/strict";
import {
  COMMUNITY_CATEGORIES,
  COMMUNITY_LIMITS,
  createCommunityTemplate,
  filterCommunityTemplates,
  normalizeCommunityRating,
  normalizeCommunityTags,
  sanitizeCommunityPayload,
  validateCommunityTemplate
} from "../src/community/community-engine.js";

test("community template accepts valid JSON models and bounds tags", () => {
  const model = createCommunityTemplate({
    userId: "author-1",
    authorName: "Author",
    title: "Fantasy encounter table",
    description: "A reusable encounter table.",
    category: "random-tables",
    tags: ["Fantasy", "COMBAT", "fantasy", "", "Encounters"],
    payload: { entries: [{ weight: 2, result: "Wolf" }] },
    now: 1000
  });
  assert.equal(model.ownerId, "author-1");
  assert.equal(model.status, "published");
  assert.deepEqual(model.tags, ["fantasy", "combat", "encounters"]);
  assert.equal(model.ratingAverage, 0);
  assert.equal(model.downloads, 0);
});

test("community payload sanitizer rejects prototype pollution and unsafe object types", () => {
  const polluted = JSON.parse('{"__proto__":{"admin":true}}');
  assert.throws(() => sanitizeCommunityPayload(polluted), /insegura/);
  assert.throws(() => sanitizeCommunityPayload(new Date()), /JSON simples/);
  assert.throws(() => sanitizeCommunityPayload({ nested: { value: 1 } }, {}, COMMUNITY_LIMITS.depth + 1));
  assert.throws(() => sanitizeCommunityPayload({ value: Number.NaN }));
});

test("community model payload size and structure are validated", () => {
  assert.equal(validateCommunityTemplate({
    title: "Rules",
    description: "Rules",
    category: "rules",
    payload: { rules: [] }
  }).valid, true);
  assert.equal(validateCommunityTemplate({
    title: "",
    description: "",
    category: "wrong",
    payload: []
  }).valid, false);
  assert.throws(() => sanitizeCommunityPayload({ text: "x".repeat(100001) }));
  assert.ok(COMMUNITY_CATEGORIES.includes("maps"));
});

test("community tags, ratings and filters normalize safely", () => {
  assert.deepEqual(normalizeCommunityTags(["RPG", "rpg", "fantasy"]), ["rpg", "fantasy"]);
  assert.deepEqual(normalizeCommunityRating({ stars: 4, comment: " Good " }), {
    stars: 4,
    comment: "Good"
  });
  assert.throws(() => normalizeCommunityRating({ stars: 0 }));
  const records = [
    { title: "Dark Forest", description: "Night encounters", category: "maps", tags: ["wood"], status: "published", visibility: "public" },
    { title: "Hidden", description: "Unlisted", category: "maps", tags: [], status: "published", visibility: "private" },
    { title: "Draft", description: "Not public", category: "maps", tags: [], status: "draft", visibility: "public" }
  ];
  assert.equal(filterCommunityTemplates(records, { category: "maps", query: "forest" }).length, 1);
  assert.equal(filterCommunityTemplates(records, { category: "all" }).length, 1);
});
