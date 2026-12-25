import PublicInformationPage from '@/components/PublicInformationPage';

const title = 'Buyer Protection Policy';
const description = 'Learn which product issues qualify for review and what evidence to provide within seven days.';

export const metadata = {
  title: { absolute: `${title} | CRITICPICK` },
  description,
  openGraph: { title, description, siteName: 'CRITICPICK' },
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <PublicInformationPage title={title}>
      <p>If an item arrives damaged, defective, incorrect, counterfeit, expired or materially different from its description, you may request a return within seven days of delivery.</p>
      <p>Please include your order details and relevant photos or an unboxing video so we can review your claim. The Return &amp; Refund Policy explains how verified claims are handled.</p>
      <p>Vendors are responsible for the quality and authenticity of their products and must cooperate with return and dispute investigations.</p>
    </PublicInformationPage>
  );
}
