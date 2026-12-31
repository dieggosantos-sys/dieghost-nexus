import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const dashboard = readFileSync(new URL("../src/dashboard/dashboard.js", import.meta.url), "utf8");
const modules = readFileSync(new URL("../src/modules/modules.js", import.meta.url), "utf8");

function section(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(from, -1, `Section not found: ${start}`);
  assert.notEqual(to, -1, `Section end not found: ${end}`);
  return source.slice(from, to);
}

test("dashboard navigation contains unique module identifiers", () => {
  const nav = section(dashboard, "const NAVIGATION = [", "const MODULES = {");
  const ids = [...nav.matchAll(/id:"([^"]+)"/g)].map(match => match[1]);
  assert.ok(ids.length >= 50, "Expected the full tool navigation");
  assert.equal(new Set(ids).size, ids.length, "Navigation IDs must be unique");
});

test("every dashboard navigation item has a module route", () => {
  const nav = section(dashboard, "const NAVIGATION = [", "const MODULES = {");
  const routes = section(dashboard, "const MODULES = {", "const FEATURES = [");
  const ids = [...nav.matchAll(/id:"([^"]+)"/g)].map(match => match[1]);
  const mapped = new Set([
    ...[...routes.matchAll(/^\s{2}([A-Za-z][\w]*):\{/gm)].map(match => match[1]),
    "overview", "campaigns", "characters"
  ]);
  const missing = ids.filter(id => !mapped.has(id));
  assert.deepEqual(missing, []);
});

test("module workspace exports referenced by the dashboard exist", () => {
  const routes = section(dashboard, "const MODULES = {", "const FEATURES = [");
  const references = [...routes.matchAll(/path:"([^"]+)",exportName:"([^"]+)"/g)];
  for (const [, path, exportName] of references) {
    const target = readFileSync(new URL(path, new URL("../src/dashboard/dashboard.js", import.meta.url)), "utf8");
    const escaped = exportName.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&");
    const declaration = new RegExp(`export\\s+(?:async\\s+)?(?:function|const)\\s+${escaped}\\b`);
    assert.match(target, declaration, `Missing export ${exportName} in ${path}`);
  }
  assert.ok(references.length >= 45);
});

test("dashboard keeps user-specific favorites and recents separate", () => {
  assert.match(dashboard, /storageKey\(user\.uid,"favorites"\)/);
  assert.match(dashboard, /storageKey\(user\.uid,"recent"\)/);
  assert.match(dashboard, /RECENTS_LIMIT/);
});

test("dashboard supports search and mobile navigation controls", () => {
  assert.match(dashboard, /id="dnNavSearch"/);
  assert.match(dashboard, /data-action="menu"/);
  assert.match(dashboard, /dnMobileOverlay/);
  assert.match(dashboard, /aria-label="Buscar ferramenta"/);
});
