import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthFrame } from '@/components/auth-frame';
import { LoginForm } from '@/components/login-form';
import { session } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Administrator sign-in' };

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ link?: string }>;
}) {
  const [current, params] = await Promise.all([session(), searchParams]);
  if (current.state === 'signed-in') redirect('/dashboard');
  return (
    <AuthFrame
      title="Administrator sign-in"
      description="Use the email address invited to Gnosis Learning Hub."
    >
      {params.link === 'invalid' && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          This sign-in link is invalid or expired. Request a new one below.
        </p>
      )}
      <LoginForm configured={current.state !== 'unconfigured'} />
    </AuthFrame>
  );
}
