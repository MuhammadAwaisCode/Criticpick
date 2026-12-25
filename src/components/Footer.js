'use client';

import Link from 'next/link';
import { BsWhatsapp, BsLinkedin, BsFacebook, BsInstagram, BsTwitterX, BsShieldLock, BsArrowRepeat, BsCreditCard2Front } from 'react-icons/bs';


const legal = [['Privacy Policy','/privacy-policy'], ['Return & Refund Policy','/return-policy'], ['Payment & Security Policy','/payment-security'], ['Terms & Conditions','/terms']];
const socials = [
  ['LinkedIn', 'https://www.linkedin.com/in/critic-pick-88a074284', BsLinkedin],
  ['Whatsapp', 'https://wa.me/15595712010', BsWhatsapp],
  ['Facebook', 'https://www.facebook.com/share/1D4c3j9QcW/', BsFacebook],
  ['Twitter', 'https://x.com/criticpickmarkt', BsTwitterX],
  ['Instagram', 'https://www.instagram.com/critic_solutions', BsInstagram],
];
const columns = [
  ['Get to Know Us', [['About Criticpick','/about'], ['Blogs & Guides','/blogs'], ['Careers'], ['Press Releases'], ['Criticpick Cares']]],
  ['Make Money with Us', [['Sell on Criticpick','/signup/vendor'], ['Become an Affiliate','/signup/affiliater'], ['Affiliate & Partner Policy','/affiliate-partner-policy'], ['Advertise Your Products']]],
  ['Let Us Help You', [['Your Account','/profile'], ['Your Orders','/customerportal/orders'], ['Return & Refund Policy','/return-policy'], ['Payment & Security Policy','/payment-security'], ['Shipping Rates & Policies','/shipping-policy'], ['Buyer Protection Policy','/buyer-protection-policy'], ['Cashback & Coupon Policy','/cashback-coupon-policy'], ['Help Centre','/contact']]],
];
export default function Footer() {
  function scrollToTop() { window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  return (
    <footer className="bg-slate-900 text-white mt-auto">
      <button type="button" onClick={scrollToTop} className="w-full bg-slate-800 hover:bg-slate-700 transition-colors py-3 text-sm font-semibold text-center cursor-pointer">Back to top</button>
      <div className="max-w-7xl mx-auto px-6 md:px-12 py-10 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-8">
        {columns.map(([title, links]) => <div key={title}><h3 className="text-sm font-bold uppercase tracking-wide mb-4 text-white">{title}</h3><ul className="space-y-2">{links.map(([label, href]) => <li key={label}>{href ? <Link href={href} className="text-xs text-gray-400 hover:text-purple-300 transition-colors">{label}</Link> : <span aria-disabled="true" className="text-xs text-gray-400">{label} (pending)</span>}</li>)}</ul></div>)}
        <div><h3 className="text-sm font-bold uppercase tracking-wide mb-4">Connect with Us</h3><ul className="space-y-2">{socials.map(([label, href, Icon]) => <li key={label}><a href={href} target="_blank" rel="noopener noreferrer" className="text-xs text-gray-400 hover:text-purple-300 flex items-center gap-2"><Icon className="text-sm shrink-0" />{label}</a></li>)}</ul></div>
      </div>
      <div className="border-t border-white/10" />
      <div className="max-w-7xl mx-auto px-6 md:px-12 py-8 flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex flex-col items-center md:items-start gap-2"><Link href="/" className="text-xl font-bold italic">Criticpick</Link><p className="text-xs text-gray-400 max-w-xs text-center md:text-left">Explore products and customer reviews.</p></div>
        <div className="flex flex-wrap items-center justify-center gap-3 text-xs"><span className="border border-white/20 rounded px-3 py-1.5">English</span><Link href="/payment-security" className="flex items-center gap-2 border border-white/20 rounded px-3 py-1.5"><BsShieldLock className="text-emerald-400" /> Payment security information</Link><Link href="/return-policy" className="flex items-center gap-2 border border-white/20 rounded px-3 py-1.5"><BsArrowRepeat className="text-purple-400" /> Return policy information</Link></div>
      </div>
      <div className="bg-slate-950 border-t border-white/10"><div className="max-w-7xl mx-auto px-6 md:px-12 py-4 flex flex-col md:flex-row items-center justify-between gap-3 text-xs"><span className="flex items-center gap-2 text-gray-400"><BsCreditCard2Front /> Payment options at checkout</span><nav aria-label="Legal information" className="flex flex-wrap items-center justify-center gap-4 sm:gap-6">{legal.map(([label,href]) => <Link key={href} href={href} className="text-gray-300 hover:text-white hover:underline font-medium">{label}</Link>)}</nav></div></div>
      <div className="bg-slate-950 border-t border-white/5"><div className="max-w-7xl mx-auto px-6 md:px-12 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-gray-400"><p>&copy; {new Date().getFullYear()} Criticpick. All rights reserved.</p><Link href="/contact" className="hover:underline">Contact support</Link></div></div>
    </footer>
  );
}
