import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';

const protectedRoutes = [
  ['/dashboard', '/signin/customer'],
  ['/affiliaterdashboard', '/signin/affiliater'],
  ['/vendoradmin', '/signin/vendor'],
];

export async function middleware(request) {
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

  if (protectedRoute && !user?.id) {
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
