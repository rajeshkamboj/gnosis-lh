'use client';

import { useActionState, useRef, useSyncExternalStore } from 'react';

function subscribe(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

export function useOnline() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

export function useOnlineSubmission<T extends { error?: string; retry?: boolean }>(
  send: (previous: T, data: FormData) => Promise<T>,
  initial: T,
) {
  const submitted = useRef<FormData | null>(null);
  const [{ result }, action, pending] = useActionState<{ result: T }, FormData>(
    async ({ result: previous }, data) => {
      if (!navigator.onLine) {
        return { result: { ...previous, error: 'Reconnect to submit this transaction.' } };
      }
      // Keep an unconfirmed transaction in memory with its original key and payload.
      const exact = submitted.current ?? data;
      submitted.current = exact;
      try {
        const result = await send(previous, exact);
        if (!result.retry) submitted.current = null;
        return { result };
      } catch {
        return {
          result: {
            ...previous,
            retry: true,
            error: 'The result is unconfirmed. Retry the same transaction to recover its result.',
          },
        };
      }
    },
    { result: initial },
  );
  return [result, action, pending] as const;
}
