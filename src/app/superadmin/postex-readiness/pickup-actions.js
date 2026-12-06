'use server';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {isPickupDraft,parsePickupDraftForm} from '@/lib/postex-pickup-draft.mjs';
export async function savePickupDraft(form) {
  const args=parsePickupDraftForm(form);
  let saved=false;
  if(args) {
    try {
      const db=await createClient();
      const {data,error}=await db.rpc('cp_admin_save_postex_pickup_draft',args);
      saved=!error&&isPickupDraft(data)&&data.draft_mode===args.p_mode&&data.revision===args.p_revision+1;
    } catch { /* fail closed; never expose database errors */ }
  }
  redirect('/superadmin/postex-readiness'+(saved?'':'?draft_error=1'));
}
