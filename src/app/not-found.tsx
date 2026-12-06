import Link from 'next/link';
import { AuthFrame } from '@/components/auth-frame';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <AuthFrame title="Page not found" description="Check the address or return to the workspace.">
      <Button asChild>
        <Link href="/dashboard">Back to dashboard</Link>
      </Button>
    </AuthFrame>
  );
}
