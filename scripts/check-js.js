import { readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

const roots = ["src", "tests", "functions/src"];
const files = [];

function collect(directory) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }

  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      collect(fullPath);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      files.push(fullPath);
    }
  }
}

for (const root of roots) collect(resolve(root));

if (!files.length) {
  throw new Error("Nenhum arquivo JavaScript foi encontrado para verificar.");
}

let failed = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], {
    encoding: "utf8",
    stdio: "inherit"
  });

  if (result.error) {
    console.error(`Não foi possível verificar ${file}:`, result.error.message);
    failed++;
  } else if (result.status !== 0) {
    failed++;
  }
}

if (failed) {
  console.error(`Verificação concluída com ${failed} arquivo(s) inválido(s).`);
  process.exitCode = 1;
} else {
  console.log(`Sintaxe válida em ${files.length} arquivos JavaScript.`);
}
