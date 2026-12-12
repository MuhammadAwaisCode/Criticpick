
'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { vendorSection } from '@/services/vendor/account-settings';
import { isPublicUuid } from '@/lib/public-catalogue-data';

async function adminClient() {
  const db = await createClient();
  const { data, error } = await db.rpc('is_superadmin');

  if (error || data !== true)
    throw Error('Super Admin authorization required.');

  return db;
}

export async function readPolicyStatus() {
  try {
    const db = await createClient();

    const { data, error } = await db.rpc(
      'cp_store_policy_status_v1'
    );

    if (
      error ||
      !data ||
      !Number.isSafeInteger(data.revision) ||
      data.revision < 0 ||
      !['draft','pending','approved','rejected','revoked']
        .includes(data.state) ||
      typeof data.reason !== 'string'
    ) throw Error();

    return {
      success: true,
      revision: data.revision,
      state: data.state,
      reason: data.reason
    };
  } catch {
    return {
      success: false,
      error: 'Policy review status unavailable.'
    };
  }
}

export async function readPolicyQueue(state, after = null) {
  try {
    if (
      !['pending','approved','rejected','revoked'].includes(state) ||
      (after !== null && !isPublicUuid(after))
    ) throw Error();

    const db = await adminClient();

    const { data, error } = await db.rpc(
      'cp_store_policy_queue_v1',
      { p_state: state, p_after: after }
    );

    if (
      error ||
      !Array.isArray(data) ||
      data.length > 26
    ) throw Error();

    const rows = data.map((row, index) => {
      if (
        !isPublicUuid(row.vendor_id) ||
        !Number.isSafeInteger(row.revision) ||
        row.revision < 1 ||
        row.state !== state ||
        (row.store_slug !== null && typeof row.store_slug !== 'string') ||
        typeof row.reason !== 'string' ||
        (after && row.vendor_id <= after) ||
        (index && row.vendor_id <= data[index - 1].vendor_id)
      ) throw Error();

      return {
        vendor_id: row.vendor_id,
        store_slug: row.store_slug,
        revision: row.revision,
        fields: vendorSection('policies', row.fields),
        state: row.state,
        reason: row.reason
      };
    });

    return {
      success: true,
      rows: rows.slice(0, 25),
      next: rows.length === 26 ? rows[24].vendor_id : null
    };
  } catch {
    return {
      success: false,
      error: 'Policy review queue unavailable. Verify Super Admin access and MFA.'
    };
  }
}

export async function decideStorePolicy(
  vendorId,
  revision,
  decision,
  reason
) {
  try {
    if (
      !isPublicUuid(vendorId) ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      !['approved','rejected','revoked'].includes(decision) ||
      typeof reason !== 'string' ||
      reason.length > 500 ||
      /[<>\u0000-\u001f\u007f]/.test(reason) ||
      (decision !== 'approved' && !reason.trim())
    ) return {
      success: false,
      error: 'Invalid decision or review reason.'
    };

    const db = await adminClient();

    const { data, error } = await db.rpc(
      'cp_store_policy_decide_v1',
      {
        p_vendor: vendorId,
        p_revision: revision,
        p_decision: decision,
        p_reason: reason.trim()
      }
    );

    if (error?.code === '40001')
      return {
        success: false,
        error: 'Policy revision changed or was already reviewed. Refresh the page.'
      };

    if (
      error ||
      data?.vendor_id !== vendorId ||
      data.revision !== revision ||
      data.state !== decision
    ) throw Error();

    revalidatePath('/superadmin/store-policies');
    revalidatePath('/vendoradmin/policies');
    revalidatePath('/store/[slug]', 'page');

    return { success: true, state: data.state };

  } catch {
    return {
      success: false,
      error: 'Policy decision was not confirmed. Refresh before retrying.'
    };
  }
}
