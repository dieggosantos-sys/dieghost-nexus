import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_DIRS = ["src", "functions/src", "tests"];
const EXTENSIONS = [".js", ".mjs", ".cjs", ".json"];

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".git", "dist", "coverage"].includes(entry.name)) return [];
      return walk(absolute);
    }
    return entry.isFile() && /\.(?:js|mjs|cjs)$/.test(entry.name) ? [absolute] : [];
  });
}

function resolveLocalImport(importer, specifier) {
  const clean = specifier.split(/[?#]/, 1)[0];
  const target = path.resolve(path.dirname(importer), clean);
  const candidates = path.extname(target)
    ? [target]
    : [target, ...EXTENSIONS.map(extension => target + extension),
      ...EXTENSIONS.map(extension => path.join(target, "index" + extension))];
  return candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
}

test("every relative JavaScript import resolves to an existing project file", () => {
  const files = SOURCE_DIRS.flatMap(directory => walk(path.join(root, directory)));
  const failures = [];

  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const expression = /\b(?:from\s*|import\s*(?:\(\s*)?)["'](\.{1,2}\/[^"']+)["']/g;
    for (const match of source.matchAll(expression)) {
      const specifier = match[1];
      if (!resolveLocalImport(file, specifier)) {
        failures.push({
          file: path.relative(root, file).replaceAll("\\", "/"),
          import: specifier
        });
      }
    }
  }

  assert.deepEqual(
    failures,
    [],
    failures.map(item => `${item.file} -> ${item.import}`).join("\n")
  );
});
