import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateRatingAggregate,
  validateCommunityRatingInput
} from "../functions/src/community-core.js";

test("community rating input validates identity, stars and bounded comments", () => {
  assert.deepEqual(validateCommunityRatingInput({
    userId: "user-1",
    templateId: "template-1",
    stars: 5,
    comment: "Excelente modelo."
  }), {
    userId: "user-1",
    templateId: "template-1",
    stars: 5,
    comment: "Excelente modelo."
  });
  assert.throws(() => validateCommunityRatingInput({
    userId: "../owner", templateId: "template-1", stars: 5
  }));
  assert.throws(() => validateCommunityRatingInput({
    userId: "user-1", templateId: "template-1", stars: 6
  }));
  assert.throws(() => validateCommunityRatingInput({
    userId: "user-1", templateId: "template-1", stars: 3,
    comment: "x".repeat(501)
  }));
});

test("rating aggregation creates a new score and replaces an existing score", () => {
  assert.deepEqual(calculateRatingAggregate({
    currentAverage: 0,
    currentCount: 0,
    nextStars: 5
  }), { ratingCount: 1, ratingAverage: 5 });
  assert.deepEqual(calculateRatingAggregate({
    currentAverage: 4,
    currentCount: 2,
    previousStars: 5,
    nextStars: 3
  }), { ratingCount: 2, ratingAverage: 3.5 });
});

test("rating aggregation rejects malformed counters and values", () => {
  assert.throws(() => calculateRatingAggregate({
    currentAverage: -1, currentCount: 2, nextStars: 4
  }));
  assert.throws(() => calculateRatingAggregate({
    currentAverage: 3, currentCount: 2, nextStars: 10
  }));
});
