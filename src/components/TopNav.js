'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { 
  BsCart, 
  BsSearch, 
  BsGeoAlt, 
  BsChevronDown, 
  BsChevronRight, 
  BsX, 
  BsBoxArrowRight, 
  BsPerson 
} from 'react-icons/bs';

import { createClient } from '@/lib/supabase/client';
import { useCart } from '@/context/CartContext';
import { useUser } from '@/context/UserContext';
import { accountDestination, signInDestination, catalogueDestination } from '@/lib/storefront-navigation';

const CATEGORIES = [
  'Arts & Crafts',
  'Beauty & Personal Care',
  'Health & Household',
  'Cosmetics',
  'Home & Kitchen',
];
const FASHION_SUBCATEGORIES = ['Boys Fashion', 'Girls Fashion', 'Women', "Men's"];

const LANGUAGES = [
  { code: 'EN', label: 'English - EN', flag: '🇬🇧' },
  { code: 'UR', label: 'Urdu - UR', flag: '🇵🇰' },
  { code: 'ES', label: 'Spanish - ES', flag: '🇪🇸' },
];

const SIGNIN_ROLES = [
  { label: 'The Vendor', href: '/signin/vendor' },
  { label: 'The Customer', href: '/signin/customer' },
  { label: 'The Affiliater', href: '/signin/affiliater' },
];

const LOCATION_KEY = 'criticpick.delivery-area.v1';
const LOCATION_TTL = 30 * 86400000;
const DEFAULT_LOCATION = 'Pakistan';

function validPlace(label) {
  if (typeof label !== 'string' || label.length > 100) return false;
  if (label === DEFAULT_LOCATION) return true;
  const parts = label.split(', ');
  return parts.length >= 2 && parts.length <= 3 && parts.every((part, index) =>
    (parts.length === 3 && index === 0 ? /^[\p{L}][\p{L}\p{M}\d .\u2019'-]{0,47}$/u : /^[\p{L}][\p{L}\p{M} .\u2019'-]{0,47}$/u).test(part) && part === part.trim());
}

function cachedPlace(raw, now) {
  try {
    const entry = JSON.parse(raw);
    if (validPlace(entry?.label) && Object.keys(entry).length === 2 && Number.isSafeInteger(entry.expires) &&
        entry.expires > now && entry.expires <= now + LOCATION_TTL) return entry.label;
  } catch { /* Invalid preferences fall back to the marketplace default. */ }
  return '';
}

export default function TopNav() {
  const { user, role } = useUser();
  const isAuthenticated = Boolean(user?.id);
  const userName = user?.email?.split('@')[0] || '';
  const accountHref = accountDestination(role, isAuthenticated);
  const { cartCount } = useCart();
  const [supabase] = useState(() => createClient());
  const router = useRouter();

  const [openDropdown, setOpenDropdown] = useState(null);
  const [isSubMenuOpen, setIsSubMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const selectedLanguage = 'EN';
  const [showSignInPopup, setShowSignInPopup] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const logoutPending = useRef(false);
  const [logoutError, setLogoutError] = useState('');
  
  // Hydration state check
  const [mounted, setMounted] = useState(false);

  const [location, setLocation] = useState(DEFAULT_LOCATION);
  const [locationDraft, setLocationDraft] = useState('');
  const [isLocOpen, setIsLocOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [locating, setLocating] = useState(false);
  const [ipDetails, setIpDetails] = useState(null);
  const ipRequest = useRef(null);
  const requestId = useRef(0);
  const locationTrigger = useRef(null);
  const locModalRef = useRef(null);
  const navRef = useRef(null);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(LOCATION_KEY);
      const label = cachedPlace(raw, Date.now());
      if (label) setLocation(label);
      else if (raw) localStorage.removeItem(LOCATION_KEY);
    } catch { /* Browsing preferences also work without storage. */ }
  }, []);

  useEffect(() => {
    setLocating(false);
    if (!isLocOpen) setFeedback('');
    return () => { requestId.current++; ipRequest.current?.abort(); };
  }, [isLocOpen]);

  function saveLocation(clear = false) {
    const label = clear ? DEFAULT_LOCATION : locationDraft.split(',').map(s => s.trim()).join(', ');
    if (!validPlace(label)) {
      setFeedback('Enter city, country or area, city, country.');
      return;
    }
    if (clear || ipDetails?.label !== label) setIpDetails(null);
    setLocation(label);
    setLocationDraft(label);
    try {
      if (clear) localStorage.removeItem(LOCATION_KEY);
      else localStorage.setItem(LOCATION_KEY, JSON.stringify({ label, expires: Date.now() + LOCATION_TTL }));
      setIsLocOpen(false);
      locationTrigger.current?.focus();
    } catch { setFeedback('Updated for this visit. Browser storage is unavailable.'); }
  }

  async function detectApproximateLocation() {
    if (process.env.NODE_ENV !== 'development' || locating || ipRequest.current) return;
    const controller = new AbortController();
    ipRequest.current = controller;
    const id = ++requestId.current;
    setLocating(true);
    setFeedback('Checking approximate location...');
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch('https://ipapi.co/json/', {
        signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
        cache: 'no-store', redirect: 'error',
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!data || data.error) throw new Error();
      const label = [data.city, data.country_name].join(', ');
      if (!validPlace(label) || typeof data.city !== 'string' || typeof data.country_name !== 'string') throw new Error();
      const details = [data.city, data.region, data.postal, data.country_name]
        .filter(value => typeof value === 'string' && value.length <= 100 && value.trim() && !/[\x00-\x1f]/.test(value));
      if (requestId.current !== id) return;
      setLocationDraft(label);
      setIpDetails({ label, address: details.join(', ') });
      setFeedback('Approximate IP match. Confirm the city before saving.');
    } catch {
      if (requestId.current === id) setFeedback('IP lookup unavailable. Retry or enter your location.');
    } finally {
      clearTimeout(timer);
      if (ipRequest.current === controller) ipRequest.current = null;
      if (requestId.current === id) setLocating(false);
    }
  }

  function detectLocation() {
    if (locating) return;
    if (!window.isSecureContext || !navigator.geolocation) {
      setFeedback('Location unavailable. Enter your city and country.');
      return;
    }
    setIpDetails(null);
    const id = ++requestId.current;
    setLocating(true);
    setFeedback('Finding your location...');
    function finish(message) {
      if (id !== requestId.current) return;
      setLocating(false);
      setFeedback(message);
    }
    try {
      navigator.geolocation.getCurrentPosition(pos => {
        const { latitude, longitude } = pos?.coords ?? {};
        if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
            !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
          finish('The browser returned an invalid position. Retry or enter your location.');
          return;
        }
        finish(`GPS position: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}. Enter your area and city to select a browsing location.`);
      }, error => finish(error.code === 1 ? 'Permission denied. Enter your location manually.' :
        error.code === 3 ? 'Location timed out. Retry or enter your location.' : 'Location service unavailable. Check connectivity or enter your location.'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
    } catch { finish('Location service unavailable. Enter your city and country.'); }
  }

  // Logout Handler Function
  async function handleLogout() {
    if (logoutPending.current) return;
    logoutPending.current = true;
    setLogoutError('');
    try {
      setIsLoggingOut(true);
      closeAll();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;

      router.replace(signInDestination(role));
      router.refresh();
    } catch (err) {
      setLogoutError('Unable to sign out. Please try again.');
    } finally {
      logoutPending.current = false;
      setIsLoggingOut(false);
    }
  }

  useEffect(() => {
    if (isAuthenticated) { setShowSignInPopup(false); return; }
    if (mounted) {
      let hasSeenPopup;
      try { hasSeenPopup = sessionStorage.getItem('hasSeenSignInPopup'); } catch { return; }
      
      if (!hasSeenPopup) {
        setShowSignInPopup(true);
        try { sessionStorage.setItem('hasSeenSignInPopup', 'true'); } catch { /* storage unavailable */ }
        
        const timer = setTimeout(() => {
          setShowSignInPopup(false);
        }, 20000);
        
        return () => clearTimeout(timer);
      }
    }
  }, [isAuthenticated, mounted]);

  useEffect(() => {
    if (openDropdown === 'account') {
      setShowSignInPopup(false);
    }
  }, [openDropdown]);

  const toggleDropdown = (key) => {
    setOpenDropdown((prev) => (prev === key ? null : key));
    setIsSubMenuOpen(false);
    setIsLocOpen(false);
  };

  const closeAll = () => {
    setOpenDropdown(null);
    setIsSubMenuOpen(false);
    setShowSignInPopup(false);
    setIsLocOpen(false);
  };

  useEffect(() => {
    function handleClickOutside(event) {
      if (locModalRef.current && !locModalRef.current.contains(event.target)) setIsLocOpen(false);
      if (navRef.current && !navRef.current.contains(event.target)) {
        closeAll();
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    function handleEscape(event) {
      if (event.key !== 'Escape') return;
      if (locModalRef.current?.contains(document.activeElement)) locationTrigger.current?.focus();
      closeAll();
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, []);

  function handleSearchSubmit(event) {
    event.preventDefault();
    closeAll();
    router.push(catalogueDestination(searchQuery, selectedCategory));
  }

  function handleCategoryPick(category) {
    setSelectedCategory(category);
    closeAll();
    router.push(catalogueDestination(searchQuery, category));
  }

  return (
    <nav
      ref={navRef}
      className="bg-slate-900 text-white p-2 flex flex-wrap md:flex-nowrap items-center gap-2 sm:gap-4 sticky top-0 z-50"
    >
      {/* Logo */}
      <Link
        href="/"
        className="flex items-center px-1.5 sm:px-2 border border-transparent hover:border-white p-1 cursor-pointer shrink-0"
        onClick={closeAll}
      >
        <img src="/logo.png" alt="" width="32" height="32" className="mr-1.5 h-7 w-7 object-contain sm:h-8 sm:w-8" />
        <span className="text-lg sm:text-xl font-bold italic">Criticpick</span>
      </Link>

      {/* Live Location Widget */}
      <div className="inline-block md:relative" ref={locModalRef}>
        {/* Trigger Button */}
        <button
          type="button"
          ref={locationTrigger}
          aria-controls={isLocOpen ? "delivery-location-panel" : undefined}
          aria-expanded={isLocOpen}
          onClick={() => { setOpenDropdown(null); setShowSignInPopup(false); setFeedback(''); setLocationDraft(location); setIsLocOpen(!isLocOpen); }}
          className="flex items-center gap-1.5 border border-gray-400 rounded px-2.5 py-1 text-white hover:bg-white/10 transition"
        >
          <BsGeoAlt className="text-white text-sm shrink-0" />
          <div className="flex flex-col text-left">
            <span className="text-[10px] leading-tight text-gray-300">Deliver to</span>
            <span className="text-xs font-bold leading-tight truncate max-w-[130px]">
              {location.split(', ').slice(0, -1).join(', ') || location}
            </span>
          </div>
        </button>

        {/* Live Location Dropdown Modal */}
        {isLocOpen && (
          <div id="delivery-location-panel" role="region" aria-labelledby="delivery-location-title" className="absolute top-full inset-x-2 md:inset-x-auto md:left-0 mt-2 md:w-72 max-h-[65dvh] overflow-y-auto bg-white rounded-lg shadow-2xl border border-gray-200 p-4 z-50 text-black">
            <div className="flex justify-between items-center mb-3">
              <h3 id="delivery-location-title" className="text-xs font-bold text-gray-800">Select your live location</h3>
              <button 
                type="button"
                aria-label="Close location selector" onClick={() => { setIsLocOpen(false); locationTrigger.current?.focus(); }} 
                className="text-gray-400 hover:text-gray-600"
              >
                <BsX className="text-xl" />
              </button>
            </div>

            <p className="text-xs text-gray-500 mb-2">Browsing preference only. Delivery coverage is confirmed at checkout.</p>
            <p className="mb-2 text-xs text-gray-600">If you choose precise location, your browser may consult its location provider. Coordinates appear here only. Street address lookup and map preview are unavailable. The place name you confirm is remembered for 30 days.</p>
            <button type="button" onClick={detectLocation} disabled={locating} className="mb-3 w-full rounded border border-purple-300 p-2 text-sm text-purple-800 disabled:opacity-50">Use Precise Location</button>
            {process.env.NODE_ENV === 'development' && (
              <div className="mb-3 text-xs">
                <p>ipapi.co will receive your IP address and may retain it in its logs. GPS coordinates are never included in this lookup.</p>
                <button type="button" disabled={locating} onClick={detectApproximateLocation} className="mt-1 rounded border px-3 py-2">Use approximate IP location</button>
              </div>
            )}
            {validPlace(locationDraft) && <p className="mb-2 break-words text-xs text-gray-700">
              {ipDetails?.label === locationDraft ? 'Approximate IP location' : 'Place'}: {ipDetails?.label === locationDraft ? ipDetails.address : locationDraft}
            </p>}
            <form onSubmit={event => { event.preventDefault(); if (!locating) saveLocation(); }}>
              <label htmlFor="delivery-place" className="text-xs font-semibold">City and country (optional area first)</label>
              <input id="delivery-place" disabled={locating} placeholder="Lahore, Pakistan" value={locationDraft} maxLength={100} onChange={e => { setIpDetails(null); setLocationDraft(e.target.value); }} className="w-full border rounded p-2 text-sm mb-3" />
              <button type="submit" disabled={locating || !locationDraft.trim()} className="w-full bg-[#8b5cf6] hover:bg-[#7c3aed] disabled:opacity-50 text-white font-semibold text-xs py-2 px-3 rounded">Use this region</button>
            </form>
            <button type="button" disabled={locating} onClick={() => saveLocation(true)} className="mt-2 text-xs text-purple-800">Reset to Pakistan</button>
            <p role="status" className="mt-1 text-xs text-gray-700">{feedback}</p>
          </div>
        )}
      </div>

      {/* Search bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="order-3 md:order-none w-full md:flex-grow flex h-10 min-w-0"
      >
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => toggleDropdown('category')}
            className="bg-gray-200 hover:bg-gray-300 transition text-gray-700 text-sm h-full px-3 rounded-l border-r border-gray-300 flex items-center gap-1 cursor-pointer"
            aria-haspopup="true"
            aria-expanded={openDropdown === 'category'}
          >
            {selectedCategory}
            <BsChevronDown className="text-xs" />
          </button>

          {openDropdown === 'category' && (
            <ul className="absolute top-full left-0 bg-white text-black py-2 w-56 max-w-[calc(100vw-1.5rem)] shadow-2xl z-[100] border-t-2 border-purple-600">
              <li
                className="px-4 py-2 hover:bg-purple-100 cursor-pointer text-sm"
                onClick={() => handleCategoryPick('All')}
              >
                All Categories
              </li>
              {CATEGORIES.map((category) => (
                <li
                  key={category}
                  className="px-4 py-2 hover:bg-purple-100 cursor-pointer text-sm"
                  onClick={() => handleCategoryPick(category)}
                >
                  {category}
                </li>
              ))}

              <li
                className="px-4 py-2 hover:bg-purple-100 cursor-pointer relative flex justify-between items-center font-bold text-sm"
                onMouseEnter={() => setIsSubMenuOpen(true)}
                onMouseLeave={() => setIsSubMenuOpen(false)}
              >
                <span
                  onClick={(event) => {
                    event.stopPropagation();
                    setIsSubMenuOpen((prev) => !prev);
                  }}
                >
                  Category
                </span>
                <BsChevronRight className="text-xs" />

                {isSubMenuOpen && (
                  <ul className="absolute left-full top-0 bg-white w-40 shadow-xl border-l border-purple-200 py-2">
                    {FASHION_SUBCATEGORIES.map((sub) => (
                      <li
                        key={sub}
                        className="px-4 py-2 hover:bg-purple-100 text-xs font-normal"
                        onClick={() => handleCategoryPick(sub)}
                      >
                        {sub}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            </ul>
          )}
        </div>

        <input
          type="text"
          value={searchQuery}
          maxLength={120}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="flex-grow px-3 text-black outline-none focus:ring-2 focus:ring-purple-500 min-w-0"
          placeholder="Search Criticpick"
          aria-label="Search Criticpick"
        />
        <button
          type="submit"
          className="bg-purple-600 hover:bg-purple-700 text-white px-4 rounded-r transition shrink-0 cursor-pointer flex items-center justify-center"
          aria-label="Submit search"
        >
          <BsSearch className="text-[16px]" />
        </button>
      </form>

      {/* Language / Account / Logout / Cart */}
      <div className="order-2 md:order-none flex items-center gap-2 sm:gap-4 shrink-0 ml-auto md:ml-0">
        <div className="relative hidden lg:block">
          <button
            type="button"
            onClick={() => toggleDropdown('lang')}
            className="text-sm font-bold flex items-center gap-1 uppercase border border-transparent hover:border-white p-2 cursor-pointer"
            aria-haspopup="true"
            aria-expanded={openDropdown === 'lang'}
          >
            <span aria-hidden="true">{LANGUAGES.find(lang => lang.code === selectedLanguage)?.flag}</span>
            {selectedLanguage}
            <BsChevronDown className="text-xs" />
          </button>

          {openDropdown === 'lang' && (
            <div className="absolute top-full right-0 bg-white text-black py-2 w-40 shadow-xl z-[100] mt-1">
              {LANGUAGES.map((lang) => (
                <button
                  type="button"
                  key={lang.code}
                  disabled={lang.code !== 'EN'}
                  onClick={() => {
                    setOpenDropdown(null);
                  }}
                  className="w-full text-left block px-4 py-1 hover:bg-purple-100 text-xs cursor-pointer"
                >
                  {lang.label}{lang.code !== 'EN' ? ' (unavailable)' : ''}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Account Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleDropdown('account')}
            className="border border-transparent hover:border-white p-1 cursor-pointer text-left"
            aria-haspopup="true"
            aria-expanded={openDropdown === 'account'}
          >
            <span className="hidden sm:block text-xs text-gray-400">
              {isAuthenticated ? `Hello, ${userName || 'User'}` : 'Hello, sign in'}
            </span>
            <span className="text-xs sm:text-sm font-bold flex items-center gap-1 whitespace-nowrap">
              <span className="hidden sm:inline">Account &amp; Lists</span>
              <span className="sm:hidden">Account</span>
              <BsChevronDown className="text-gray-400 text-xs" />
            </span>
          </button>

          {/* Account Dropdown */}
          {openDropdown === 'account' && (
            <div className="absolute top-full right-0 bg-white text-black p-4 w-60 max-w-[calc(100vw-1.5rem)] shadow-2xl z-[100] mt-1 border-t-4 border-purple-600 rounded-b">
              {isAuthenticated ? (
                <div>
                  <p className="font-bold text-sm mb-3 border-b pb-1 text-purple-900">Your Account</p>
                  <div className="space-y-2">
                    <Link
                      href={accountHref}
                      onClick={closeAll}
                      className="flex items-center gap-2 text-xs text-gray-700 hover:text-purple-700 transition"
                    >
                      <BsPerson className="text-sm" /> Profile &amp; Orders
                    </Link>
                    
                    <button
                      type="button"
                      onClick={handleLogout}
                      disabled={isLoggingOut}
                      className="w-full text-left flex items-center gap-2 text-xs text-red-600 hover:text-red-800 transition font-semibold pt-2 border-t border-gray-100 cursor-pointer disabled:opacity-50"
                    >
                      <BsBoxArrowRight className="text-sm" />
                      {isLoggingOut ? 'Logging out...' : 'Sign Out'}
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <p className="font-bold text-sm mb-3 border-b pb-1">Choose Role to Login</p>
                  <div className="space-y-2">
                    {SIGNIN_ROLES.map((role) => (
                      <Link
                        key={role.href}
                        href={role.href}
                        onClick={closeAll}
                        className="flex items-center gap-2 text-xs text-gray-700 hover:text-purple-700 transition"
                      >
                        <BsChevronRight className="text-[10px]" /> {role.label}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Auto-Appearing Sign In Popup for Unauthenticated Users */}
          {showSignInPopup && !isAuthenticated && (
            <div className="absolute top-full right-0 bg-white text-black p-4 w-[240px] shadow-[0_4px_12px_rgba(0,0,0,0.15)] rounded-md z-[110] mt-2 border border-gray-200 transition-opacity duration-300">
              <div className="absolute -top-[9px] right-6 w-0 h-0 border-l-[9px] border-l-transparent border-r-[9px] border-r-transparent border-b-[9px] border-b-gray-200">
                <div className="absolute -top-[8px] -left-[8px] w-0 h-0 border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-b-[8px] border-b-white"></div>
              </div>
              
              <button 
                onClick={(e) => { e.stopPropagation(); setShowSignInPopup(false); }}
                className="absolute top-1 right-2 text-gray-400 hover:text-black cursor-pointer p-1 rounded-sm focus:outline-none"
                aria-label="Close popup"
              >
                <BsX className="text-lg" />
              </button>

              <div className="flex flex-col items-center mt-3">
                <Link
                  href="/signin/customer"
                  onClick={() => setShowSignInPopup(false)}
                  className="w-full bg-gradient-to-b from-[#f7dfa5] to-[#f0c14b] hover:from-[#f5d78e] hover:to-[#eeb222] border border-[#a88734] text-black text-center py-1.5 rounded text-sm font-bold shadow-sm"
                >
                  Sign in
                </Link>
                <p className="text-[11px] mt-2 text-gray-700 font-medium">
                  New customer?{' '}
                  <Link 
                    href="/signup/customer"
                    onClick={() => setShowSignInPopup(false)}
                    className="text-blue-600 hover:text-orange-600 hover:underline"
                  >
                    Start here.
                  </Link>
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Standalone Nav Logout / Sign In Button */}
        {isAuthenticated ? (
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="text-sm font-bold border border-transparent hover:border-white p-2 cursor-pointer disabled:opacity-50"
          >
            {isLoggingOut ? 'Logging out...' : 'Logout'}
          </button>
        ) : (
          <Link
            href="/signin/customer"
            onClick={closeAll}
            className="text-sm font-bold border border-transparent hover:border-white p-2"
          >
            Sign In
          </Link>
        )}

        {/* Cart Link with Hydrated Badge Count */}
        <Link
          href="/cart"
          onClick={closeAll}
          className="relative flex items-center border border-transparent hover:border-white p-2 cursor-pointer"
        >
          <span className="relative">
            <BsCart className="text-xl" />
            {mounted && cartCount > 0 && (
              <span className="absolute -top-2 -right-2.5 bg-purple-600 text-white text-[10px] rounded-full h-4 min-w-[1rem] px-1 flex items-center justify-center font-bold">
                {cartCount}
              </span>
            )}
          </span>
          <span className="ml-2 font-bold uppercase tracking-tight hidden sm:inline">Cart</span>
        </Link>
      </div>
      {logoutError && <p role="alert" className="text-xs text-red-200">{logoutError}</p>}
    </nav>
  );
}