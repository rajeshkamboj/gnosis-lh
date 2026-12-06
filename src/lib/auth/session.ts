import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export const session = cache(async () => {
  const client = await createClient();
  if (!client) return { state: 'unconfigured' } as const;
  const { data, error } = await client.auth.getUser();
  if (error && error.status && error.status >= 500) return { state: 'unavailable' } as const;
  if (!data.user) return { state: 'anonymous' } as const;
  const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assurance.error) return { state: 'unavailable' } as const;
  return {
    state: 'signed-in',
    user: data.user,
    client,
    level: assurance.data.currentLevel,
  } as const;
});

export const requireWorkspace = cache(async () => {
  const current = await session();
  if (current.state === 'unavailable') throw new Error('Authentication unavailable');
  if (current.state !== 'signed-in') redirect('/login');
  if (current.level !== 'aal2') redirect('/account/security');

  const { data: member, error } = await current.client
    .from('institute_members')
    .select('role, institutes!inner(id, name, timezone, currency)')
    .eq('profile_id', current.user.id)
    .eq('status', 'active')
    .eq('role', 'administrator')
    .order('institute_id')
    .limit(1)
    .maybeSingle()
    .overrideTypes<
      {
        role: 'administrator';
        institutes: { id: string; name: string; timezone: string; currency: string };
      },
      { merge: false }
    >();
  if (error) throw new Error('Workspace membership unavailable');
  if (!member) redirect('/unauthorized');

  const { data: profile, error: profileError } = await current.client
    .from('profiles')
    .select('display_name')
    .eq('id', current.user.id)
    .maybeSingle();
  if (profileError) throw new Error('Workspace profile unavailable');

  return {
    institute: member.institutes,
    name: profile?.display_name || 'Administrator',
  };
});
