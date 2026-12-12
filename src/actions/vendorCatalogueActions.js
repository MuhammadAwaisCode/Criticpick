'use server';

import { createClient } from '@/lib/supabase/server';
import { getAccount, getVendorStatus, isAuthorizedSuperAdmin } from '@/lib/permissions.js';
import { categoryInput, draftInput, isUuid } from '@/lib/vendor-catalogue-input';

const fail = error => ({ success: false, error });
const unavailable = () => fail('Could not verify the operation. Reload before retrying.');

export async function listCatalogueCategories() {
  try {
    const db = await createClient();
    const account = await getAccount(db);
    const admin = isAuthorizedSuperAdmin(account);
    if (!admin && await getVendorStatus(db, account) !== 'active') return fail('Catalogue access denied.');
    const direct = () => db.from('categories').select('id,name,slug,parent_id')
      .eq('is_active',true).order('name').order('id').limit(1000);
    let result = admin ? await direct() : await db.rpc('cp_vendor_active_categories');
    if (!admin && result.error?.code === 'PGRST202') {
      result = await direct();
      if (!result.data?.length) return fail('The active category catalogue could not be verified.');
    }
    if (result.error || !Array.isArray(result.data) || result.data.some(row =>
      !isUuid(row?.id) || typeof row.name !== 'string' || typeof row.slug !== 'string' ||
      (row.parent_id !== null && !isUuid(row.parent_id)))) return unavailable();
    return {success:true,categories:result.data};
  } catch { return unavailable(); }
}
export async function createCatalogueCategory(input) {
  try {
    const params = categoryInput(input);
    const db = await createClient();
    if (!isAuthorizedSuperAdmin(await getAccount(db))) return fail('Administrator with MFA required.');
    const { data, error } = await db.rpc('create_catalog_category', params);
    return error || !isUuid(data) ? unavailable() : { success: true, categoryId: data };
  } catch { return unavailable(); }
}
export async function saveCatalogueDraft(input) {
  let params;
  try { params = draftInput(input); } catch (e) { return fail(e.message); }
  try {
    const db = await createClient();
    const account = await getAccount(db);
    if (await getVendorStatus(db, account) !== 'active') return fail('Approved vendor account required.');
    if (params.p_product_id) {
      const {data:owned,error:ownershipError}=await db.from('products').select('id,vendor_id,currency,is_approved').eq('id',params.p_product_id).eq('vendor_id',account.id).maybeSingle();
      if (ownershipError || owned?.id!==params.p_product_id || owned.vendor_id!==account.id || owned.currency!=='PKR' || owned.is_approved!==false) return fail('Editable product not found.');
    }
    const { data, error } = await db.rpc('save_product_draft', { ...params, p_vendor_id: account.id });
    if (error || !isUuid(data?.product_id) || data.vendor_id !== account.id || data.status !== 'draft' || data.is_approved !== false || data.currency !== 'PKR' || (params.p_product_id && data.product_id !== params.p_product_id)) return unavailable();
    return { success: true, productId: data.product_id };
  } catch { return unavailable(); }
}
