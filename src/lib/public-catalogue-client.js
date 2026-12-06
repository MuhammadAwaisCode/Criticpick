import {createClient} from '@supabase/supabase-js';
export function publicCatalogueClient(){
 return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{
 auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 global:{fetch:(url,options)=>fetch(url,{...options,cache:'no-store'})}
 });
}
