import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { invitationTypeSchema, tokenSchema } from '@/lib/auth/validation';
import { supabaseConfig } from '@/lib/supabase/env';

function redirectTo(path: '/dashboard' | '/login?link=invalid') {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: path, 'Cache-Control': 'private, no-store' },
  });
}

export async function GET(request: NextRequest) {
  const token = tokenSchema.safeParse(request.nextUrl.searchParams.get('token_hash'));
  const type = invitationTypeSchema.safeParse(request.nextUrl.searchParams.get('type'));
  const config = supabaseConfig();
  if (!token.success || !type.success || !config) return redirectTo('/login?link=invalid');

  const response = redirectTo('/dashboard');
  const client = createServerClient(config.url, config.key, {
    cookieOptions: config.cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values) {
        for (const { name, value, options } of values) response.cookies.set(name, value, options);
      },
    },
  });
  const { error } = await client.auth.verifyOtp({ token_hash: token.data, type: type.data });
  if (error) {
    console.warn('Auth confirmation failed', { code: error.code, status: error.status });
    return redirectTo('/login?link=invalid');
  }
  return response;
}
