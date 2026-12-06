'use client';
import { usePathname } from 'next/navigation';
import Footer from './Footer';

const authRoutes = ['/signin', '/signup', '/forgot-password', '/reset-password'];
export default function FooterWrapper() {
  const pathname = usePathname();
  return authRoutes.some(route => pathname === route || pathname?.startsWith(`${route}/`)) ? null : <Footer />;
}
