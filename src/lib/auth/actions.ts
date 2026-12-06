'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { session } from './session';
import { codeSchema, emailSchema, factorSchema } from './validation';

export async function requestLink(value: string) {
  const email = emailSchema.safeParse(value);
  if (!email.success) return { error: 'Enter a valid email address.' };
  const client = await createClient();
  if (!client) return { error: 'Sign-in is not configured for this environment.' };
  const { error } = await client.auth.signInWithOtp({
    email: email.data,
    options: { shouldCreateUser: false },
  });
  if (error && error.status && error.status >= 500)
    return { error: 'Sign-in is temporarily unavailable. Try again.' };
  return { sent: true };
}

export async function beginAuthenticator() {
  const current = await session();
  if (current.state !== 'signed-in' || current.level === 'aal2')
    return { error: 'Restart sign-in to set up an authenticator.' };
  const { data: list, error } = await current.client.auth.mfa.listFactors();
  if (error || list.totp.length > 0) return { error: 'Use your existing authenticator.' };
  const { data, error: enrollError } = await current.client.auth.mfa.enroll({
    factorType: 'totp',
    issuer: 'GnosisLH',
    friendlyName: 'GnosisLH ' + crypto.randomUUID().slice(0, 8),
  });
  if (enrollError || !data || data.type !== 'totp')
    return { error: 'Authenticator setup failed. Please try again.' };
  return { id: data.id, secret: data.totp.secret };
}

export async function verifyAuthenticator(factor: string, value: string, purpose?: 'finance') {
  const id = factorSchema.safeParse(factor);
  const code = codeSchema.safeParse(value);
  if (!id.success || !code.success) return { error: 'Enter the six-digit code.' };
  const current = await session();
  if (current.state !== 'signed-in') return { error: 'Sign in again to verify.' };
  const { error } = await current.client.auth.mfa.challengeAndVerify({
    factorId: id.data,
    code: code.data,
  });
  if (error) return { error: 'The code could not be verified. Try the current code.' };
  redirect(purpose === 'finance' ? '/fees' : '/dashboard');
}

export async function signOut() {
  const client = await createClient();
  if (client) {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw new Error('Could not end this session');
  }
  redirect('/login');
}
