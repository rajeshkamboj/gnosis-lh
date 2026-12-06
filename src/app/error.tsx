'use client';

import { AuthFrame } from '@/components/auth-frame';
import { Button } from '@/components/ui/button';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <AuthFrame
      title="Workspace unavailable"
      description="The workspace could not load. Try again in a moment."
    >
      <Button onClick={reset}>Try again</Button>
    </AuthFrame>
  );
}
