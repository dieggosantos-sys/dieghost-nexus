export const AMBIENCE_PRESETS = Object.freeze({
  rain: { label: "Chuva", layers: ["noise", "drips"], filter: 1800, resonance: 0.7, volume: 0.22 },
  forest: { label: "Floresta", layers: ["wind", "birds"], filter: 1200, resonance: 0.35, volume: 0.2 },
  wind: { label: "Vento", layers: ["noise", "drone"], filter: 700, resonance: 0.5, volume: 0.18 },
  fire: { label: "Fogueira", layers: ["noise", "crackle"], filter: 3200, resonance: 0.8, volume: 0.2 },
  ocean: { label: "Oceano", layers: ["noise", "swell"], filter: 900, resonance: 0.4, volume: 0.24 },
  space: { label: "Espaço", layers: ["drone", "pulse"], filter: 500, resonance: 0.25, volume: 0.14 },
  dungeon: { label: "Masmorra", layers: ["wind", "drone", "drips"], filter: 1000, resonance: 0.6, volume: 0.18 },
  tavern: { label: "Taverna", layers: ["noise", "wood"], filter: 2400, resonance: 0.45, volume: 0.16 }
});

export function normalizeAmbienceSettings(input = {}) {
  const preset = Object.hasOwn(AMBIENCE_PRESETS, input.preset) ? input.preset : "rain";
  const volume = Number(input.volume);
  const rate = Number(input.rate);
  return {
    preset,
    volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : AMBIENCE_PRESETS[preset].volume,
    rate: Number.isFinite(rate) ? Math.max(0.5, Math.min(1.5, rate)) : 1,
    muted: input.muted === true
  };
}

export function getAmbiencePreset(preset) {
  return AMBIENCE_PRESETS[preset] || AMBIENCE_PRESETS.rain;
}

export function getAmbienceDisplayName(preset) {
  return getAmbiencePreset(preset).label;
}
