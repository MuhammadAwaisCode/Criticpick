import PublicInformationPage from '@/components/PublicInformationPage';

const title = 'Affiliate & Partner Policy';
const description = 'Understand qualifying sales, commission holds, reversals and withdrawal verification.';

export const metadata = {
  title: { absolute: `${title} | CRITICPICK` },
  description,
  openGraph: { title, description, siteName: 'CRITICPICK' },
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <PublicInformationPage title={title}>
      <p>Eligible partners in the CRITICPICK Creator &amp; Brand Ambassador Partner Program may earn commissions on qualifying retail sales. Recruiting new members alone earns no commission.</p>
      <p>Commissions are held for the seven-day return period following verified delivery. Commissions on returned, cancelled or fraudulent orders may be reversed.</p>
      <p>You must complete the required verification before withdrawing eligible earnings. Current approved program terms determine rank qualifications, commission rates and payout conditions.</p>
    </PublicInformationPage>
  );
}
