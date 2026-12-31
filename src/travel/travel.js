/**
 * DieGhost Nexus
 * Exploration & Journey Engine
 * Version: 1.0.0
 *
 * Viagens, distância, velocidade, suprimentos e acontecimentos.
 */

const clean = (value, max = 180) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export function createJourney(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("journey"),
    campaignId: clean(data.campaignId, 160),
    name: clean(data.name, 160) || "Nova viagem",
    origin: clean(data.origin, 160),
    destination: clean(data.destination, 160),
    status: ["planned", "traveling", "paused", "arrived", "failed"].includes(data.status)
      ? data.status : "planned",
    distance: Math.max(0, finite(data.distance, 0)),
    traveled: clamp(finite(data.traveled, 0), 0, Math.max(0, finite(data.distance, 0))),
    speedPerHour: Math.max(0.01, finite(data.speedPerHour, 5)),
    supplies: data.supplies && typeof data.supplies === "object" &&
      !Array.isArray(data.supplies)
      ? Object.fromEntries(Object.entries(data.supplies).map(([key, value]) => [
          clean(key, 80), Math.max(0, finite(value, 0))
        ])) : {},
    consumptionPerHour: data.consumptionPerHour && typeof data.consumptionPerHour === "object" &&
      !Array.isArray(data.consumptionPerHour)
      ? Object.fromEntries(Object.entries(data.consumptionPerHour).map(([key, value]) => [
          clean(key, 80), Math.max(0, finite(value, 0))
        ])) : {},
    participants: Array.isArray(data.participants)
      ? [...new Set(data.participants.map(value => clean(value, 160)).filter(Boolean))] : [],
    events: Array.isArray(data.events) ? data.events.slice(-200).map(event => ({
      id: clean(event?.id, 160) || makeId("travel-event"),
      type: clean(event?.type, 60) || "note",
      description: clean(event?.description, 2000),
      distance: Math.max(0, finite(event?.distance, 0)),
      createdAt: finite(event?.createdAt, Date.now())
    })) : [],
    startedAt: data.startedAt ?? null,
    arrivedAt: data.arrivedAt ?? null,
    createdAt: finite(data.createdAt, Date.now()),
    updatedAt: Date.now()
  };
}

export function estimateTravelHours(distance, speedPerHour) {
  const distanceValue = Math.max(0, finite(distance, 0));
  const speed = finite(speedPerHour, 0);
  if (speed <= 0) throw new RangeError("A velocidade precisa ser maior que zero.");
  return distanceValue / speed;
}

export function startJourney(journey, now = Date.now()) {
  if (!journey || journey.status !== "planned") throw new Error("Viagem não pode ser iniciada.");
  if (journey.distance <= 0) throw new Error("Defina uma distância maior que zero.");
  return {
    ...clone(journey),
    status: "traveling",
    startedAt: finite(now, Date.now()),
    updatedAt: finite(now, Date.now())
  };
}

export function pauseJourney(journey) {
  if (!journey || journey.status !== "traveling") throw new Error("A viagem não está em andamento.");
  return { ...clone(journey), status: "paused", updatedAt: Date.now() };
}

export function resumeJourney(journey) {
  if (!journey || journey.status !== "paused") throw new Error("A viagem não está pausada.");
  return { ...clone(journey), status: "traveling", updatedAt: Date.now() };
}

export function advanceJourney(journey, distance, hours = null) {
  if (!journey || journey.status !== "traveling") throw new Error("A viagem não está em andamento.");
  const result = clone(journey);
  const traveled = Math.max(0, finite(distance, 0));
  if (traveled <= 0) throw new RangeError("A distância percorrida precisa ser positiva.");

  const remainingDistance = Math.max(0, result.distance - result.traveled);
  const actualDistance = Math.min(traveled, remainingDistance);
  if (actualDistance <= 0) throw new Error("A viagem já chegou ao destino.");

  const actualHours = hours == null
    ? estimateTravelHours(actualDistance, result.speedPerHour)
    : Math.max(0, finite(hours, 0));

  const required = Object.fromEntries(Object.entries(result.consumptionPerHour)
    .map(([resource, rate]) => [resource, rate * actualHours]));
  const missing = Object.entries(required)
    .filter(([resource, amount]) => (result.supplies[resource] || 0) < amount)
    .map(([resource, amount]) => ({
      resource, required: amount, available: result.supplies[resource] || 0
    }));

  if (missing.length) {
    return { success: false, reason: "insufficient_supplies", missing, journey: result };
  }

  for (const [resource, amount] of Object.entries(required)) {
    result.supplies[resource] = Math.max(0, result.supplies[resource] - amount);
  }
  result.traveled = Math.min(result.distance, result.traveled + actualDistance);
  result.events.push({
    id: makeId("travel-event"),
    type: "progress",
    description: `O grupo percorreu ${actualDistance} unidades de distância.`,
    distance: result.traveled,
    createdAt: Date.now()
  });
  if (result.traveled >= result.distance) {
    result.status = "arrived";
    result.arrivedAt = Date.now();
  }
  result.updatedAt = Date.now();
  return { success: true, journey: result, hours: actualHours, consumed: required };
}

export function addJourneyEvent(journey, eventData = {}) {
  if (!journey || !Array.isArray(journey.events)) throw new TypeError("Viagem inválida.");
  const result = clone(journey);
  result.events.push({
    id: clean(eventData.id, 160) || makeId("travel-event"),
    type: clean(eventData.type, 60) || "note",
    description: clean(eventData.description, 2000),
    distance: result.traveled,
    createdAt: Date.now()
  });
  result.events = result.events.slice(-200);
  result.updatedAt = Date.now();
  return result;
}

export function getJourneyProgress(journey) {
  const distance = Math.max(0, finite(journey?.distance, 0));
  const traveled = clamp(finite(journey?.traveled, 0), 0, distance);
  return {
    distance,
    traveled,
    remaining: Math.max(0, distance - traveled),
    percentage: distance ? Math.round(traveled / distance * 100) : 0,
    estimatedHoursRemaining: journey?.speedPerHour > 0
      ? Math.max(0, distance - traveled) / journey.speedPerHour : null
  };
}

export function validateJourney(journey) {
  const errors = [];
  if (!journey || typeof journey !== "object") {
    return { valid: false, errors: ["Viagem inválida."] };
  }
  if (!clean(journey.name, 160)) errors.push("Nome obrigatório.");
  if (!["planned", "traveling", "paused", "arrived", "failed"].includes(journey.status)) {
    errors.push("Estado inválido.");
  }
  if (journey.distance < 0 || journey.traveled < 0 || journey.traveled > journey.distance) {
    errors.push("Distância percorrida inválida.");
  }
  if (journey.speedPerHour <= 0) errors.push("Velocidade precisa ser positiva.");
  return { valid: errors.length === 0, errors };
}
