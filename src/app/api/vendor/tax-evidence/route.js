import {createHash} from 'node:crypto';
import {getTaxWriter} from '@/lib/tax-evidence-writer.mjs';
import {createClient} from '@/lib/supabase/server';
import {getAccount,getVendorStatus} from '@/lib/permissions';
import {readImageBody} from '@/lib/product-image-processing';
import {publicId} from '@/lib/regional-catalogue.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(status,error)=>reply(status,{error});
const signatures={'application/pdf':'255044462d','image/png':'89504e470d0a1a0a','image/jpeg':'ffd8ff'};
let scans=0;
export async function POST(request){
 try{
  if(request.headers.get('origin')!==new URL(request.url).origin)return fail(403,'Invalid origin.');
  const db=await createClient(),account=await getAccount(db);
  if(!account||await getVendorStatus(db,account)!=='active')return fail(403,'Approved vendor required.');
  const mime=request.headers.get('content-type'),url=new URL(request.url),country=url.searchParams.get('country'),revision=Number(url.searchParams.get('revision'));
  if(!Object.hasOwn(signatures,mime)||!Number.isSafeInteger(revision)||revision<1||!country||!/^[A-Z]{2}$/.test(country))return fail(400,'Invalid registration or document type.');
  const remote=process.env.TAX_SCAN_URL;
  const scannerToken=process.env.TAX_SCAN_TOKEN;

  if(!remote || !scannerToken || new URL(remote).protocol!=='https:')
   return fail(503,'Document scanner unavailable.');
  if(scans>=2)return fail(429,'Document scanner busy. Retry shortly.');
  let bytes;
  try{bytes=await readImageBody(request);}catch{return fail(400,'Choose a nonempty file of at most 3 MiB.');}
  if(!bytes.subarray(0,8).toString('hex').startsWith(signatures[mime]))return fail(415,'File content does not match its type.');
  const sha=createHash('sha256').update(bytes).digest('hex');
  if(scans>=2)return fail(429,'Document scanner busy. Retry shortly.');
  scans++;
  try{
   const {data:r,error}=await db.rpc('cp_tax_reserve_v1',{p_country:country,p_revision:revision,p_sha:sha,p_mime:mime,p_bytes:bytes.length});
   if(error||!publicId(r?.id)||r.vendor_id!==account.id||r.revision!==revision||r.jurisdiction!==country||r.sha256!==sha||
    r.path!==account.id+'/'+r.id+'/'+sha||r.mime!==mime||r.bytes!==bytes.length||!['reserved','submitted'].includes(r.state))return fail(409,'Registration or document changed. Refresh before retrying.');
   if(r.state==='reserved'){
    const response=await fetch(remote,{
     method:'POST',
     redirect:'error',
     cache:'no-store',
     signal:AbortSignal.timeout(20000),
     headers:{
      Authorization:'Bearer '+scannerToken,
      'Content-Type':mime
     },
     body:bytes
    });

    const report=await response.json();

    if(!response.ok || report?.sha256!==sha ||
       report.verdict!=='clean' || report.valid!==true ||
       report.mime!==mime)
     return fail(422,'Document did not pass its security check.');

    const writer=await getTaxWriter();
    const bucket=writer.storage.from('vendor-tax-evidence');

    const upload=await bucket.upload(r.path,bytes,{
     contentType:mime,
     upsert:false
    });

    if(!upload.error && upload.data?.path!==r.path)
     return fail(503,'Upload was not confirmed.');

    const stored=await bucket.download(r.path);

    if(stored.error || !stored.data ||
       stored.data.size!==bytes.length)
     return fail(503,'Stored evidence could not be verified.');

    const storedBytes=Buffer.from(await stored.data.arrayBuffer());
    const storedHash=createHash('sha256').update(storedBytes).digest('hex');

    storedBytes.fill(0);

    if(storedHash!==sha)
     return fail(503,'Stored document integrity check failed.');

    const receipt=await writer.rpc('cp_tax_confirm_scan_v1',{
     p_id:r.id,
     p_sha:sha,
     p_mime:mime,
     p_bytes:bytes.length
    });

    if(receipt.error || receipt.data!==true)
     return fail(503,'Trusted scan confirmation failed.');
   }
   const confirmed=await db.rpc('cp_tax_submit_v1',{p_id:r.id});
   const saved=confirmed.data;
   if(confirmed.error||saved?.id!==r.id||saved.vendor_id!==account.id||saved.state!=='submitted'||saved.sha256!==sha||saved.revision!==revision||saved.jurisdiction!==country)return fail(409,'Submission was not confirmed. Refresh before retrying.');
   return reply(200,{id:r.id,vendor_id:account.id,jurisdiction:country,revision,state:'submitted'});
  }finally{scans--;}
 }catch{return fail(503,'Tax evidence processing could not be confirmed.');}
}
