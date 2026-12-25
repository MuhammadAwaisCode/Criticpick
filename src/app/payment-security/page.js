import PublicInformationPage from '@/components/PublicInformationPage';

const title = 'Payment & Security Policy';
const description = 'Check payment eligibility, transaction verification and how approved refunds are handled.';

export const metadata = {
  title: { absolute: `${title} | CRITICPICK` },
  description,
  openGraph: { title, description, siteName: 'CRITICPICK' },
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <PublicInformationPage title={title}>
      <p>Checkout shows the payment methods available for your order. Cash on delivery is available for eligible orders where courier coverage permits.</p>
      <p>Only verified transactions may be recorded as completed payments. Sensitive payment and integration credentials must remain in secure systems accessible only to authorised personnel.</p>
      <p>The Return &amp; Refund Policy sets out the conditions and timing for approved refunds.</p>
    </PublicInformationPage>
  );
}
