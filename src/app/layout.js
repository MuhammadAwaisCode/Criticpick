import './globals.css';
import { CartProvider } from '@/context/CartContext';
import { UserProvider } from '@/context/UserContext';
import TopNav from '@/components/TopNav';
import SubNav from '@/components/SubNav';
import FooterWrapper from '@/components/FooterWrapper';

const description = 'Critipick is an e-commerce marketplace for Fashion, Electronics, Beauty, Books, Home, Sports, Kids and more. Explore products and customer reviews.';

export const metadata = {
  metadataBase: new URL('https://www.critipick.com'),
  title: { default: 'Critipick | Shop Smarter, Reviewed Better', template: '%s | Critipick' },
  description,
  keywords: ['Critipick', 'e-commerce', 'online shopping', 'product reviews', 'marketplace'],
  icons: { icon: { url: '/logo.png', type: 'image/png' }, shortcut: '/logo.png', apple: '/logo.png' },
  openGraph: { title: 'Critipick | Shop Smarter, Reviewed Better', description, siteName: 'Critipick', type: 'website' },
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#131921' };

export default function RootLayout({ children }) {
  return (
    <html lang="en" style={{ '--font-inter': "'Inter', sans-serif" }}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;900&display=swap" rel="stylesheet" />
      </head>
      <body className="font-sans bg-hero-gradient min-h-screen flex flex-col overflow-x-hidden">
        <UserProvider>
          <CartProvider>
            <TopNav />
            <SubNav />
            <main className="flex-1 flex flex-col">{children}</main>
            <FooterWrapper />
          </CartProvider>
        </UserProvider>
      </body>
    </html>
  );
}
