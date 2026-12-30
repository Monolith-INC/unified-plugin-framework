import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fail, object, parseJson, text, trackerRecovery, type Result } from "@agent-plugins/project";
import { nativeCodexInvocation } from "./tooling-native-codex.js";

const unavailable = ():Result<never> => fail("workflow-unavailable","The configured workflow gateway could not confirm the operation.","Preserve the selected ticket and retry after checking the installed workflow runtime.");
const failure = (value:unknown):Result<never> => object(value) && text(value.code)
  ? fail(value.code,text(value.message)?value.message:"The workflow rejected the operation.",trackerRecovery(value.code)??"Reconcile the same ticket and its evidence before retrying.")
  : unavailable();

/** Native gateway I/O boundary; workflow decisions remain in the installed plugin. */
export const callNativeWorkflow = async(project:string,name:string,args:Readonly<Record<string,unknown>>,service:"workflow-integrations"|"agentic-orchestrator"="workflow-integrations"):Promise<Result<unknown>>=>{
  const invocation=await nativeCodexInvocation(project,service);
  if (!invocation.ok) return invocation;
  const client=new Client({name:"upf-workflow-gateway",version:"1"});
  const transport=new StdioClientTransport({command:invocation.value.command,args:[...invocation.value.gateway],cwd:project,env:invocation.value.env,stderr:"pipe"});
  try {
    await client.connect(transport);
    const response=await client.callTool({name,arguments:args},undefined,{timeout:90_000});
    const entry=Array.isArray(response.content)?response.content.find((item)=>object(item)&&item.type==="text"):undefined;
    const decoded=object(entry)&&text(entry.text)?parseJson(entry.text):unavailable();
    return response.isError===true
      ? service==="agentic-orchestrator" && decoded.ok && object(decoded.value) && decoded.value.status==="failed" && text(decoded.value.error)
        ? fail("native-review-rejected",decoded.value.error,"Revise the candidate using the native critique; do not publish it.")
        : failure(decoded.ok?decoded.value:undefined)
      : decoded;
  } catch { return unavailable(); }
  finally { await client.close().catch(()=>undefined); }
};
