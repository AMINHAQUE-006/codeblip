import { spawn, execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { HttpError } from "./http.js";

// Executed by Node inside the container. Only the filtered project travels on stdin.
const bootstrap = `const fs=require('node:fs'),path=require('node:path');
const files=JSON.parse(fs.readFileSync(0,'utf8'));
for(const [name,content] of Object.entries(files)){
 const target=path.resolve('/project',name);
 if(!target.startsWith('/project/'))process.exit(2);
 fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,content);
}
const entry=JSON.parse(files['package.json']||'{}').main||'index.js';
const target=path.resolve('/project',entry);
if(!target.startsWith('/project/'))process.exit(2);
const result=require('node:child_process').spawnSync(process.execPath,[target],{stdio:'inherit'});
process.exit(result.status??1);`;
let active = 0;
export function runNode(files: Record<string,string>) {
  if (process.env.NODE_RUNNER !== "docker") throw new HttpError(503, "Node.js execution is unavailable. Configure the isolated Docker runner.");
  if (active >= 3) throw new HttpError(429, "The Node.js runner is busy. Try again shortly.");
  active++;
  const name = "codeblip-" + randomUUID();
  return new Promise<{output:string; exitCode:number}>((resolve,reject) => {
    const child = spawn("docker", ["run","--rm","--name",name,"--pull=never","--network=none","--read-only",
      "--cap-drop=ALL","--security-opt=no-new-privileges","--user=65534:65534","--pids-limit=32",
      "--memory=128m","--memory-swap=128m","--cpus=0.5","--ulimit","nofile=128:128",
      "--tmpfs","/project:rw,noexec,nosuid,nodev,size=8m,mode=1777","--workdir","/project","-i",
      "node:22-alpine","timeout","-s","KILL","8","node","-e",bootstrap], { windowsHide:true, stdio:"pipe" });
    let output = "", size = 0, reason = "";
    function stop(message:string) {
      if (reason) return;
      reason = message;
      execFile("docker", ["rm","-f",name], {timeout:5000,windowsHide:true}, () => {});
      child.kill();
    }
    const timer = setTimeout(() => stop("Execution timed out."), 10000);
    function collect(chunk:Buffer) {
      size += chunk.length;
      if (size > 65536) stop("Output limit reached.");
      else output += chunk.toString();
    }
    child.stdout.on("data",collect);
    child.stderr.on("data",collect);
    child.stdin.on("error",() => {});
    child.stdin.end(JSON.stringify(files));
    child.once("error",() => reject(new HttpError(503,"The isolated Docker runner is unavailable.")));
    child.once("close",code => {
      clearTimeout(timer);
      if (code === 125 || code === 127) reject(new HttpError(503,"Docker runner unavailable. Check the daemon and node:22-alpine image."));
      else resolve({output:output + (reason ? "\n" + reason : ""),exitCode:reason ? 1 : code ?? 1});
    });
  }).finally(() => { active--; });
}
