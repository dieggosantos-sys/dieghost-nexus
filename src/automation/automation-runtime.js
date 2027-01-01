import { db, firebaseConfigReady } from "../firebase/config.js";
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  AUTOMATION_EVENT,
  runAutomation
} from "./automation.js";

const COLLECTION = "automations";
const MAX_PENDING_EVENTS = 50;

function normalizeRecord(snapshot) {
  const data = snapshot.data() || {};
  return {
    ...data,
    id: snapshot.id,
    ownerId: data.ownerId,
    enabled: data.enabled === true,
    conditions: Array.isArray(data.conditions) ? data.conditions : [],
    actions: Array.isArray(data.actions) ? data.actions : [],
    executionCount: Math.max(0, Number(data.executionCount) || 0),
    lastExecutedAt: Math.max(0, Number(data.lastExecutedAt) || 0)
  };
}

/**
 * Keeps the authenticated user's automation rules in memory and executes them
 * synchronously when gameplay modules emit an event. The shared context object
 * is mutated before the originating game module persists its state.
 */
export function mountAutomationRuntime({ user, onResults, onError } = {}) {
  if (!user?.uid) {
    throw new Error("Automation runtime: usuário não autenticado.");
  }

  let active = true;
  let ready = false;
  let rules = [];
  const pending = [];
  let unsubscribe = null;

  function reportError(error, details = {}) {
    if (!active) return;
    try {
      if (typeof onError === "function") onError(error, details);
      else console.error("DieGhost Nexus automation runtime:", error, details);
    } catch (callbackError) {
      console.error("Automation runtime error callback failed:", callbackError);
    }
  }

  function persistExecution(rule, result) {
    const updatedRule = result.automation;
    if (!updatedRule?.id) return;

    rules = rules.map(item => item.id === updatedRule.id
      ? { ...item, executionCount: updatedRule.executionCount, lastExecutedAt: updatedRule.lastExecutedAt }
      : item
    );

    void updateDoc(doc(db, COLLECTION, updatedRule.id), {
      executionCount: updatedRule.executionCount,
      lastExecutedAt: updatedRule.lastExecutedAt,
      updatedAt: serverTimestamp()
    }).catch(error => reportError(error, {
      automationId: updatedRule.id,
      operation: "persist-execution"
    }));
  }

  function execute(detail) {
    if (!active || !detail || typeof detail !== "object") return [];
    const trigger = String(detail.trigger || "");
    const context = detail.context;

    if (!context || typeof context !== "object" || Array.isArray(context)) {
      reportError(new TypeError("Contexto de automação inválido."), { trigger });
      return [];
    }

    context.trigger = trigger;
    context.occurredAt = detail.occurredAt || Date.now();

    const ordered = rules
      .filter(rule => rule.enabled && rule.trigger === trigger)
      .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));

    const results = [];
    for (const rule of ordered) {
      try {
        const result = runAutomation(rule, context);
        results.push({ ...result, ruleId: rule.id, ruleName: rule.name });
        if (result.executed) persistExecution(rule, result);
      } catch (error) {
        reportError(error, { trigger, automationId: rule.id });
        results.push({
          executed: false,
          reason: error.message || "Falha ao executar automação.",
          ruleId: rule.id,
          ruleName: rule.name
        });
      }
    }

    if (results.length && typeof onResults === "function") {
      try {
        onResults(results, detail);
      } catch (error) {
        reportError(error, { trigger, operation: "results-callback" });
      }
    }

    return results;
  }

  function handleEvent(event) {
    if (!active) return;
    const detail = event?.detail;
    if (!ready) {
      if (pending.length >= MAX_PENDING_EVENTS) pending.shift();
      pending.push(detail);
      return;
    }
    execute(detail);
  }

  if (typeof window !== "undefined") {
    window.addEventListener(AUTOMATION_EVENT, handleEvent);
  }

  if (firebaseConfigReady) {
    try {
      const userQuery = query(
        collection(db, COLLECTION),
        where("ownerId", "==", user.uid)
      );
      unsubscribe = onSnapshot(userQuery, snapshot => {
        if (!active) return;
        rules = snapshot.docs.map(normalizeRecord);
        ready = true;
        const queued = pending.splice(0, pending.length);
        queued.forEach(execute);
      }, error => {
        ready = true;
        pending.length = 0;
        reportError(error, { operation: "subscribe" });
      });
    } catch (error) {
      ready = true;
      reportError(error, { operation: "initialize" });
    }
  } else {
    ready = true;
  }

  return {
    getReady: () => ready,
    getRules: () => rules.map(rule => ({ ...rule })),
    dispatch: execute,
    destroy() {
      if (!active) return;
      active = false;
      unsubscribe?.();
      unsubscribe = null;
      rules = [];
      pending.length = 0;
      if (typeof window !== "undefined") {
        window.removeEventListener(AUTOMATION_EVENT, handleEvent);
      }
    }
  };
}
