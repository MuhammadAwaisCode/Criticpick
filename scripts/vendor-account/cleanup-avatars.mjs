import {createClient} from '@supabase/supabase-js';
import {pathToFileURL} from 'node:url';

export async function cleanupAvatars(db) {
  const {data,error}=await db.rpc('cp_avatar_cleanup_candidates');
  if(error || !Array.isArray(data) || data.length>100 ||
     data.some(path=>typeof path!=='string' || !/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.webp$/.test(path))) throw Error('Invalid cleanup batch.');
  if(!data.length) return 0;
  const result=await db.storage.from('vendor-account-avatars').remove(data);
  if(result.error || !Array.isArray(result.data) || result.data.length!==data.length ||
      !data.every(path=>result.data.some(object=>object.name===path))) throw Error('Cleanup not confirmed.');
  return data.length;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const token=process.env.VENDOR_AVATAR_WRITER_JWT;
    if(JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).role!=='cp_avatar_writer') throw Error();
    const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{accessToken:async()=>token});
    console.log('Retired or abandoned avatar objects removed:',await cleanupAvatars(db));
  } catch {console.error('Avatar cleanup was not confirmed.');process.exitCode=1;}
}