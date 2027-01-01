import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = readFileSync(new URL("../src/firebase/config.js", import.meta.url), "utf8");
const auth = readFileSync(new URL("../src/auth/auth.js", import.meta.url), "utf8");
const firebaseJSON = JSON.parse(readFileSync(new URL("../firebase.json", import.meta.url), "utf8"));
const packageJSON = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("Firebase readiness requires the actual web app sender ID and app ID", () => {
  assert.match(config, /messagingSenderId:\s*"COLOQUE_SEU_MESSAGING_SENDER_ID"/);
  assert.match(config, /appId:\s*"COLOQUE_SEU_APP_ID"/);
  assert.match(config, /firebaseConfig\.messagingSenderId/);
  assert.match(config, /firebaseConfig\.appId/);
  assert.match(config, /!String\(firebaseConfig\.messagingSenderId\)\.startsWith\("COLOQUE_"/);
  assert.match(config, /!String\(firebaseConfig\.appId\)\.startsWith\("COLOQUE_"/);
});

test("login and registration return an explicit setup error until Firebase web configuration is complete", () => {
  assert.match(auth, /function requireFirebaseConfiguration\(\)/);
  assert.match(auth, /if \(!firebaseConfigReady\)/);
  assert.match(auth, /requireFirebaseConfiguration\(\);[\s\S]*?createUserWithEmailAndPassword/);
  assert.match(auth, /requireFirebaseConfiguration\(\);[\s\S]*?signInWithEmailAndPassword/);
  assert.match(auth, /if \(!firebaseConfigReady\) \{\s*callback\(null\)/);
});

test("one-command Firebase deployment targets the intended project and every deployable service", () => {
  const projectId = config.match(/projectId:\s*"([^"]+)"/)?.[1];
  assert.ok(projectId, "Firebase project ID is missing.");
  assert.match(
    packageJSON.scripts["firebase:deploy"],
    new RegExp("--project\\s+"+projectId.replace(/[.*+?^{}()|[\]\\]/g,"\\$&"))
  );
  for (const service of ["firestore", "storage", "functions"]) {
    assert.ok(
      packageJSON.scripts["firebase:deploy"].includes(service),
      `Firebase deploy script is missing ${service}.`
    );
  }
  assert.equal(firebaseJSON.firestore.rules, "firestore.rules");
  assert.equal(firebaseJSON.firestore.indexes, "firestore.indexes.json");
  assert.equal(firebaseJSON.storage.rules, "storage.rules");
  assert.equal(firebaseJSON.functions.source, "functions");
});

test("Firebase configuration has emulator services matching the security test setup", () => {
  assert.equal(firebaseJSON.emulators.firestore.port, 8080);
  assert.equal(firebaseJSON.emulators.storage.port, 9199);
  assert.equal(firebaseJSON.emulators.auth.port, 9099);
  assert.equal(firebaseJSON.functions.runtime, "nodejs22");
});
