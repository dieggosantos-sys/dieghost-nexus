import test from "node:test";
import assert from "node:assert/strict";
import {
  CHAT_LIMITS,
  parseChatDiceNotation,
  rollChatDice
} from "../src/chat/chat-engine.js";

test("chat dice notation accepts basic pools and signed modifiers", () => {
  assert.deepEqual(parseChatDiceNotation("1d20"), {
    count: 1,
    faces: 20,
    modifier: 0,
    notation: "1d20"
  });
  assert.equal(parseChatDiceNotation("2d6+3").notation, "2d6+3");
  assert.equal(parseChatDiceNotation("4d8-2").modifier, -2);
});

test("chat dice rolls validate custom random values and calculate totals", () => {
  const result = rollChatDice("3d6+2", () => 4);
  assert.deepEqual(result.values, [4, 4, 4]);
  assert.equal(result.total, 14);
  assert.equal(result.notation, "3d6+2");
  assert.throws(() => rollChatDice("2d6", () => 7), /inválido/);
});

test("chat dice parser rejects injection and excessive requests", () => {
  for (const value of ["", "d20", "0d20", "21d6", "1d1", "1d1001", "1d20; alert(1)", "2d6+10001"]) {
    assert.throws(() => parseChatDiceNotation(value));
  }
  assert.equal(CHAT_LIMITS.diceCount, 20);
  assert.equal(CHAT_LIMITS.dieFaces, 1000);
});
