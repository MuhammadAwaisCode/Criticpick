'use client';

import { useEffect, useState, useRef } from 'react';
import { Bell, Package, AlertTriangle, CheckCircle, Trash2, Check, Loader2, Sparkles, RefreshCw } from 'lucide-react';
import { fetchNotifications, markNotificationReadAction, markAllNotificationsReadAction, deleteNotificationAction } from '@/actions/notificationActions';

const TYPE_CONFIG = {
  alert: { icon: AlertTriangle, color: 'text-rose-500', bg: 'bg-rose-50 border-rose-200' },
  order: { icon: Package, color: 'text-blue-500', bg: 'bg-blue-50 border-blue-200' },
  payout: { icon: CheckCircle, color: 'text-emerald-500', bg: 'bg-emerald-50 border-emerald-200' },
  system: { icon: Bell, color: 'text-purple-500', bg: 'bg-purple-50 border-purple-200' },
};

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('All');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const lock = useRef(false);

  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('vendor-notifications-changed', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('vendor-notifications-changed', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setNotifications([]);
    async function load() {
      try {
        const result = await fetchNotifications();
        if (!active) return;
        if (!result?.success || !Array.isArray(result.data)) throw new Error();
        setNotifications(result.data);
        setStatus('ready');
      } catch {
        if (active) setStatus('error');
      }
    }
    load();
    return () => { active = false; };
  }, [revision]);

  const mutate = async (action, id) => {
    if (lock.current || status !== 'ready') return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = id === undefined ? await action() : await action(id);
      if (!result?.success) throw new Error();
      window.dispatchEvent(new Event('vendor-notifications-changed'));
    } catch {
      setError('Notification change could not be confirmed. Refresh and try again.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const filtered = notifications.filter(n => activeTab === 'All' || (activeTab === 'Unread' ? !n.read : n.type === activeTab));
  const unreadCount = notifications.filter(n => !n.read).length;

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12 p-4 sm:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">Notifications</h1>
            {status === 'ready' && unreadCount > 0 && <span className="bg-blue-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full">{unreadCount} New</span>}
          </div>
          <p className="text-xs text-slate-500 font-semibold mt-1">Updates on orders, low stock warnings, and store payouts. Refresh to check for new activity.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={busy || status === 'loading'} onClick={() => { setError(''); setRevision(v => v + 1); }} className="text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 px-4 py-2 rounded-xl flex items-center gap-1.5 disabled:opacity-50" aria-label="Refresh notifications"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
          {status === 'ready' && unreadCount > 0 && <button type="button" disabled={busy} onClick={() => mutate(markAllNotificationsReadAction)} className="text-xs font-bold text-slate-700 hover:text-slate-900 bg-white border border-slate-200 hover:bg-slate-50 px-4 py-2 rounded-xl transition-all flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"><Check className="w-3.5 h-3.5 text-blue-600" /> Mark all as read</button>}
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-rose-700 bg-rose-50 rounded-xl p-3">{error}</p>}
      <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-full sm:w-fit overflow-x-auto text-xs font-bold">
        {['All', 'Unread', 'order', 'alert'].map(tab => <button type="button" key={tab} onClick={() => setActiveTab(tab)} className={`px-3.5 py-1.5 rounded-lg transition-all capitalize cursor-pointer whitespace-nowrap ${activeTab === tab ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}>{tab === 'order' ? 'Orders' : tab === 'alert' ? 'Stock Alerts' : tab}</button>)}
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        {status === 'loading' ? <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /><span className="text-xs font-semibold">Loading notifications...</span></div> : status === 'error' ? <p role="alert" className="py-16 text-center text-xs text-rose-700">Notifications could not be loaded. Use Refresh to retry.</p> : filtered.length === 0 ? <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400"><Sparkles className="w-8 h-8 stroke-1 text-slate-300" /><span className="text-xs font-semibold">No notifications match your selection.</span></div> : (
          <div className="divide-y divide-slate-100">
            {filtered.map(notif => {
              const config = Object.hasOwn(TYPE_CONFIG, notif.type) ? TYPE_CONFIG[notif.type] : TYPE_CONFIG.system;
              const Icon = config.icon;
              return <div key={notif.id} className={`p-4 sm:p-5 flex gap-4 transition-all group relative ${!notif.read ? 'bg-blue-50/30 hover:bg-blue-50/50' : 'bg-white hover:bg-slate-50'}`}>
                <div className={`w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center border ${config.bg}`}><Icon className={`w-5 h-5 ${config.color}`} /></div>
                <button type="button" disabled={busy || notif.read} onClick={() => mutate(markNotificationReadAction, notif.id)} className="flex-1 min-w-0 pr-6 text-left disabled:cursor-default" aria-label={!notif.read ? 'Mark notification as read' : undefined}>
                  <div className="flex justify-between items-start mb-1"><h3 className={`text-xs sm:text-sm ${!notif.read ? 'font-black text-slate-900' : 'font-bold text-slate-700'}`}>{notif.title}</h3><span className="text-[10px] font-mono text-slate-400 whitespace-nowrap ml-4">{notif.time || '—'}</span></div>
                  <p className="text-xs text-slate-500 font-medium leading-relaxed">{notif.message}</p>
                </button>
                <div className="flex items-center gap-2">{!notif.read && <div className="w-2 h-2 rounded-full bg-blue-600 flex-shrink-0" />}<button type="button" disabled={busy} onClick={() => mutate(deleteNotificationAction, notif.id)} className="p-1.5 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all cursor-pointer disabled:opacity-50" title="Delete Notification" aria-label="Delete notification"><Trash2 className="w-4 h-4" /></button></div>
              </div>;
            })}
          </div>
        )}
      </div>
    </div>
  );
}
