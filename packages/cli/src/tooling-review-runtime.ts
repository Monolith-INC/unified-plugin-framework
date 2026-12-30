import { lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sha256 } from "@agent-plugins/compiler";
import { fail, ok, type Result } from "@agent-plugins/project";
import { distributionFiles } from "./distribution.js";
import { safePath, directory, withSetupStage } from "./tooling-files.js";
import { PRIOR_REVIEW_RUNTIME_FILES, PREVIOUS_REVIEW_RUNTIME_FILES, DEV3_CODEX_REVIEW_RUNTIME_FILES, REVIEW_RUNTIME_FILES, REVIEW_VERSION } from "./tooling-review-runtime-pin.js";

export const reviewRuntime = (project:string) => join(project,".upf-tools/native-review-toolkit",REVIEW_VERSION);
const expected = Object.entries(REVIEW_RUNTIME_FILES).map(([path,sha256])=>({path,sha256}));
const generatedCache=(files:Readonly<Record<string,string>>,path:string):boolean=>{
  const match=/^(.*\/)__pycache__\/([^/]+)\.cpython-[0-9]+(?:\.opt-[12])?\.pyc$/u.exec(path);
  return match!==null&&Object.hasOwn(files,(match[1]??"")+(match[2]??"")+".py");
};
const blocked = () => fail("review-owner-source","Review Toolkit owner runtime is missing or differs from the verified release.","Restore the pinned Review Toolkit source; preserve an existing conflicting runtime.");
const verifiedRuntime = async(project:string,root:string,files:Readonly<Record<string,string>>):Promise<boolean> => {
  if(!await safePath(project,root))return false;
  try {
    const actual=distributionFiles(root);
    const cache=actual.filter(item=>generatedCache(files,item.path));
    const safe=await Promise.all(cache.map(item=>safePath(root,join(root,item.path))));
    return safe.every(Boolean)&&isDeepStrictEqual(actual.filter(item=>!generatedCache(files,item.path)),Object.entries(files).map(([path,sha256])=>({path,sha256})));
  } catch {return false;}
};

export const reviewRuntimeVerified=(project:string)=>verifiedRuntime(project,reviewRuntime(project),REVIEW_RUNTIME_FILES);
export const priorReviewRuntime=(project:string)=>join(project,".upf-tools/native-review-toolkit","0.6.1");
export const priorReviewRuntimeVerified=(project:string)=>verifiedRuntime(project,priorReviewRuntime(project),PRIOR_REVIEW_RUNTIME_FILES);
export const previousReviewRuntime=(project:string)=>join(project,".upf-tools/native-review-toolkit","0.6.2");
export const previousReviewRuntimeVerified=(project:string)=>verifiedRuntime(project,previousReviewRuntime(project),PREVIOUS_REVIEW_RUNTIME_FILES);
export const dev3ReviewRuntime=(project:string)=>join(project,".upf-tools/native-review-toolkit","0.6.3-dev.3");
export const dev3ReviewRuntimeVerified=(project:string)=>verifiedRuntime(project,dev3ReviewRuntime(project),DEV3_CODEX_REVIEW_RUNTIME_FILES);

/** Stage only the actual released owner runtime, never rewrite owner code. */
export const stageReviewRuntime = async(project:string,python:string,source:string):Promise<Result<string>>=>{
  const root=reviewRuntime(project);
  if(await reviewRuntimeVerified(project))return ok(root);
  if(!await safePath(project,root)||await lstat(root).then(()=>true).catch((error:unknown)=>!(error instanceof Error)||!("code" in error)||error.code!=="ENOENT"))return blocked();
  const parent=await directory(project,dirname(root));
  if(!parent.ok)return parent;
  return withSetupStage(project,python,async stage=>{
    try {
      const payload=await Promise.all(expected.map(async ({path,sha256:digest})=>{
        const file=join(source,path);
        if(!await safePath(source,file))throw new Error("unsafe owner source");
        const bytes=await readFile(file);
        if(sha256(bytes)!==digest)throw new Error("modified owner source");
        return {path,bytes};
      }));
      await Promise.all(payload.map(async ({path,bytes})=>{
        const file=join(stage,path);
        await mkdir(dirname(file),{recursive:true});
        await writeFile(file,bytes,{flag:"wx"});
      }));
      if(!isDeepStrictEqual(distributionFiles(stage),expected))return blocked();
      await rename(stage,root);
      return ok(root);
    } catch {return blocked();}
  });
};
