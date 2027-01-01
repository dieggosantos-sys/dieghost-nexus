import test from "node:test";
import assert from "node:assert/strict";
import {
  createFogState, setFogCell, revealFogArea, hideFogArea,
  isFogRevealed, getFogStats, resetFog, revealAllFog,
  getFogView, setFogVisibilityMode, setFogCellForUser,
  revealFogAreaForUser, hideFogAreaForUser, resetFogForUser,
  revealAllFogForUser, applyFogCommand
} from "../src/virtual-table/fog-of-war.js";

test("fog state creates a bounded cell grid", () => {
  const fog = createFogState({ width: 250, height: 150, cellSize: 50 });
  assert.equal(fog.columns, 5);
  assert.equal(fog.rows, 3);
  assert.equal(fog.revealed.length, 0);
});

test("fog state rejects grids above the cell limit", () => {
  assert.throws(() => createFogState({ width: 100000, height: 100000, cellSize: 1 }), /limite de células/);
});

test("revealing and hiding a single cell is immutable", () => {
  const original = createFogState({ width: 200, height: 200, cellSize: 50 });
  const revealed = setFogCell(original, 1, 2, true);
  assert.deepEqual(original.revealed, []);
  assert.equal(isFogRevealed(revealed, 1, 2), true);
  const hidden = setFogCell(revealed, 1, 2, false);
  assert.equal(isFogRevealed(hidden, 1, 2), false);
});

test("fog cell operations reject coordinates outside the map", () => {
  const fog = createFogState({ width: 100, height: 100, cellSize: 50 });
  assert.throws(() => setFogCell(fog, 2, 0), /fora dos limites/);
  assert.throws(() => isFogRevealed(fog, -1, 0), /fora dos limites/);
});

test("radius reveal exposes cells whose centers are inside the radius", () => {
  const fog = createFogState({ width: 300, height: 300, cellSize: 50 });
  const revealed = revealFogArea(fog, 75, 75, 1);
  assert.equal(revealed.revealed.length, 1);
  assert.equal(isFogRevealed(revealed, 1, 1), true);
  assert.equal(isFogRevealed(revealed, 2, 1), false);
});

test("radius reveal and hide are bounded and reversible", () => {
  const fog = createFogState({ width: 300, height: 300, cellSize: 50 });
  const revealed = revealFogArea(fog, 150, 150, 80);
  assert.ok(revealed.revealed.length > 1);
  const hidden = hideFogArea(revealed, 150, 150, 80);
  assert.equal(hidden.revealed.length, 0);
});

test("disabled fog treats all cells as visible without changing stored reveals", () => {
  const fog = createFogState({ width: 100, height: 100, cellSize: 50, enabled: false });
  assert.equal(isFogRevealed(fog, 1, 1), true);
  assert.equal(getFogStats(fog).percentage, 100);
});

test("fog statistics report visible and hidden cells", () => {
  const fog = createFogState({ width: 200, height: 100, cellSize: 50 });
  const next = setFogCell(fog, 0, 0);
  assert.deepEqual(getFogStats(next), { total: 8, revealed: 1, hidden: 7, percentage: 13 });
});

test("fog can be reset or fully revealed", () => {
  const fog = createFogState({ width: 100, height: 100, cellSize: 50 });
  const all = revealAllFog(fog);
  assert.equal(getFogStats(all).percentage, 100);
  assert.equal(resetFog(all).revealed.length, 0);
});

test("imported fog state discards malformed and out-of-range cell keys", () => {
  const fog = createFogState({ width: 100, height: 100, cellSize: 50, revealed: ["0:0", "bad", "9:9", "__proto__"] });
  assert.deepEqual(fog.revealed, ["0:0"]);
});

test("GM fog commands enforce role permissions and support targeted player visibility", () => {
  const fog = setFogVisibilityMode(createFogState({ width: 200, height: 100, cellSize: 50 }), "individual");
  assert.throws(() => applyFogCommand(fog, { actorRole: "player", action: "reveal_all" }), /Somente o mestre/);
  const revealed = applyFogCommand(fog, { actorRole: "gm", action: "reveal_area", targetUserId: "playerA", x: 25, y: 25, radius: 1 });
  assert.equal(getFogView(revealed, "playerA").revealed.length, 1);
  assert.equal(getFogView(revealed, "playerB").revealed.length, 0);
  const cleared = applyFogCommand(revealed, { actorRole: "owner", action: "reset_player", targetUserId: "playerA" });
  assert.equal(getFogView(cleared, "playerA").revealed.length, 0);
});

test("personal fog area reveal and hide affect only the selected player", () => {
  const base = setFogVisibilityMode(createFogState({ width: 300, height: 300, cellSize: 50 }), "individual");
  const revealed = revealFogAreaForUser(base, "playerA", 150, 150, 80);
  assert.ok(getFogView(revealed, "playerA").revealed.length > 1);
  assert.equal(getFogView(revealed, "playerB").revealed.length, 0);
  const hidden = hideFogAreaForUser(revealed, "playerA", 150, 150, 80);
  assert.equal(getFogView(hidden, "playerA").revealed.length, 0);
  assert.equal(resetFogForUser(revealed, "playerA").revealedByUser.playerA, undefined);
});

test("individual visibility keeps player exploration separate", async () => {
  const { setFogVisibilityMode, setFogCellForUser, getFogView } = await import("../src/virtual-table/fog-of-war.js");
  const base = setFogVisibilityMode(createFogState({ width: 200, height: 100, cellSize: 50 }), "individual");
  const alice = setFogCellForUser(base, "player_alice", 0, 0, true);
  const bob = setFogCellForUser(alice, "player_bob", 3, 1, true);
  assert.equal(isFogRevealed(getFogView(bob, "player_alice"), 0, 0), true);
  assert.equal(isFogRevealed(getFogView(bob, "player_alice"), 3, 1), false);
  assert.equal(isFogRevealed(getFogView(bob, "player_bob"), 3, 1), true);
  assert.equal(isFogRevealed(getFogView(bob, "player_bob"), 0, 0), false);
});

test("GM roles always receive a fully revealed fog view", async () => {
  const { setFogVisibilityMode, setFogCellForUser, getFogView } = await import("../src/virtual-table/fog-of-war.js");
  const base = setFogVisibilityMode(createFogState({ width: 200, height: 100, cellSize: 50 }), "individual");
  const partial = setFogCellForUser(base, "player_a", 0, 0, true);
  const gmView = getFogView(partial, "gm_user", "gm");
  assert.equal(getFogStats(gmView).percentage, 100);
  assert.equal(gmView.revealed.length, 8);
});

test("individual fog import sanitizes user IDs and cell coordinates", () => {
  const fog = createFogState({
    width: 100, height: 100, cellSize: 50, visibilityMode: "individual",
    revealedByUser: { playerA: ["0:0", "9:9", "bad"], "__proto__": ["0:0"], "invalid id": ["0:0"] }
  });
  assert.deepEqual(fog.revealedByUser.playerA, ["0:0"]);
  assert.equal(Object.hasOwn(fog.revealedByUser, "invalid id"), false);
});

test("personal fog operations reject malformed user identifiers", async () => {
  const { setFogCellForUser } = await import("../src/virtual-table/fog-of-war.js");
  const fog = createFogState({ width: 100, height: 100, cellSize: 50 });
  assert.throws(() => setFogCellForUser(fog, "bad user id", 0, 0), /Identificador de jogador inválido/);
});

test("resetting fog clears shared and per-player exploration", async () => {
  const { setFogVisibilityMode, setFogCellForUser } = await import("../src/virtual-table/fog-of-war.js");
  const base = setFogVisibilityMode(createFogState({ width: 100, height: 100, cellSize: 50 }), "individual");
  const partial = setFogCellForUser(base, "playerA", 0, 0, true);
  assert.equal(resetFog(partial).revealedByUser.playerA, undefined);
});


test("reveal all and reset all affect only the selected player's exploration", () => {
  const base = setFogVisibilityMode(
    createFogState({ width: 200, height: 100, cellSize: 50 }),
    "individual"
  );
  const alice = setFogCellForUser(base, "player_alice", 0, 0, true);
  const bob = revealAllFogForUser(alice, "player_bob");

  assert.equal(getFogStats(getFogView(bob, "player_bob")).percentage, 100);
  assert.equal(getFogView(bob, "player_alice").revealed.length, 1);

  const cleared = resetFogForUser(bob, "player_bob");
  assert.equal(getFogView(cleared, "player_bob").revealed.length, 0);
  assert.equal(getFogView(cleared, "player_alice").revealed.length, 1);
});
