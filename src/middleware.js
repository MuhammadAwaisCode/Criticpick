import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';

import { storefrontMarket } from './lib/storefront-market.mjs';

const protectedRoutes = [
  ['/dashboard', '/signin/customer'],
  ['/affiliaterdashboard', '/signin/affiliater'],
  ['/vendoradmin', '/signin/vendor'],
  ['/vendor-application', '/signin/vendor'],
];

export async function middleware(request) {
  const market = storefrontMarket(request.headers.get('host'), process.env.STOREFRONT_MARKET_DOMAINS);
  if (market !== 'PK') {
    const headers = { 'Cache-Control': 'private, no-store', Vary: 'Host' };
    if (!market) return new NextResponse('Unknown storefront domain.', {status:421,headers});
    if (!['GET','HEAD'].includes(request.method)) return new NextResponse(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
    if (request.nextUrl.pathname === '/api/catalogue/product-image') return NextResponse.next();
    const seller=/^\/store\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(request.nextUrl.pathname);
    if (request.nextUrl.pathname !== '/' && (!seller||seller[1].length>100)) return new NextResponse(null,{status:404,headers});
    const destination=request.nextUrl.clone();
    destination.pathname='/regional-catalogue';
    destination.searchParams.delete('store');
    if(seller) destination.searchParams.set('store',seller[1]);
    return NextResponse.rewrite(destination,{headers});
  }
  let response = NextResponse.next({ request });
  const path = request.nextUrl.pathname;
  const protectedRoute = protectedRoutes.find(([prefix]) =>
    path === prefix || path.startsWith(`${prefix}/`)
  );

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          const previousCookies = response.cookies.getAll();
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          previousCookies.forEach((cookie) => response.cookies.set(cookie));
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  let user = null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error) user = data?.user;
  } catch {
    // Protected routes fail closed when the auth service is unavailable.
  }

  const vendorRoute = protectedRoute?.[1] === '/signin/vendor';
  if (protectedRoute && (!user?.id || (vendorRoute && !user.email_confirmed_at))) {
    const redirect = NextResponse.redirect(new URL(protectedRoute[1], request.url));
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
