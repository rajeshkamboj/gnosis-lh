import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthFrame } from '@/components/auth-frame';
import { Button } from '@/components/ui/button';
import { signOut } from '@/lib/auth/actions';
import { session } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Access unavailable' };

export default async function Unauthorized() {
  const current = await session();
  return (
    <AuthFrame
      title="Access unavailable"
      description="An active institute administrator membership is required. Contact the institute owner if you expected access."
    >
      {current.state === 'signed-in' ? (
        <form action={signOut}>
          <Button type="submit" variant="outline">
            Sign out
          </Button>
        </form>
      ) : (
        <Button asChild variant="outline">
          <Link href="/login">Back to sign-in</Link>
        </Button>
      )}
    </AuthFrame>
  );
}
