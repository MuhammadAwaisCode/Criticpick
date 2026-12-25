'use client';

import { useCart } from '@/context/CartContext';
import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { fetchCustomerPortalData, removeCustomerWishlistItem, removeCustomerAddress, updateCustomerCurrency, getCustomerWishlistProduct } from '@/actions/customerActions';
import { 
  FiBox, FiHeart, FiUser, FiMenu, FiExternalLink, 
  FiCheck, FiTrash2, FiShoppingCart, FiPlus, FiStar, 
  FiMapPin, FiGlobe, FiBell, FiLogOut, FiCreditCard
} from 'react-icons/fi';

import CustomerWallet from '@/components/CustomerWallet';
import { formatAmount, mapOrder, mapWishlist, mapAddress } from '@/lib/customer-portal';

export default function CustomerPortal() {
  const router = useRouter();
  const { addOwnedWishlistProduct } = useCart();
  const [supabase] = useState(createClient);
  const mutationLock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [notifications, setNotifications] = useState(null);

  // Navigation & Layout States
  const [activeTab, setActiveTab] = useState('orders');
  const [sidebarOpen, setSidebarOpen] = useState(false); // Mobile drawer
  const [isCollapsed, setIsCollapsed] = useState(true); // Desktop collapse (default to collapsed)

  // --- DYNAMIC DATA STATES (Supabase) ---
  const [orders, setOrders] = useState([]);
  const [wishlist, setWishlist] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [currency, setCurrency] = useState('');
  const [displayInitial, setDisplayInitial] = useState('U');
  const [showNotifications, setShowNotifications] = useState(false);
  const [timelineAnimated, setTimelineAnimated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const result = await fetchCustomerPortalData();
        if (cancelled) return;
        if (!result.success) {
          setLoadError(result.error || 'Unable to load your account.');
          return;
        }
        setOrders(result.orders?.map(mapOrder) ?? null);
        setWishlist(result.wishlist?.map(mapWishlist) ?? null);
        setAddresses(result.addresses?.map(mapAddress) ?? null);
        setNotifications(result.notifications);
        setDisplayInitial(result.initial);
        setCurrency(result.currency || '');
      } catch {
        if (!cancelled) setLoadError('Unable to load your account.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (activeTab === 'orders') {
      const timer = setTimeout(() => setTimelineAnimated(true), 150);
      return () => clearTimeout(timer);
    }
  }, [activeTab]);

  async function runMutation(action, onSuccess, message) {
    if (mutationLock.current) return;
    mutationLock.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await action();
      if (!result.success) {
        setFeedback({ error: true, message: result.error || 'Unable to complete the request.' });
        return;
      }
      onSuccess?.();
      if (message) setFeedback({ error: false, message });
    } catch {
      setFeedback({ error: true, message: 'Unable to complete the request.' });
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  }

  const handleRemoveFromWishlist = id => runMutation(() => removeCustomerWishlistItem(id),
    () => setWishlist(prev => prev.filter(w => w.id !== id)), 'Removed from wishlist.');
  const handleAddToCart = productId => runMutation(async () => {
    const result = await getCustomerWishlistProduct(productId);
    return result.success ? addOwnedWishlistProduct(result.customerId, result.product) : result;
  }, null, 'Product added to your local cart. Price and stock will be checked at checkout.');
  const handleCurrencyChange = value => runMutation(() => updateCustomerCurrency(value),
    () => setCurrency(value), 'Display preference saved.');
  const handleDelete = id => runMutation(() => removeCustomerAddress(id),
    () => setAddresses(prev => prev.filter(a => a.id !== id)), 'Address removed.');
  
  const handleLogout = () => runMutation(async () => {
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    return { success: !error, error: 'Unable to sign out. Please retry.' };
  }, () => { router.replace('/signin/customer'); router.refresh(); });

  // --- VIEW RENDERERS ---
  const renderOrders = () => {

    if (orders === null) return <p role="alert">Unable to load orders.</p>;
    if (!orders.length) return <p className="text-center py-20 text-slate-400">No orders found.</p>;
    
    return (
      <div className="space-y-6 animate-fade-in">
        {orders.map((order) => {
          const milestones = order.milestones;
          const fillPercent = order.currentStep ? ((order.currentStep - 1) / (milestones.length - 1)) * 100 : 0;
          return (
            <div key={order.id} className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                  <p className="font-bold text-slate-900 text-lg">{order.number} <span className="text-xs font-semibold text-slate-400 ml-1 font-normal">&middot; Placed {order.placedDate}</span></p>
                  <p className="text-sm font-medium text-slate-500 mt-0.5">{order.product}</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{formatAmount(order.total, order.currency)}</p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{order.domestic ? 'Domestic delivery' : 'Delivery tracking'}</p>
                  {order.courierUrl ? <a href={order.courierUrl} rel="noreferrer" className="text-sm font-black text-purple-700 hover:underline inline-flex items-center gap-1 mt-0.5">
                    {order.tracking || 'Track order'} <FiExternalLink />
                  </a> : <p className="text-sm text-slate-500">{order.tracking || 'Tracking unavailable'}</p>}
                  <p className="text-xs font-medium text-slate-400 mt-0.5">{order.courier ? `via ${order.courier}` : 'Courier unavailable'}</p>
                </div>
              </div>

              <p className="text-xs text-slate-500">Recorded status: {order.status || 'Unavailable'}</p>
              {order.currentStep === 0 && <p className="text-xs text-slate-500">Tracking progress unavailable.</p>}
              {/* Timeline */}
              <div className="relative pt-4 pb-2">
                <div className="absolute top-7 left-0 right-0 h-1 bg-slate-100 rounded-full z-0" />
                <div 
                  className="absolute top-7 left-0 h-1 bg-purple-600 rounded-full z-0 transition-all duration-1000 ease-out" 
                  style={{ width: timelineAnimated ? `${fillPercent}%` : '0%' }}
                />
                <div className="overflow-x-auto -mx-5 px-5 custom-scrollbar">
                  <div className="flex relative z-10 min-w-max justify-between">
                    {milestones.map((step, idx) => {
                      const stepNum = idx + 1;
                      const isDone = stepNum < order.currentStep;
                      const isCurrent = stepNum === order.currentStep;
                      return (
                        <div key={step} className="flex flex-col items-center flex-shrink-0 min-w-[80px] sm:min-w-[100px]">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm transition-all ${isDone ? 'bg-purple-600 text-white' : isCurrent ? 'bg-white border-2 border-purple-600 text-purple-600 shadow-sm scale-110' : 'bg-slate-100 text-slate-400'}`}>
                            {isDone ? <FiCheck strokeWidth={3} /> : stepNum}
                          </div>
                          <p className={`text-[11px] sm:text-xs font-bold text-center mt-3 max-w-[90px] leading-tight ${isCurrent ? 'text-slate-900 font-extrabold' : isDone ? 'text-slate-600' : 'text-slate-400'}`}>
                            {step}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const wishlistView = (
    <div className="animate-fade-in">
      {wishlist === null ? <p role="alert">Unable to load wishlist.</p> : wishlist.length === 0 ? (
        <div className="text-center py-20 text-slate-400">
          <p className="text-lg font-semibold">Your wishlist is empty.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {wishlist.map((item) => (
            <div key={item.id} className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition-all group">
              <div className="h-48 bg-slate-50 relative border-b border-slate-100">
                <div className="w-full h-full flex items-center justify-center text-slate-300 font-medium">Image unavailable</div>
                <button 
                  disabled={busy}
                  onClick={() => handleRemoveFromWishlist(item.id)}
                  className="absolute top-3 right-3 p-2 bg-white rounded-full text-slate-400 hover:text-red-500 shadow-sm opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all"
                >
                  <FiTrash2 size={18} />
                </button>
              </div>
              <div className="p-5">
                <h3 className="font-bold text-slate-900 text-lg line-clamp-1">{item.name}</h3>
                <p className="text-purple-700 font-bold mt-1">{formatAmount(item.price)}</p>
                <button 
                  disabled={busy || !item.inStock}
                  onClick={() => handleAddToCart(item.productId)}
                  className={`mt-4 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg font-bold text-sm transition-colors ${
                    item.inStock ? 'bg-purple-600 text-white hover:bg-purple-700' : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <FiShoppingCart /> {item.inStock ? 'Add to Cart' : 'Out of Stock'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const profileView = (
      <div className="space-y-8 animate-fade-in">
        <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-5 border-b border-slate-100 pb-4">
            <FiGlobe className="text-xl text-purple-600" />
            <h3 className="text-lg font-bold text-slate-900">Regional Settings</h3>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase mb-2 block">Display Currency</label>
            <select 
              value={currency}
              disabled={busy} 
              onChange={(e) => handleCurrencyChange(e.target.value)}
              className="w-full sm:w-64 px-4 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none bg-slate-50"
            >
              <option value="" disabled>Select currency</option>
              <option value="USD">🇺🇸 USD - US Dollar</option>
              <option value="PKR">🇵🇰 PKR - Pakistani Rupee</option>
              <option value="EUR">🇪🇺 EUR - Euro</option>
              <option value="GBP">🇬🇧 GBP - British Pound</option>
            </select>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
               <FiMapPin className="text-xl text-purple-600" />
               <h3 className="text-lg font-bold text-slate-900">Address Ledger</h3>
            </div>
            <button type="button" disabled={busy} onClick={() => router.push('/customerportal/profile')} className="bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs px-4 py-2.5 rounded-lg transition-colors flex items-center gap-2">
              <FiPlus size={16} /> Add Address
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {addresses === null && <p role="alert">Unable to load addresses.</p>}
            {addresses?.length === 0 && <p className="text-sm text-slate-400">No saved addresses.</p>}
            {addresses?.map((a) => (
              <div key={a.id} className={`bg-white rounded-xl p-5 border shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow ${a.isDefault ? 'border-purple-300 bg-purple-50/30' : 'border-slate-200'}`}>
                <div>
                  <div className="flex justify-between items-start gap-2 mb-3">
                    <div>
                      <p className="font-bold text-slate-900">{a.name}</p>
                      <p className="text-xs font-semibold text-slate-400 mt-0.5">{a.countryLabel}</p>
                    </div>
                    {a.isDefault && (
                      <span className="bg-purple-100 text-purple-700 text-[10px] font-black uppercase tracking-wide px-2 py-1 rounded-md flex items-center gap-1">
                        <FiStar /> Default
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 font-medium leading-relaxed">
                    {a.street}<br />{a.city}{a.state ? `, ${a.state}` : ''} {a.postal}<br />
                    <span className="text-slate-400 text-xs font-semibold block mt-2">📞 {a.phone}</span>
                  </p>
                </div>
                <div className="flex gap-4 mt-5 pt-4 border-t border-slate-100 text-sm font-bold">
                  {!a.isDefault && (
                    <button disabled={busy} onClick={()=>router.push('/customerportal/profile')} className="text-purple-600 hover:text-purple-700 transition-colors">
                      Set Default
                    </button>
                  )}
                  <button disabled={busy} onClick={() => handleDelete(a.id)} className="text-red-500 hover:text-red-600 ml-auto transition-colors flex items-center gap-1">
                    <FiTrash2 /> Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
  );

  // --- MAIN LAYOUT ---
  return (
    // FIX 1: Removed overflow-hidden and fixed heights from outer wrapper
    <div className="flex min-h-screen bg-[#F8F9FA] text-slate-800 font-sans antialiased selection:bg-purple-100 selection:text-purple-900">
      
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div 
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 lg:hidden"
        />
      )}
      
      {/* FIX 2: Added `sticky top-0 h-screen` to make sidebar lock in viewport when scrolled */}
      <aside 
        className={`lg:sticky top-0 h-screen z-40 flex flex-col bg-white border-r border-slate-200 transition-all duration-300 ease-in-out flex-shrink-0
          ${sidebarOpen ? 'fixed left-0 translate-x-0 w-64' : 'hidden lg:flex'} 
          ${isCollapsed ? 'lg:w-20' : 'lg:w-[260px]'}
        `}
      >
        {/* Sidebar Header */}
        <div className={`h-16 flex items-center border-b border-slate-100 px-4 flex-shrink-0 ${isCollapsed ? 'justify-center' : 'justify-between'}`}>
          {!isCollapsed && (
            <span className="font-extrabold text-lg tracking-tight">
              <span className="text-purple-600">Customer</span>Panel
            </span>
          )}
          <button 
            aria-label={isCollapsed ? "Expand account navigation" : "Collapse account navigation"}
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors hidden lg:flex items-center justify-center bg-slate-50 border border-slate-200"
          >
            <FiMenu size={20} />
          </button>
        </div>

        {/* Navigation Items */}
        <nav className="p-4 flex flex-col gap-3 flex-1 overflow-y-auto custom-scrollbar">
          {[
            { id: 'orders', label: 'My Orders', icon: <FiBox className="text-xl flex-shrink-0" /> },
            { id: 'wishlist', label: 'Wishlist', icon: <FiHeart className="text-xl flex-shrink-0" /> },
            { id: 'wallet', label: 'Wallet', icon: <FiCreditCard className="text-xl flex-shrink-0" /> },
            { id: 'profile', label: 'Profile', icon: <FiUser className="text-xl flex-shrink-0" /> }
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => {
                if (item.id !== activeTab) {
                  setTimelineAnimated(false);
                }
                setActiveTab(item.id);
                setSidebarOpen(false);
              }}
              aria-pressed={activeTab === item.id}
              aria-label={item.label}
              title={isCollapsed ? item.label : ''}
              className={`flex items-center gap-3 py-3 px-3 text-[15px] font-medium rounded-xl transition-all w-full text-left overflow-hidden ${
                activeTab === item.id 
                  ? 'bg-purple-50 text-purple-800 border border-purple-200 shadow-sm' 
                  : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
              } ${isCollapsed ? 'justify-center lg:px-0' : 'justify-start'}`}
            >
              {item.icon}
              <span className={`whitespace-nowrap transition-opacity duration-200 ${isCollapsed ? 'lg:hidden' : 'block'}`}>
                {item.label}
              </span>
            </button>
          ))}
        </nav>

        {/* Logout Button */}
        <div className="p-4 border-t border-slate-100 flex-shrink-0">
           <button
             disabled={busy}
             onClick={handleLogout}
             title={isCollapsed ? "Log Out" : ""}
             className={`flex items-center gap-3 py-2.5 px-3 text-[15px] font-medium rounded-xl transition-all w-full text-left overflow-hidden text-red-500 hover:bg-red-50 hover:text-red-700 ${isCollapsed ? 'justify-center lg:px-0' : 'justify-start'}`}
           >
             <FiLogOut className="text-xl flex-shrink-0" />
             <span className={`whitespace-nowrap transition-opacity duration-200 ${isCollapsed ? 'lg:hidden' : 'block'}`}>
               Log Out
             </span>
           </button>
        </div>
      </aside>

      {/* Main Content Area */}
      {/* FIX 3: Removed constrained height, allowing natural page scroll */}
      <div className="flex-1 flex flex-col min-w-0">
        
        {/* FIX 4: Top Navbar made sticky to stay at top of screen while scrolling */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 flex items-center justify-between px-4 sm:px-8 shadow-sm">
          <div className="flex items-center gap-4">
            <button 
              aria-label="Open account navigation" aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
              className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg lg:hidden transition-colors -ml-2"
            >
              <FiMenu size={24} />
            </button>
            {/* Show dynamic title based on active tab */}
            <h1 className="text-xl font-bold text-slate-800 capitalize">
              {activeTab === 'orders' ? 'My Orders' : activeTab}
            </h1>
          </div>

          <div className="flex items-center gap-5 relative">
            <button
              aria-label="Notifications" aria-expanded={showNotifications}
              onClick={() => setShowNotifications((prev) => !prev)}
              className="text-slate-400 hover:text-slate-600 transition-colors relative"
            >
              <FiBell size={20} />
              {notifications?.some(n => n.is_read === false) && <span className="absolute top-0 right-0 w-2 h-2 bg-red-500 rounded-full border border-white" />}
            </button>
            {showNotifications && (
              <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-72 bg-white rounded-xl border border-slate-200 shadow-lg z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100">
                  <p className="text-sm font-bold text-slate-900">Notifications</p>
                </div>
                <div className="max-h-72 overflow-y-auto custom-scrollbar">
                  {loading ? <p className="p-4 text-sm">Loading notifications...</p> : notifications === null ? <p className="p-4 text-sm">Notifications unavailable.</p> : notifications.length === 0 ? <p className="p-4 text-sm text-slate-400">No notifications</p> : notifications.map(n => (
                    <div key={n.id} className="px-4 py-3 border-b border-slate-100 text-sm"><p className="font-bold">{n.title}</p><p className="text-slate-500">{n.message}</p></div>
                  ))}
                </div>
              </div>
            )}
            <div
              onClick={() => router.push('/customerportal/profile')}
              className="w-8 h-8 rounded-full bg-purple-100 text-purple-700 flex items-center justify-center font-bold text-sm cursor-pointer hover:bg-purple-200 transition-colors"
            >
              {displayInitial}
            </div>
          </div>
        </header>

        {/* Dynamic Content */}
        <main className="flex-1 p-4 sm:p-8 max-w-5xl w-full mx-auto">
          {feedback && <p role={feedback.error ? 'alert' : 'status'} className={`mb-4 text-sm ${feedback.error ? 'text-red-600' : 'text-green-700'}`}>{feedback.message}</p>}
          {loading ? <p role="status">Loading your account...</p> : loadError ? <p role="alert" className="text-red-600">{loadError}</p> : <>
            {activeTab === 'orders' && <><Link href="/customerportal/orders" className="inline-block mb-4 text-purple-700 underline text-sm">Manage orders and cancellation requests</Link>{renderOrders()}</>}
            {activeTab === 'wishlist' && wishlistView}
            {activeTab === 'wallet' && <CustomerWallet />}
            {activeTab === 'profile' && profileView}
          </>}
        </main>

      </div>
    </div>
  );
}