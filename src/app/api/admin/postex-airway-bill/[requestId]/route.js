import 'server-only';
import {createClient} from '@/lib/supabase/server';
import {readPostexShipment} from '@/lib/postex-shipment-read.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",'Referrer-Policy':'no-referrer'};
export async function GET(_request,{params}){
 try{
  const outcome=await readPostexShipment((await createClient()),(await params)?.requestId,'label',{enabled:process.env.POSTEX_SHIPMENT_READ_ENABLED==='true',token:process.env.POSTEX_API_TOKEN,fetchImpl:fetch});
  if(outcome.state==='ok')return new Response(outcome.result.bytes,{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="postex-airway-bill.pdf"'}});
 }catch{/* no carrier or database details in response */}
 return new Response('Airway bill unavailable.',{status:404,headers});
}
