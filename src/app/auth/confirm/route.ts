import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { invitationTypeSchema, tokenSchema } from '@/lib/auth/validation';

export async function GET(request: NextRequest) {
  const token = tokenSchema.safeParse(request.nextUrl.searchParams.get('token_hash'));
  const type = invitationTypeSchema.safeParse(request.nextUrl.searchParams.get('type'));
  const client = await createClient();
  if (token.success && type.success && client) {
    const { error } = await client.auth.verifyOtp({ token_hash: token.data, type: type.data });
    if (!error)
      return NextResponse.redirect(new URL('/dashboard', request.nextUrl), {
        headers: { 'Cache-Control': 'no-store' },
      });
  }
  return NextResponse.redirect(new URL('/login?link=invalid', request.nextUrl), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
