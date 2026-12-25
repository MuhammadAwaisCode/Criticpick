import PublicInformationPage from '@/components/PublicInformationPage';

const title = 'Cashback & Coupon Policy';
const description = 'Review cashback eligibility, expiry dates, wallet redemption limits and coupon use.';

export const metadata = {
  title: { absolute: `${title} | CRITICPICK` },
  description,
  openGraph: { title, description, siteName: 'CRITICPICK' },
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <PublicInformationPage title={title}>
      <p>Cashback and coupon eligibility depend on the product and the terms of the promotion. You may apply one coupon per checkout.</p>
      <p>Where cashback is offered, eligible cashback becomes available on the eighth day after verified delivery, once the return period has ended. Activated cashback is valid for 45 calendar days.</p>
      <p>To redeem wallet credit, your order must total at least PKR 2,500. You may redeem up to 20% of the order subtotal or PKR 500, whichever is lower.</p>
    </PublicInformationPage>
  );
}
