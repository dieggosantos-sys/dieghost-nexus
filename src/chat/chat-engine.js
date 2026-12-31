export const CHAT_LIMITS = Object.freeze({
  messageLength: 4000,
  history: 100,
  diceCount: 20,
  dieFaces: 1000,
  modifier: 10000
});

export function parseChatDiceNotation(input) {
  const match = /^\s*(\d{1,2})d(\d{1,4})([+-]\d{1,5})?\s*$/i.exec(String(input ?? ""));
  if (!match) {
    throw new Error("Use o formato /roll 1d20, /roll 2d6+3 ou /roll 4d8-2.");
  }
  const count = Number(match[1]);
  const faces = Number(match[2]);
  const modifier = Number(match[3] || 0);
  if (count < 1 || count > CHAT_LIMITS.diceCount ||
      faces < 2 || faces > CHAT_LIMITS.dieFaces ||
      Math.abs(modifier) > CHAT_LIMITS.modifier) {
    throw new RangeError("A rolagem permite até 20 dados, faces de 2 a 1000 e modificador até 10000.");
  }
  return {
    count,
    faces,
    modifier,
    notation: `${count}d${faces}${modifier ? (modifier > 0 ? "+" : "") + modifier : ""}`
  };
}

function secureInteger(max) {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("O navegador não oferece um gerador seguro para rolagens.");
  }
  const range = 0x100000000;
  const cutoff = Math.floor(range / max) * max;
  const buffer = new Uint32Array(1);
  let value;
  do {
    globalThis.crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= cutoff);
  return (value % max) + 1;
}

export function rollChatDice(notation, randomInteger = secureInteger) {
  const parsed = parseChatDiceNotation(notation);
  if (typeof randomInteger !== "function") {
    throw new TypeError("Gerador de números aleatórios inválido.");
  }
  const values = Array.from(
    { length: parsed.count },
    () => {
      const value = Number(randomInteger(parsed.faces));
      if (!Number.isInteger(value) || value < 1 || value > parsed.faces) {
        throw new RangeError("O gerador retornou um resultado inválido.");
      }
      return value;
    }
  );
  const subtotal = values.reduce((sum, value) => sum + value, 0);
  return {
    notation: parsed.notation,
    values,
    modifier: parsed.modifier,
    total: subtotal + parsed.modifier
  };
}
