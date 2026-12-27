import { guardPortal } from '@/lib/portal-access';
import ProductFeedbackModeration from '@/components/ProductFeedbackModeration';
export default async function AdminProductFeedbackPage() {
  await guardPortal('admin');
  return <ProductFeedbackModeration mode="admin" />;
}
