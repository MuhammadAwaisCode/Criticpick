'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/postex-booking-plans.mjs';
import {
  parseParcelForm, parseCarrierDraftForm, savedParcel, savedCarrierDraft
} from '@/lib/postex-parcel-preparation.mjs';

function finish(requestId,saved) {
  const target = isUuid(requestId)
    ? '/superadmin/postex-execution?request='+requestId+(saved?'':'&parcel_error=1')
    : '/superadmin/postex-booking-plans?error=1';
  redirect(target);
}

export async function savePackedParcel(form) {
  const args=parseParcelForm(form);
  let saved=false;
  if (args) {
    try {
      const db=await createClient();
      const {data,error}=await db.rpc('cp_admin_save_postex_parcel',args);
      saved=!error && savedParcel(data,args);
    } catch { /* Fail closed; never reveal database or carrier details. */ }
  }
  finish(args?.p_request ?? form?.get('request'),saved);
}

export async function saveCarrierDraft(form) {
  const parsed=parseCarrierDraftForm(form);
  let saved=false;
  if (parsed) {
    try {
      const db=await createClient();
      const {data,error}=await db.rpc('cp_admin_save_postex_carrier_draft',parsed.args);
      saved=!error && savedCarrierDraft(data,parsed.args);
    } catch { /* Fail closed. */ }
  }
  finish(parsed?.id ?? form?.get('request'),saved);
}
