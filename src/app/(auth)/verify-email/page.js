import VerifyEmailForm from '@/components/VerifyEmailForm';
import { verificationIntent } from '@/lib/email-verification';

export default function VerifyEmailPage({ searchParams }) {
  return <VerifyEmailForm intent={verificationIntent(searchParams?.intent)} />;
}
