import { productPrice } from '@/lib/storefront-navigation';

export default function CartDraftSummary({ totalsByCurrency }) {
  const totals = Object.entries(totalsByCurrency || {});
  return (
    <div className="space-y-3 text-sm text-slate-600">
      <div className="flex justify-between gap-3">
        <span>Draft subtotal</span>
        <div className="text-right font-semibold text-slate-900">
          {totals.length ? totals.map(([currency, amount]) => <div key={currency}>{productPrice(amount, currency)}</div>) : '—'}
        </div>
      </div>
      {totals.length > 1 && <p className="text-xs text-amber-700">Different currencies cannot be combined into one payable total.</p>}
      <div className="flex justify-between gap-3"><span>Shipping</span><span>Not calculated</span></div>
      <div className="flex justify-between gap-3"><span>Discounts / cashback</span><span>Not verified</span></div>
      <div className="border-t border-slate-100 pt-3 flex justify-between gap-3 text-base font-bold text-slate-900">
        <span>Payable total from draft</span><span className="text-purple-700">Unavailable</span>
      </div>
      <p className="text-xs text-slate-500">Local cart estimates only. Prices, stock, delivery charges and discounts must be confirmed by the server before an order can be placed.</p>
    </div>
  );
}
