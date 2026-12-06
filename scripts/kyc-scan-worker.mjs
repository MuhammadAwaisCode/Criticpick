// Explicit one-shot staging worker. Never run in a browser or Vercel function.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const MAX=5*1024*1024;
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const extensions={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};
export function checkConfig(env){
 const project=env.KYC_STAGING_PROJECT_REF;
 if(!/^[a-z0-9]{20}$/.test(project||'')||project==='tyalwttsquvgccpxqkeo')throw new Error('Separate staging project required.');
 const origin=`https://${project}.supabase.co`;
 if(env.KYC_SUPABASE_URL!==origin||!env.KYC_SERVICE_ROLE_KEY||!env.KYC_CLAMSCAN_PATH)throw new Error('Staging URL, service-role key and clamscan executable required.');
 return {origin,key:env.KYC_SERVICE_ROLE_KEY,scanner:env.KYC_CLAMSCAN_PATH};
}
export function validJob(d){return !!d&&new RegExp(`^${UUID}$`).test(d.id)&&Object.hasOwn(extensions,d.mime_type)&&Number.isInteger(d.file_size)&&d.file_size>=1&&d.file_size<=MAX&&/^[a-f0-9]{64}$/.test(d.file_sha256)&&new RegExp(`^${UUID}/${UUID}/${d.id}\\.${extensions[d.mime_type]}$`).test(d.storage_path);}
export function validSignature(bytes,mime){if(mime==='application/pdf')return /^%PDF-[12]\.\d/.test(bytes.subarray(0,8).toString('ascii'));if(mime==='image/jpeg')return bytes.length>4&&bytes.subarray(0,3).equals(Buffer.from([255,216,255]));if(mime==='image/png')return bytes.length>8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));return false;}
export function classifyScan(code,output){if(code===1)return 'infected';if(code===0&&/Scanned files:\s*1\b/.test(output)&&/Infected files:\s*0\b/.test(output)&&!/ERROR|WARNING/i.test(output))return 'clean';return 'error';}
async function scan(scanner,bytes){return new Promise(resolve=>{
 let output='',done=false;const scannerEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','PROGRAMDATA'].includes(k.toUpperCase())));const child=spawn(scanner,['--fail-if-cvd-older-than=2','--alert-exceeds-max=yes','--alert-encrypted=yes','--max-filesize=10M','--max-scansize=50M','--max-scantime=60000','-'],{shell:false,windowsHide:true,env:scannerEnv,stdio:['pipe','pipe','pipe']});
 const finish=result=>{if(!done){done=true;clearTimeout(timer);resolve(result);}};
 const timer=setTimeout(()=>{child.kill();finish('error');},120000);
 for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{output+=chunk.toString();if(output.length>65536){child.kill();finish('error');}});
 child.on('error',()=>finish('error'));child.on('close',code=>finish(classifyScan(code,output)));child.stdin.on('error',()=>{});child.stdin.end(bytes);
 });}
export async function inspect(job,bytes,scanFn,decodeImage){
 const hash=createHash('sha256').update(bytes).digest('hex');
 if(bytes.length!==job.file_size||hash!==job.file_sha256||!validSignature(bytes,job.mime_type))return {status:'error',retryable:false,hash,size:bytes.length};
 // Scan before decoding untrusted image content. PDF header checking is not full PDF sanitization.
 const result=await scanFn(bytes);
 if(result!=='clean')return {status:result==='infected'?'infected':'error',retryable:result!=='infected',hash,size:bytes.length};
 if(job.mime_type!=='application/pdf'){
  try {if(!await decodeImage(bytes,job.mime_type))return {status:'error',hash,size:bytes.length};}catch{return {status:'error',hash,size:bytes.length};}
 }
 return {status:'clean',hash,size:bytes.length};
}
async function boundedBody(response){const reader=response.body?.getReader();if(!reader)throw new Error('Empty response');const chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX)throw new Error('Oversize document');chunks.push(Buffer.from(value));}return Buffer.concat(chunks,size);}finally{await reader.cancel().catch(()=>{});}}
async function main(){
 const config=checkConfig(process.env);const sharp=(await import('sharp')).default;
 const headers={apikey:config.key,Authorization:`Bearer ${config.key}`};
 async function rpc(name,args){const res=await fetch(`${config.origin}/rest/v1/rpc/${name}`,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(20000),redirect:'error'});if(!res.ok)throw new Error(`RPC failed (${res.status})`);return res.json();}
 const jobs=await rpc('cp_kyc_scan_queue',{});if(!Array.isArray(jobs)||jobs.length>5||jobs.some(d=>!validJob(d)))throw new Error('Invalid worker queue response.');
 let processed=0,errors=0;
 for(const job of jobs){
  try{
   const response=await fetch(`${config.origin}/storage/v1/object/authenticated/vendor-docs/${job.storage_path.split('/').map(encodeURIComponent).join('/')}`,{headers,redirect:'error',signal:AbortSignal.timeout(30000)});
   if(!response.ok)throw new Error('Download failed');
   const bytes=await boundedBody(response);
   let result;
   try{result=await inspect(job,bytes,b=>scan(config.scanner,b),async(b,mime)=>{const img=sharp(b,{limitInputPixels:20000000,failOn:'error'});const meta=await img.metadata();if(meta.format!==(mime==='image/jpeg'?'jpeg':'png')||(meta.pages??1)!==1)return false;await img.resize(32,32,{fit:'inside'}).raw().toBuffer();return true;});}finally{bytes.fill(0);}
   // Transient scanner errors remain pending; integrity and format failures are recorded as error.
   if(result.status==='error'&&result.retryable){errors++;continue;}
   const recorded=await rpc('cp_kyc_record_scan',{p_id:job.id,p_status:result.status,p_sha:result.hash,p_size:result.size});if(recorded===true)processed++;else errors++;
  }catch{errors++;}
 }
 console.log(`KYC scan batch: ${processed} recorded, ${errors} unresolved, ${jobs.length} queued. No document contents logged.`);
 if(errors)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('KYC worker stopped; verify staging configuration, credentials and scanner.');process.exitCode=1;});
