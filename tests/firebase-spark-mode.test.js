import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("Firebase config declares Spark mode and disables billable services", () => {
  const source = read("../src/firebase/config.js");
  assert.match(source, /FIREBASE_PLAN\s*=\s*"spark"/);
  assert.match(source, /CLOUD_STORAGE_ENABLED\s*=\s*false/);
  assert.match(source, /CLOUD_FUNCTIONS_ENABLED\s*=\s*false/);
  assert.doesNotMatch(source, /firebase-storage\.js/);
  assert.doesNotMatch(source, /firebase-functions\.js/);
  assert.match(source, /messagingSenderId:\s*"1002625688015"/);
  assert.match(source, /appId:\s*"1:1002625688015:web:8d5133353131aaeb5432ba"/);
});

test("default deployment targets Firestore and Hosting only", () => {
  const pkg = JSON.parse(read("../package.json"));
  assert.match(pkg.scripts["firebase:deploy"], /--only firestore,hosting/);
  assert.doesNotMatch(pkg.scripts["firebase:deploy"], /storage|functions/);
  assert.match(pkg.scripts["firebase:deploy:paid"], /firestore,storage,functions,hosting/);
});

test("JavaScript validation uses a cross-platform Node.js script", () => {
  const pkg = JSON.parse(read("../package.json"));
  const checker = read("../scripts/check-js.js");
  assert.equal(pkg.scripts["check:js"], "node scripts/check-js.js");
  assert.match(checker, /node:child_process/);
  assert.match(checker, /process\.execPath/);
  assert.doesNotMatch(pkg.scripts["check:js"], /find .*xargs/);
});

test("Firebase Hosting serves the unbundled app and ignores development files", () => {
  const config = JSON.parse(read("../firebase.json"));
  assert.equal(config.hosting.public, ".");
  assert.ok(config.hosting.ignore.includes("functions/**"));
  assert.ok(config.hosting.ignore.includes("tests/**"));
  assert.ok(config.hosting.ignore.includes("firestore.rules"));
  assert.ok(config.hosting.ignore.includes("storage.rules"));
});

test("personal library stores blobs in IndexedDB instead of Firebase Storage", () => {
  const source = read("../src/storage/library-storage.js");
  assert.match(source, /indexedDB\.open/);
  assert.match(source, /IDBDatabase|objectStore/);
  assert.doesNotMatch(source, /firebase-storage\.js/);
  assert.doesNotMatch(source, /uploadBytesResumable|getDownloadURL|getBlob\(/);
  assert.match(source, /local:\/\//);
  assert.match(source, /campaignId\)/);
});

test("local library UI warns that campaign uploads are not cloud shared", () => {
  const source = read("../src/storage/library-ui.js");
  assert.match(source, /neste navegador/i);
  assert.match(source, /não são sincronizados/i);
  assert.doesNotMatch(source, /listCampaignsForUser/);
});

test("server-only features are explicitly gated in Spark mode", () => {
  const files = [
    "../src/campaigns/campaign-sharing.js",
    "../src/campaigns/campaign-firestore.js",
    "../src/economy/market.js",
    "../src/quests/quest-ui.js",
    "../src/community/community.js",
    "../src/dice/campaign-rolls.js"
  ];
  for (const file of files) {
    const source = read(file);
    assert.match(source, /CLOUD_FUNCTIONS_ENABLED/);
  }
  assert.match(read("../src/dice/campaign-rolls.js"), /localRolls/);
});

test("email/password and Google sign-in are wired to Firebase Authentication", () => {
  const auth = read("../src/auth/auth.js");
  const html = read("../index.html");
  assert.match(auth, /createUserWithEmailAndPassword/);
  assert.match(auth, /signInWithEmailAndPassword/);
  assert.match(auth, /GoogleAuthProvider/);
  assert.match(auth, /signInWithPopup/);
  assert.match(html, /loginWithGoogle/);
  assert.match(html, /googleLogin/);
});
