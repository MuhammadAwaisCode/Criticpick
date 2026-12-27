import { guardPortal } from '@/lib/portal-access';
import ProductFeedbackModeration from '@/components/ProductFeedbackModeration';
export default async function VendorProductFeedbackPage() {
  await guardPortal('vendor');
  return <ProductFeedbackModeration mode="vendor" />;
}
