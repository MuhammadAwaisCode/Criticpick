'use server';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {isUuid,isPlanResponse} from '@/lib/postex-booking-plans.mjs';
export async function prepareBookingPlan(form) {
  const id=form.get('request');
  let saved=false;
  if(isUuid(id)) {
    try {
      const db=await createClient();
      const {data,error}=await db.rpc('cp_admin_prepare_postex_booking_plan',{p_request:id});
      saved=!error&&isPlanResponse(data,id);
    } catch { /* do not expose provider or database errors */ }
  }
  redirect('/superadmin/postex-booking-plans?'+(saved?'saved=1':'error=1'));
}
