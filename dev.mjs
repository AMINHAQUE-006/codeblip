import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const base = new URL("./", import.meta.url);
const productionBuild = process.argv.includes("--built");
const children = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}

function launch(folder, args) {
  const cwd = fileURLToPath(new URL(folder + "/", base));
  const child = spawn(process.execPath, args, { cwd, stdio: "inherit" });
  children.push(child);
  child.once("exit", (code) => stop(code ?? 0));
  child.once("error", (error) => { console.error(error.message); stop(1); });
}

const web = createRequire(new URL("frontend/package.json", base));
launch("backend", productionBuild ? ["dist/index.js"] : ["--watch", "--import", "tsx", "src/index.ts"]);
launch("frontend", [web.resolve("next/dist/bin/next"), productionBuild ? "start" : "dev",
  "--hostname", "127.0.0.1", "--port", "3000"]);
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
