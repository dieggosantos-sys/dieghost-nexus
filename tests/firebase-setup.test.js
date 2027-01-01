import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = readFileSync(new URL("../src/firebase/config.js", import.meta.url), "utf8");
const auth = readFileSync(new URL("../src/auth/auth.js", import.meta.url), "utf8");
const firebaseJSON = JSON.parse(readFileSync(new URL("../firebase.json", import.meta.url), "utf8"));
const packageJSON = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("Firebase readiness uses the registered web app identifiers", () => {
  assert.match(config, /messagingSenderId:\s*"1002625688015"/);
  assert.match(config, /appId:\s*"1:1002625688015:web:8d5133353131aaeb5432ba"/);
  assert.match(config, /firebaseConfig\.messagingSenderId/);
  assert.match(config, /firebaseConfig\.appId/);
  assert.match(config, /FIREBASE_PLAN\s*=\s*"spark"/);
});

test("Firebase Spark mode disables billable Storage and Cloud Functions SDK initialization", () => {
  assert.match(config, /CLOUD_STORAGE_ENABLED\s*=\s*false/);
  assert.match(config, /CLOUD_FUNCTIONS_ENABLED\s*=\s*false/);
  assert.doesNotMatch(config, /firebase-storage\.js/);
  assert.doesNotMatch(config, /firebase-functions\.js/);
});

test("login and registration require valid Firebase web configuration", () => {
  assert.match(auth, /function requireFirebaseConfiguration\(\)/);
  assert.match(auth, /if \(!firebaseConfigReady\)/);
  assert.match(auth, /requireFirebaseConfiguration\(\);[\s\S]*?createUserWithEmailAndPassword/);
  assert.match(auth, /requireFirebaseConfiguration\(\);[\s\S]*?signInWithEmailAndPassword/);
  assert.match(auth, /GoogleAuthProvider/);
  assert.match(auth, /signInWithPopup/);
  assert.match(auth, /if \(!firebaseConfigReady\) \{\s*callback\(null\)/);
});

test("default Firebase deployment targets the project using Spark-safe services only", () => {
  const projectId = config.match(/projectId:\s*"([^"]+)"/)?.[1];
  assert.ok(projectId, "Firebase project ID is missing.");
  const deployment = packageJSON.scripts["firebase:deploy"];
  assert.match(
    deployment,
    new RegExp("--project\\s+"+projectId.replace(/[.*+?^${}()|[\\]\\\\]/g,"\\$&"))
  );
  assert.match(deployment, /--only firestore,hosting/);
  assert.doesNotMatch(deployment, /storage|functions/);
  assert.match(packageJSON.scripts["firebase:deploy:paid"], /firestore,storage,functions,hosting/);
  assert.equal(firebaseJSON.firestore.rules, "firestore.rules");
  assert.equal(firebaseJSON.firestore.indexes, "firestore.indexes.json");
  assert.equal(firebaseJSON.hosting.public, ".");
  assert.ok(firebaseJSON.hosting.ignore.includes("functions/**"));
});

test("emulator configuration remains available for local security regression tests", () => {
  assert.equal(firebaseJSON.emulators.firestore.port, 8080);
  assert.equal(firebaseJSON.emulators.storage.port, 9199);
  assert.equal(firebaseJSON.emulators.auth.port, 9099);
  assert.equal(firebaseJSON.functions.runtime, "nodejs22");
  assert.equal(firebaseJSON.storage.rules, "storage.rules");
});
