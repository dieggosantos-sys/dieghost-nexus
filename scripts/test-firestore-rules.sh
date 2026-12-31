#!/usr/bin/env bash
set -euo pipefail
npx firebase-tools emulators:exec --only firestore --project demo-dieghost-nexus "node --test tests/emulator/firestore-rules.test.js"
