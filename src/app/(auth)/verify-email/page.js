import VerifyEmailForm from '@/components/VerifyEmailForm';
import { verificationIntent } from '@/lib/email-verification';

export default async function VerifyEmailPage({ searchParams: queryPromise }) {
  const searchParams = await queryPromise;
  return <VerifyEmailForm intent={verificationIntent(searchParams?.intent)} />;
}
