import PublicInformationPage from '@/components/PublicInformationPage';

const title = 'Return & Refund Policy';
const description = 'Review the seven-day return period, evidence requirements, shipping costs and refund timing.';

export const metadata = {
  title: { absolute: `${title} | CRITICPICK` },
  description,
  openGraph: { title, description, siteName: 'CRITICPICK' },
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <PublicInformationPage title={title}>
      <p>You may request a return within seven days of receiving your order.</p>
      <p>If your item is damaged, defective, incorrect, expired, counterfeit or materially different from its description, you qualify for a full refund once the issue is verified. Please provide relevant photos or an unboxing video. The responsible vendor covers return shipping.</p>
      <p>If you change your mind, you may return the item within the same seven days if it is unopened and still in its original factory seal. We deduct both the original and return shipping charges from your refund.</p>
      <p>Opened cosmetics and worn clothing are excluded from change-of-mind returns. You can still make a claim if the vendor is at fault.</p>
      <p>Once your return is approved, a courier will collect the item from your address. We issue approved refunds within 48 hours of receiving and inspecting the returned item.</p>
    </PublicInformationPage>
  );
}
