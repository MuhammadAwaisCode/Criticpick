'use client';
import CritipickImage from 'next/image';

import { useState, useRef, useEffect, useSyncExternalStore } from 'react';
import { Shirt, Brush, Headphones, BookOpen, House, Dumbbell, Puzzle, HeartPulse } from 'lucide-react';
import Link from 'next/link';
import { useUser } from '@/context/UserContext';
import ProductCard from '@/components/ProductCard';
import { fetchPublicStorefront, fetchOfficialStorefront } from '@/actions/storefrontActions';

const panel = 'min-w-0 rounded-lg border border-stone-200 bg-white p-3.5 sm:p-5';
const heading = 'text-base font-extrabold leading-tight tracking-tight text-stone-900 sm:text-xl';
const categoryUrl = name => '/products?category=' + encodeURIComponent(name);
const categories = [
  ['Fashion', Shirt], ['Beauty', Brush], ['Electronics', Headphones], ['Books', BookOpen],
  ['Home', House], ['Sports', Dumbbell], ['Kids', Puzzle], ['Health', HeartPulse],
];
const groups = [
  ['Beauty and Personal Care', 'Beauty'], ['Fashion and Accessories', 'Fashion'],
  ['Electronics', 'Electronics'], ['Home and Living', 'Home'],
];
const heroArt = [
  new URL('../../assets/images/square1.jfif', import.meta.url).href,
  new URL('../../assets/images/square3.jpg', import.meta.url).href,
];
const slides = [
  ['Discover', 'Beauty & Care', 'Browse Beauty', categoryUrl('Beauty')],
  ['Explore the', 'Marketplace', 'Browse products', '/products'],
];

function subscribeMotion(callback) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  motion.addEventListener('change', callback);
  return () => motion.removeEventListener('change', callback);
}

function motionAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function serverMotionAllowed() {
  return false;
}

function Hero() {
  const [index, setIndex] = useState(0);
  const allowsMotion = useSyncExternalStore(
    subscribeMotion, motionAllowed, serverMotionAllowed
  );
  const [rotation, setPlaying] = useState(null);
  const playing = rotation ?? allowsMotion;
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stop = () => setPlaying(false);
    motion.addEventListener('change', stop);
    return () => motion.removeEventListener('change', stop);
  }, []);
  useEffect(() => {
    if (!playing || hovered) return;
    const id = window.setInterval(() => setIndex(i => (i + 1) % slides.length), 4500);
    return () => window.clearInterval(id);
  }, [playing, hovered]);
  function select(i) {
    setPlaying(false);
    setIndex((i + slides.length) % slides.length);
  }
  const [intro, title, label, href] = slides[index];
  const control = 'inline-grid h-11 w-11 place-items-center rounded-full text-purple-950 hover:bg-white/70 focus-visible:outline-purple-800';
  return (
    <section id="marketplace-top" aria-label="Marketplace highlights" aria-roledescription="carousel"
      onFocusCapture={event => { if (!event.target.hasAttribute('data-rotation')) setPlaying(false); }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      className="border-b border-stone-200 bg-[#f8e9ed] text-stone-900">
      <div className="mx-auto grid max-w-screen-xl items-center sm:grid-cols-2">
        <div className="min-w-0 px-5 pt-5 sm:px-8 sm:py-5 lg:px-12">
          <div aria-live={playing ? 'off' : 'polite'}>
            <p className="mb-2 text-xs font-bold uppercase tracking-widest text-purple-800">Explore Criticpick</p>
            <h1 className="text-3xl font-black leading-none tracking-tight sm:text-4xl lg:text-5xl">
              {intro} <span className="block text-purple-900">{title}</span>
            </h1>
            <Link href={href} className="mt-4 inline-flex min-h-11 items-center rounded-full bg-purple-900 px-5 text-sm font-bold text-white hover:bg-purple-800">{label} →</Link>
          </div>
          <div className="flex flex-wrap items-center text-sm">
            <button type="button" className={control} aria-label="Previous slide" onClick={() => select(index - 1)}>‹</button>
            {slides.map((slide, i) => <button type="button" key={slide[1]} aria-label={'Show ' + slide[1]} aria-current={i === index ? 'true' : undefined}
              className={control} onClick={() => select(i)}><span className={i === index ? 'h-1.5 w-4 rounded bg-purple-900' : 'h-1.5 w-1.5 rounded-full bg-stone-500'} /></button>)}
            <button type="button" className={control} aria-label="Next slide" onClick={() => select(index + 1)}>›</button>
            <button type="button" data-rotation className={control} aria-label={playing ? 'Pause rotation' : 'Start rotation'}
              onClick={() => setPlaying(!playing)}>{playing ? <span aria-hidden="true" className="h-2 w-2 rounded-[1px] bg-current" /> : '▷'}</button>
          </div>
        </div>
        <CritipickImage width={1440} height={576} unoptimized loading="eager" src={heroArt[index]} alt="" className="h-32 w-full object-cover object-center sm:h-64 lg:h-72" decoding="async" />
      </div>
    </section>
  );
}

function ScrollableProductRow({ title, subtitle, seeAllHref, products }) {
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  function updateScrollState() {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }

  useEffect(() => {
    updateScrollState();
    const el = scrollRef.current;
    if (!el) return undefined;

    el.addEventListener('scroll', updateScrollState);
    window.addEventListener('resize', updateScrollState);
    return () => {
      el.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
    };
  }, [products]);

  function scroll(direction) {
    const el = scrollRef.current;
    if (!el) return;
    const amount = el.clientWidth * 0.85;
    el.scrollBy({ left: direction * amount, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  return (
    <div className={panel}>
      <div className="flex items-center justify-between mb-3 sm:mb-4 gap-2">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-black text-purple-900 truncate">{title}</h2>
          {subtitle && <p className="text-xs text-gray-500 truncate">{subtitle}</p>}
        </div>
        <Link href={seeAllHref} className="text-xs text-purple-600 font-bold hover:underline shrink-0">
          See all
        </Link>
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => scroll(-1)}
          disabled={!canScrollLeft}
          aria-label="Scroll left"
          className={`absolute -left-2 sm:-left-3 top-[45px] sm:top-[52px] -translate-y-1/2 z-10 bg-white hover:bg-purple-50 text-purple-700 rounded-full w-8 h-8 sm:w-9 sm:h-9 items-center justify-center shadow-lg transition ${
            canScrollLeft ? 'hidden sm:flex' : 'hidden'
          }`}
        >
          <i className="fas fa-chevron-left text-xs sm:text-sm" />
        </button>

        <div
          ref={scrollRef}
          className="flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide scroll-smooth snap-x snap-mandatory pb-1"
        >
          {products.map((product) => (
            <ProductCard key={product.id} product={product} compact />
          ))}
        </div>

        <button
          type="button"
          onClick={() => scroll(1)}
          disabled={!canScrollRight}
          aria-label="Scroll right"
          className={`absolute -right-2 sm:-right-3 top-[45px] sm:top-[52px] -translate-y-1/2 z-10 bg-white hover:bg-purple-50 text-purple-700 rounded-full w-8 h-8 sm:w-9 sm:h-9 items-center justify-center shadow-lg transition ${
            canScrollRight ? 'hidden sm:flex' : 'hidden'
          }`}
        >
          <i className="fas fa-chevron-right text-xs sm:text-sm" />
        </button>
      </div>
    </div>
  );
}

function EmptyState({ children }) {
  return <p className="mt-3 rounded-md bg-stone-50 px-4 py-5 text-sm text-stone-600">{children}</p>;
}

function Shelf({ title, products = [], href = '/products', message = 'No items to display yet.' }) {
  return products.length
    ? <ScrollableProductRow title={title} products={products} seeAllHref={href} />
    : <section className={panel}><h2 className={heading}>{title}</h2><EmptyState>{message}</EmptyState></section>;
}

const directoryStyles = {
  stores: ['grid-cols-2 sm:grid-cols-3', 'border-t-4 border-t-purple-200 p-3', 'fas fa-store'],
  brands: ['grid-cols-3 sm:grid-cols-4', 'grid min-h-16 place-content-center text-center', 'fas fa-tag'],
  creators: ['sm:grid-cols-3', 'flex items-center gap-3 p-3', 'far fa-user-circle'],
  articles: ['grid-cols-2 md:grid-cols-4', 'overflow-hidden', 'far fa-newspaper'],
};

function Directory({ title, kind, entries = [] }) {
  const [columns, layout, icon] = directoryStyles[kind];
  return (
    <section className={panel}>
      <h2 className={heading}>{title}</h2>
      {entries.length === 0 ? <EmptyState>{kind === 'articles' ? 'No articles to display yet.' : 'No featured listings to display yet.'}</EmptyState> : <ul className={'mt-3 grid gap-2 ' + columns}>
        {entries.map((item, i) => <li key={item?.id ?? i} className={'min-w-0 rounded-md border border-stone-200 ' + layout}>
          <div aria-hidden="true" className={kind === 'articles' ? 'grid aspect-[2/1] place-items-center bg-stone-100 text-stone-500'
            : kind === 'creators' ? 'grid h-11 w-11 shrink-0 place-items-center rounded-full bg-rose-50 text-purple-800' : 'text-purple-800'}>
            <i className={icon} />
          </div>
          <span className="block p-2 text-sm font-bold">{item.title}</span>
        </li>)}
      </ul>}
    </section>
  );
}

function Advertisement({ google = false, side = false, compact = false }) {
  const style = google ? 'border-dashed bg-white text-stone-700' : side
    ? 'bg-purple-950 text-white lg:min-h-44' : compact ? 'bg-stone-800 text-white' : 'bg-[#f5e4ea] text-purple-950';
  return (
    <aside className={'relative isolate flex min-h-16 min-w-0 flex-col justify-center overflow-hidden rounded-lg border border-stone-200 px-5 py-3 sm:px-7 ' + style}>
      {!google && <div aria-hidden="true" className="absolute -right-8 -z-10 h-40 w-40 rotate-12 rounded-3xl border-[14px] border-current opacity-10" />}
      <strong className="text-sm sm:text-base">{google ? 'Google Advertisement' : 'Criticpick Sponsored Advertisement'}</strong>
      <small>Reserved advertisement space</small>
    </aside>
  );
}

function Discovery({ products, loading, error }) {
  return (
    <section id="more-to-explore" className={panel} aria-busy={loading}>
      <h2 className={heading}>More to Explore</h2>
      {loading || error ? <div className="mt-3 flex items-center gap-3 rounded-md bg-stone-50 px-4 py-5">
              <i aria-hidden="true" className="fas fa-shopping-bag text-xl text-purple-800" />
              <p role={error ? 'alert' : 'status'} className="text-sm text-stone-700">{error || 'Loading the catalogue…'}</p></div>
        : products.length ? <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
          {products.map(product => <ProductCard key={product.id} product={product} />)}
        </div> : <EmptyState>No additional products to display.</EmptyState>}
    </section>
  );
}

export default function HomePage() {
  const [official, setOfficial] = useState({
    products: [],
    slug: null,
    loading: true,
    error: ''
  });

  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await fetchPublicStorefront();
        if (!active) return;
        if (!result?.success) { setError('Catalogue temporarily unavailable.'); return; }
        setProducts(result.products);
      } catch {
        if (active) setError('Catalogue temporarily unavailable.');
      } finally { if (active) setLoading(false); }
    }
    load();
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;

    async function loadOfficial() {
      try {
        const result = await fetchOfficialStorefront();

        if (!result?.success) {
          throw Error('Official catalogue unavailable');
        }

        if (active) setOfficial({
          products: result.products,
          slug: result.slug,
          loading: false,
          error: ''
        });
      } catch {
        if (active) setOfficial({
          products: [],
          slug: null,
          loading: false,
          error: 'Catalogue temporarily unavailable.'
        });
      }
    }

    loadOfficial();
    return () => { active = false; };
  }, []);

  const account = useUser();
  const isGuest = account.role === 'guest' && !account.user && !account.loading && !account.error;
  const featured = products.slice(0, 6);
  const shelves = groups.map(() => []);
  const discovery = [];
  for (const product of products.slice(featured.length)) {
    const group = groups.findIndex(([, category]) => category.toLowerCase() === product.category.toLowerCase());
    if (group >= 0 && shelves[group].length < 6) shelves[group].push(product);
    else discovery.push(product);
  }
  const catalogueMessage = loading ? 'Loading the catalogue?' : error || 'No products to display yet.';
  const pair = 'grid min-w-0 gap-3 lg:grid-cols-2';
  return (
    <div className="min-w-0 bg-stone-50 text-stone-900">
      <Hero />
      <div className="mx-auto max-w-screen-xl space-y-3 px-3 py-3 sm:space-y-4 sm:px-5">
        <Advertisement />
        <nav aria-label="Shop by category" className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={heading}>Shop by Category</h2>
            <Link href="/products" className="text-sm font-bold text-purple-800">All categories →</Link>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {categories.map(([name, Icon]) => <Link key={name} href={categoryUrl(name)}
              className="rounded-md bg-stone-50 p-2 text-center text-xs font-bold hover:bg-purple-100">
              <Icon aria-hidden="true" strokeWidth={1.75} className="mx-auto mb-1.5 h-5 w-5 text-purple-800" />{name}
            </Link>)}
          </div>
        </nav>
        <nav aria-label="Customer account" className="flex flex-wrap gap-x-5 gap-y-2 px-2 py-1 text-sm font-bold text-purple-900">
          {isGuest && <><Link href="/signin/customer">Sign in</Link><Link href="/signup/customer">Create account</Link></>}
          <Link href="/customerportal/wishlist">View wishlist</Link>
        </nav>
        <Shelf
          title="Criticpick Products"
          products={official.products}
          href={official.slug ? '/store/' + official.slug : '/products'}
          message={official.loading
            ? 'Loading the catalogue…'
            : official.error || 'No products to display yet.'}
        />
        {featured.length > 0 ? <Shelf title="Featured Products" products={featured} />
          : <section className={panel}><h2 className={heading}>Featured Products</h2>
            <div className="mt-3 flex items-center gap-3 rounded-md bg-stone-50 px-4 py-5">
              <i aria-hidden="true" className="fas fa-shopping-bag text-xl text-purple-800" />
              <p role={error ? 'alert' : 'status'} className="text-sm text-stone-700">
              {loading ? 'Loading the catalogue…' : error || 'No products have been published yet.'}
            </p></div></section>}
        <div className={pair}>
          {["Today's Deals", 'New Arrivals', 'Personalized Recommendations', 'Trending Products', 'Best Sellers', 'Recently Viewed Products']
            .map(title => <Shelf key={title} title={title} />)}
        </div>
        <div className={pair}>
          {groups.map(([title, category], i) => <Shelf key={category} title={title} products={shelves[i]} message={catalogueMessage} href={categoryUrl(category)} />)}
        </div>
        <div className="grid gap-3 lg:grid-cols-[3fr_1fr]"><Shelf title="Sponsored Products" /><Advertisement side /></div>
        <div className={pair}><Directory kind="stores" title="Featured Vendor Stores" /><Directory kind="brands" title="Featured Brands" /></div>
        <Directory kind="creators" title="Featured Creators" />
        <Advertisement compact />
        <Link href="/products" className="block rounded-lg bg-purple-900 px-5 py-3 font-bold text-white hover:underline">Continue browsing the marketplace →</Link>
        <Discovery products={discovery} loading={loading} error={error} />
        <Advertisement google />
        <Directory kind="articles" title="Latest Blogs and Buying Guides" />
        <nav aria-label="Marketplace footer navigation" className="flex flex-wrap justify-between gap-3 px-2 py-3 text-sm font-bold text-purple-900">
          <Link href="/blogs">Browse the blog</Link>
        </nav>
      </div>
    </div>
  );
}
