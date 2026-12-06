import { getAccount, getVendorStatus, isAuthorizedSuperAdmin } from '../../lib/permissions-core.js';
import { reconciliationPage, validFinanceCursor } from '../../lib/finance-reconciliation.js';
import { financeStatement } from '../../lib/vendor-finance.js';

// Session-only reads against existing RPCs. No privileged key or financial writes.
export async function readFinancePage(db, kind, after) {
  const fail = () => ({ok:false,error:'Financial records could not be verified.'});
  if (!validFinanceCursor(after) || !['admin','vendor'].includes(kind)) return fail();
  try {
    const account = await getAccount(db);
    if (!account || !(kind === 'admin' ? isAuthorizedSuperAdmin(account) : await getVendorStatus(db,account) === 'active')) return fail();
    const {data,error} = await db.rpc(kind === 'admin' ? 'cp_admin_finance_reconciliation' : 'cp_vendor_finance_statement',{p_after:after});
    if (error) return fail();
    return {ok:true,data:kind === 'admin' ? reconciliationPage(data,after) : financeStatement(data,after)};
  } catch { return fail(); }
}
