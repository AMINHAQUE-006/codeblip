import {spawn} from "node:child_process";
import {mkdtemp,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {once} from "node:events";
import {createServer} from "node:net";

const root=fileURLToPath(new URL("../../",import.meta.url));
const apiPort=5000, webPort=Number(process.env.TEST_WEB_PORT||3107);
const origin="http://localhost:"+webPort;
const database="mongodb://127.0.0.1:27017/codeblip_native_test";
const storage=await mkdtemp(path.join(os.tmpdir(),"codeblip-tests-"));
const env={...process.env,NODE_ENV:"development",MONGODB_URI:database,WORKSPACE_ROOT:storage,APP_ORIGIN:origin,API_URL:"http://127.0.0.1:"+apiPort,PORT:String(apiPort),IDE_BIND_ADDRESS:"",NODE_RUNNER:process.env.TEST_NODE_RUNNER||""};
const children=[];
function start(dir,args,extra={}){
  const child=spawn(process.execPath,args,{cwd:path.join(root,dir),env:{...env,...extra},stdio:"inherit",windowsHide:true});
  children.push(child);return child;
}
async function run(args){const [code]=await once(start("backend",args),"exit");if(code!==0)throw new Error("Failed: "+args.join(" "));}
async function free(port){const probe=createServer();probe.listen(port,"127.0.0.1");await once(probe,"listening");await new Promise(done=>probe.close(done));}
async function ready(child,url){
  for(let i=0;i<100;i++){
    if(child.exitCode!==null)throw new Error("Server exited before becoming ready.");
    try{const response=await fetch(url,{signal:AbortSignal.timeout(1500)});if(response.status<500)return;}catch{}
    await new Promise(done=>setTimeout(done,300));
  }
  throw new Error("Server failed to start at "+url);
}
try{
  await free(apiPort);await free(webPort);
  await run(["--import","tsx","src/seed.ts"]);
  const api=start("backend",["--import","tsx","src/index.ts"]);
  await ready(api,env.API_URL+"/api/auth/me");
  await run(["--import","tsx","test/ide.ts"]);
  const web=start("frontend",["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port",String(webPort)],{NODE_ENV:"production"});
  await ready(web,origin+"/login");
  await run(["--import","tsx","test/flow.ts"]);
}finally{
  await Promise.all(children.filter(c=>c.exitCode===null&&c.signalCode===null).map(async c=>{const done=once(c,"exit");c.kill();await done;}));
  await rm(storage,{force:true,recursive:true});
}
