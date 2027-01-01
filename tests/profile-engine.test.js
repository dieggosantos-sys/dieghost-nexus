import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PROFILE_PREFERENCES,
  PROFILE_LIMITS,
  createProfileDocument,
  normalizePreferences,
  normalizeProfile,
  sanitizeAvatarUrl,
  validateProfile
} from "../src/profile/profile-engine.js";

test("profile normalization trims and bounds public fields", () => {
  const profile = normalizeProfile({
    displayName: "  DieGhost Explorer  ",
    bio: "  Game master  ",
    avatarUrl: "https://example.com/avatar.png"
  });
  assert.equal(profile.displayName, "DieGhost Explorer");
  assert.equal(profile.bio, "Game master");
  assert.equal(profile.avatarUrl, "https://example.com/avatar.png");
  assert.equal(normalizeProfile({}, { displayName: "User" }).displayName, "User");
});

test("avatar URLs must use HTTPS", () => {
  assert.equal(sanitizeAvatarUrl("http://example.com/avatar.png"), "");
  assert.equal(sanitizeAvatarUrl("javascript:alert(1)"), "");
  assert.equal(sanitizeAvatarUrl("https://example.com/avatar.png"), "https://example.com/avatar.png");
});

test("profile validation reports overlong names, bios and unsafe avatar URLs", () => {
  assert.equal(validateProfile({ displayName: "a".repeat(PROFILE_LIMITS.displayName + 1) }).valid, false);
  assert.equal(validateProfile({ bio: "a".repeat(PROFILE_LIMITS.bio + 1) }).valid, false);
  assert.equal(validateProfile({ avatarUrl: "data:image/svg+xml,<svg/>" }).valid, false);
  assert.equal(validateProfile({ displayName: "Normal", bio: "Hello", avatarUrl: "" }).valid, true);
});

test("profile preferences normalize against supported theme and accessibility values", () => {
  const value = normalizePreferences({
    theme: "unknown",
    density: "compact",
    diceStyle: "2d",
    language: "en",
    reducedMotion: true,
    soundEffects: false,
    desktopNotifications: true
  });
  assert.equal(value.theme, DEFAULT_PROFILE_PREFERENCES.theme);
  assert.equal(value.density, "compact");
  assert.equal(value.diceStyle, "2d");
  assert.equal(value.language, "en");
  assert.equal(value.reducedMotion, true);
  assert.equal(value.soundEffects, false);
  assert.equal(value.desktopNotifications, true);
  assert.equal(value.showOnlineStatus, true);
});

test("profile documents are strictly scoped to a valid account id", () => {
  const result = createProfileDocument({
    userId: "user-1",
    profile: { displayName: "Player" },
    preferences: { theme: "light" },
    now: 123
  });
  assert.equal(result.ownerId, "user-1");
  assert.equal(result.displayName, "Player");
  assert.equal(result.preferences.theme, "light");
  assert.equal(result.updatedAt, 123);
  assert.throws(() => createProfileDocument({ userId: "../other" }));
});
