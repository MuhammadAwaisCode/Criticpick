import Link from 'next/link';

export default function DemoCheckout() {
  return (
    <section className="mx-auto max-w-2xl p-6 space-y-5">
      <h1 className="text-3xl font-bold">Synthetic demo checkout</h1>
      <p role="status">Synthetic ordering is paused until the demo backend and separate demo cart are verified. No real cart items, contact information, payments, shipments or rewards are processed here.</p>
      <Link className="underline" href="/cart">Review shopping cart</Link>
      <button type="button" disabled className="rounded bg-purple-800 px-4 py-2 text-white opacity-50 cursor-not-allowed">Place synthetic order — unavailable</button>
    </section>
  );
}
