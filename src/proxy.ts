import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { supabaseConfig } from '@/lib/supabase/env';

export async function proxy(request: NextRequest) {
  const started = performance.now();
  const config = supabaseConfig();
  let response = NextResponse.next({ request });
  if (config) {
    const client = createServerClient(config.url, config.key, {
      cookieOptions: config.cookieOptions,
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(values, headers) {
          for (const { name, value } of values) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of values) response.cookies.set(name, value, options);
          if (headers)
            new Headers(headers).forEach((value, key) => response.headers.set(key, value));
        },
      },
    });
    await client.auth.getClaims();
  }
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.append(
    'Server-Timing',
    'workspace_proxy;dur=' + (performance.now() - started).toFixed(1),
  );
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|manifest.webmanifest|sw\\.js|offline/v1/|icons/|favicon.ico|icon.svg|robots.txt).*)',
  ],
};
