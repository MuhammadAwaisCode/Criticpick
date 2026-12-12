import {getAvatarWriter} from '@/lib/avatar-writer.mjs';
import {createClient} from '@/lib/supabase/server';
import {getAccount,getVendorStatus} from '@/lib/permissions';
import {normalizeProductImage,readImageBody,supportedImageType} from '@/lib/product-image-processing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const bucket = 'vendor-account-avatars';
const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fail = (status,error) => Response.json({error},{status,headers});
async function owner() {
  const db = await createClient();
  const account = await getAccount(db);
  return account && await getVendorStatus(db,account)==='active' ? {db,id:account.id} : null;
}
function owned(path,id) {
  return typeof path==='string' && path.startsWith(id+'/') &&
    /^[a-f0-9-]{36}\/([a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12})\.webp$/.test(path);
}
export async function POST(request) {
  try {
    if (request.headers.get('origin') !== new URL(request.url).origin) return fail(403,'Invalid origin.');
    const session = await owner();
    if (!session) return fail(403,'Approved Vendor required.');
    const type = request.headers.get('content-type');
    if (!supportedImageType(type)) return fail(415,'Use a still JPEG, PNG or WebP image.');
    let bytes;
    try { bytes=await normalizeProductImage(await readImageBody(request),type); }
    catch {return fail(400,'Invalid image dimensions, size or contents.');}
    const writer = await getAvatarWriter();
    const target=await session.db.rpc('cp_vendor_avatar_begin');
    if (target.error || !owned(target.data,session.id)) return fail(503,'Avatar path could not be confirmed.');
    const upload=await writer.storage.from(bucket).upload(target.data,bytes,{contentType:'image/webp',upsert:false});
    if (upload.error || upload.data?.path!==target.data) return fail(503,'Avatar upload could not be confirmed.');
    const saved=await session.db.rpc('cp_vendor_avatar_confirm',{p_path:target.data});
    if (saved.error || saved.data!==target.data) return fail(409,'Avatar replacement was not confirmed. Refresh before retrying.');
    return Response.json({path:saved.data},{headers});
  } catch {return fail(503,'Avatar operation was not confirmed.');}
}
export async function GET() {
  try {
    const session=await owner();
    if (!session) return fail(403,'Approved Vendor required.');
    const result=await session.db.rpc('cp_vendor_avatar_path');
    if (result.error || !owned(result.data,session.id)) return fail(404,'Avatar unavailable.');
    const object=await session.db.storage.from(bucket).download(result.data);
    if (object.error || !object.data?.size || object.data.size>3145728) return fail(404,'Avatar unavailable.');
    return new Response(object.data,{headers:{...headers,'Content-Type':'image/webp'}});
  } catch {return fail(503,'Avatar unavailable.');}
}