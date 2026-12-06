import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthFrame } from '@/components/auth-frame';
import { AuthenticatorForm } from '@/components/authenticator-form';
import { Button } from '@/components/ui/button';
import { session } from '@/lib/auth/session';
import { signOut } from '@/lib/auth/actions';

export const metadata: Metadata = { title: 'Authenticator verification' };

export default async function SecurityPage({
  searchParams,
}: {
  searchParams: Promise<{ purpose?: string }>;
}) {
  const purpose = (await searchParams).purpose === 'finance' ? 'finance' : undefined;
  const current = await session();
  if (current.state !== 'signed-in') redirect('/login');
  if (current.level === 'aal2' && !purpose) redirect('/dashboard');
  const { data, error } = await current.client.auth.mfa.listFactors();
  return (
    <AuthFrame
      title="Authenticator verification"
      description={
        purpose
          ? 'Verify your authenticator again before making money corrections.'
          : 'Verify your authenticator before opening the workspace.'
      }
    >
      {error ? (
        <p role="alert">Authenticator details are unavailable. Refresh the page to retry.</p>
      ) : (
        <AuthenticatorForm factorId={data.totp[0]?.id} purpose={purpose} />
      )}
      <form action={signOut} className="mt-4">
        <Button type="submit" variant="outline">
          Sign out
        </Button>
      </form>
    </AuthFrame>
  );
}
