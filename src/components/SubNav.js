'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useUser } from '@/context/UserContext';
import { Menu, User, Server, Settings, Tag } from 'lucide-react';
import { accountDestination } from '@/lib/storefront-navigation';

// Use timestamps with an explicit timezone. Leave href empty for a display-only countdown.
const campaign = {
  enabled: true,
  name: 'Christmas Countdown',
  startsAt: '2026-12-06T00:00:00+05:00',
  endsAt: '2026-12-25T00:00:00+05:00',
  href: '',
};

function campaignWindow(config) {
  const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/;
  if (!config.enabled || !config.name.trim() || !timestamp.test(config.startsAt) || !timestamp.test(config.endsAt)) return null;
  for (const value of [config.startsAt, config.endsAt]) {
    const date = new Date(value.slice(0, 19) + 'Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== value.slice(0, 19)) return null;
  }
  const start = Date.parse(config.startsAt);
  const end = Date.parse(config.endsAt);
  return start < end ? { start, end } : null;
}

function campaignClock(window, now) {
  if (!window || now >= window.end) return null;
  const upcoming = now < window.start;
  const seconds = Math.ceil(((upcoming ? window.start : window.end) - now) / 1000);
  const units = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
  return { label: upcoming ? 'Starts in' : 'Ends in', time: units.map((v, i) => String(v).padStart(2, '0') + ['d', 'h', 'm', 's'][i]).join(' ') };
}

const schedule = campaignWindow(campaign);

function CampaignSlot() {
  const [now, setNow] = useState(null);
  useEffect(() => {
    if (!schedule) return;
    const tick = () => setNow(Date.now());
    tick();
    if (Date.now() >= schedule.end) return;
    const interval = window.setInterval(() => {
      tick();
      if (Date.now() >= schedule.end) window.clearInterval(interval);
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);
  const clock = now === null ? null : campaignClock(schedule, now);
  const fallback = <Link href="/products" className="inline-block px-2 py-1 text-sm hover:underline">Browse products</Link>;
  if (!schedule) return fallback;
  const content = clock && <>
    <strong className="block truncate text-purple-100">{campaign.name}</strong>
    <span role="timer" aria-live="off" className="whitespace-nowrap font-medium tabular-nums">{clock.label} {clock.time}</span>
  </>;
  return <div className="ml-auto flex min-h-10 w-full min-w-0 items-center justify-end text-right text-xs sm:w-auto sm:shrink-0">
    {clock ? (/^\/(?!\/)[^\\\s]*$/.test(campaign.href)
      ? <Link href={campaign.href} className="min-w-0 rounded-lg border border-purple-300/30 bg-purple-950 px-3 py-1 hover:underline">{content}</Link>
      : <div className="min-w-0 rounded-lg border border-purple-300/30 bg-purple-950 px-3 py-1">{content}</div>) : fallback}
  </div>;
}

export default function SubNav() {
  const pathname = usePathname();
  const { user, role } = useUser();
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const infoRef = useRef(null);
  const dashboard = accountDestination(role, Boolean(user?.id));
  const isSuperAdmin = Boolean(user?.id) && ['superadmin', 'super_admin'].includes(role);
  const links = [
    { label: 'Home', href: '/' }, { label: 'Dashboard', href: dashboard },
    { label: 'Products', href: '/products' }, { label: 'Blogs', href: '/blogs' },
    { label: 'About', href: '/about' }, { label: 'Contact', href: '/contact' },
    ...(isSuperAdmin ? [{ label: 'CPanel', href: '/seapanel' }] : []),
  ];
  useEffect(() => {
    function outside(e) { if (!infoRef.current?.contains(e.target)) setIsInfoOpen(false); }
    function escape(e) { if (e.key === 'Escape') setIsInfoOpen(false); }
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape); };
  }, []);
  const [previousPath, setPreviousPath] = useState(pathname);

  if (previousPath !== pathname) {
    setPreviousPath(pathname);
    setIsInfoOpen(false);
  }
  return (
    <nav aria-label="Information navigation" className="bg-slate-800 text-white p-2 flex flex-wrap sm:flex-nowrap items-center justify-between px-3 sm:px-4 text-sm gap-2 sm:gap-4">
      <div className="relative shrink-0" ref={infoRef}>
        <button type="button" aria-expanded={isInfoOpen} onClick={() => setIsInfoOpen(v => !v)} className="flex items-center gap-1.5 font-bold border border-transparent hover:border-white px-2 py-1 rounded-sm whitespace-nowrap"><Menu className="w-4 h-4" /> Info</button>
        {isInfoOpen && <div className="absolute top-full left-0 bg-white text-black w-64 shadow-2xl z-[100] mt-1 border border-purple-200 rounded-b overflow-hidden">
          <div className="bg-purple-900 text-white p-4 flex items-center gap-3"><User className="w-10 h-10 rounded-full border border-white p-2" /><div className="overflow-hidden"><span className="font-bold block text-sm truncate">{user?.email?.split('@')[0] || 'Hello, Guest'}</span>{isSuperAdmin && <span className="text-xs">Super Admin</span>}</div></div>
          <ul className="py-2 text-sm text-gray-800">
            <li><Link href={dashboard} onClick={() => setIsInfoOpen(false)} className="px-4 py-2 hover:bg-purple-50 flex items-center gap-3"><User className="w-4 h-4" /> Profile | Accounts</Link></li>
            {isSuperAdmin && <li><Link href="/seapanel" onClick={() => setIsInfoOpen(false)} className="px-4 py-2 hover:bg-purple-50 flex items-center gap-3"><Server className="w-4 h-4" /> CPanel</Link></li>}
            <li><Link href="/contact" onClick={() => setIsInfoOpen(false)} className="px-4 py-2 hover:bg-purple-50 flex items-center gap-3"><Settings className="w-4 h-4" /> Help &amp; Support</Link></li>
            <li><Link href="/products" onClick={() => setIsInfoOpen(false)} className="px-4 py-2 hover:bg-purple-50 flex items-center gap-3 border-t"><Tag className="w-4 h-4" /> Customer shopping</Link></li>
            <li><Link href="/blogs" onClick={() => setIsInfoOpen(false)} className="px-4 py-2 hover:bg-purple-50 block">Blogs &amp; Guides</Link></li>
          </ul>
        </div>}
      </div>
      <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap scrollbar-hide min-w-0 flex-1">
        {links.map(link => {
          const active = link.href && (pathname === link.href || (link.href !== '/' && pathname.startsWith(`${link.href}/`)));
          return link.href ? <Link key={link.label} href={link.href} aria-current={active ? 'page' : undefined} className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-sm border transition-colors ${active ? 'border-white bg-white/10 font-bold text-white' : 'border-transparent hover:border-white text-gray-200'}`}>{link.label}</Link> : <span key={link.label} title="Page not yet available" className="shrink-0 px-2 py-1 text-gray-400" aria-disabled="true">{link.label} (pending)</span>;
        })}
      </div>
      <CampaignSlot />
    </nav>
  );
}
