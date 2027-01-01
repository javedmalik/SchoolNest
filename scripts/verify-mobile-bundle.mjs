import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {bundleProblem} from "./verify-web-bundle.mjs";
const dir=fileURLToPath(new URL("../apps/mobile/dist/",import.meta.url));
let count=0;const problems=[];
function walk(folder) {
  for(const e of fs.readdirSync(folder,{withFileTypes:true})){
    const f=path.join(folder,e.name);
    if(e.isSymbolicLink()) problems.push("Unexpected symlink in native export.");
    else if(e.isDirectory())walk(f);
    else if(/\.js$/i.test(e.name)){count++;const p=bundleProblem(fs.readFileSync(f,"utf8"));if(p)problems.push(p);}
  }
}
if(fs.existsSync(dir))walk(dir);
if(!count)problems.push("Fresh JavaScript Android export required.");
if(problems.length){console.error(problems.join("\n"));process.exitCode=1;}
else console.log("PASS: "+count+" Android JS export artifacts scanned for backend markers and credential patterns");
