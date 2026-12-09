'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { LogOut, WifiOff } from 'lucide-react';
import { signOut } from '@/lib/auth/actions';
import { Button } from '@/components/ui/button';

import {
  enable,
  inspect,
  maxRoster,
  prepare,
  purge,
  sync,
  verifyScope,
  watch,
  type Snapshot,
  type Status,
} from '../../../public/offline/v1/store.mjs';

import { useOnline } from './connection';

const Device = createContext<{ scope: string; status: Status | null; installed: boolean } | null>(
  null,
);

export function OfflineDevice({ scope, children }: { scope: string; children: ReactNode }) {
  const online = useOnline();
  const [status, setStatus] = useState<Status | null>(null);
  const [installed, setInstalled] = useState(false);
  const [syncIssue, setSyncIssue] = useState('');
  const busy = useRef(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let active = true;
    const ready = () => {
      if (active) setInstalled(Boolean(navigator.serviceWorker.controller));
    };
    ready();
    navigator.serviceWorker.addEventListener('controllerchange', ready);
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('controllerchange', ready);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      inspect(scope)
        .then((value) => {
          if (active) setStatus(value);
        })
        .catch(() => {});
    };
    async function resume() {
      if (!active || busy.current || !navigator.onLine || document.hidden) return;
      busy.current = true;
      try {
        const local = await inspect(scope);
        if (!local.enabled || !local.pending) return;
        const response = await fetch('/api/attendance/offline', {
          cache: 'no-store',
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
        });
        if (response.type === 'opaqueredirect' || [401, 403].includes(response.status)) {
          await verifyScope(null);
          if (active) setSyncIssue('Sign in to the original workspace to sync.');
          return;
        }
        if (!response.ok) throw new Error('Cannot verify workspace');
        const identity = await response.json();
        await verifyScope(identity.scope);
        if (identity.scope !== scope) return;
        const result = await sync(scope);
        if (active)
          setSyncIssue(
            result === 'auth'
              ? 'Sign in again to sync.'
              : result === 'retry'
                ? 'Sync could not be confirmed. It will retry while the app is open.'
                : '',
          );
      } catch {
        if (active)
          setSyncIssue('Sync is temporarily unavailable. The draft stays on this device.');
      } finally {
        busy.current = false;
        refresh();
      }
    }
    verifyScope(scope)
      .then(() => {
        refresh();
        void resume();
      })
      .catch(() => {});
    const stop = watch(() => {
      refresh();
      void resume();
    });
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    const timer = window.setInterval(() => {
      refresh();
      void resume();
    }, 30_000);
    return () => {
      active = false;
      stop();
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
      window.clearInterval(timer);
    };
  }, [scope]);

  return (
    <Device value={{ scope, status, installed }}>
      {(!online || Boolean(status?.pending) || Boolean(status?.expired)) && (
        <div
          className="flex flex-wrap items-center gap-2 border-b border-border bg-muted px-4 py-2 text-sm lg:ml-56"
          role="status"
        >
          {!online && (
            <>
              <WifiOff size={16} aria-hidden /> <strong>Offline.</strong>
            </>
          )}
          {status?.pending ? (
            <span>
              {status.pending} attendance draft(s){' '}
              {status.mismatch ? 'from another session' : 'on this device'}.
            </span>
          ) : null}
          {status?.expired ? <span>{status.expired} unsynced draft(s) expired.</span> : null}
          {syncIssue && <span>{syncIssue}</span>}
          <a className="font-semibold text-primary underline" href="/offline/v1/attendance.html">
            Offline attendance
          </a>
        </div>
      )}
      {children}
    </Device>
  );
}

export function OfflineRegister({ snapshot }: { snapshot: Snapshot }) {
  const device = useContext(Device);
  const online = useOnline();
  const [approved, setApproved] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  if (!device) return null;
  const { scope, status, installed } = device;
  async function download() {
    setPending(true);
    try {
      if (!status?.enabled && approved) await enable(scope);
      await prepare(scope, snapshot);
      setMessage('Register downloaded. It expires 24 hours after download.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not store this register.');
    } finally {
      setPending(false);
    }
  }
  return (
    <details
      open={status?.pending ? true : undefined}
      className="rounded-2xl border border-border bg-inset px-4"
    >
      <summary className="flex min-h-12 cursor-pointer items-center gap-2 font-semibold">
        Offline attendance
        {status?.pending ? (
          <span className="rounded-full bg-warning-surface px-2 py-1 text-xs text-warning-ink">
            {status.pending} pending
          </span>
        ) : null}
      </summary>
      <div className="space-y-2 pb-4">
        <p className="text-sm text-muted-foreground">
          Download on this approved device before going offline. Registers and drafts expire after
          24 hours.
        </p>
        {status && !status.enabled && !status.mismatch && (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={approved}
              onChange={(event) => setApproved(event.target.checked)}
            />
            This is a private device I approve for offline student names and marks.
          </label>
        )}
        {status?.mismatch && (
          <p className="text-sm">Resolve the previous session’s drafts in Offline attendance.</p>
        )}
        {snapshot.roster.length > maxRoster && (
          <p className="text-sm">Offline registers are limited to {maxRoster} students.</p>
        )}
        {!installed && (
          <p className="text-sm text-muted-foreground">
            The offline shell is preparing or is unavailable in this browser.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={
              !online ||
              !installed ||
              !status ||
              status.mismatch ||
              (!approved && !status.enabled) ||
              pending ||
              !snapshot.roster.length ||
              snapshot.roster.length > maxRoster
            }
            onClick={download}
          >
            Download this register
          </Button>
          <Button asChild variant="ghost">
            <a href="/offline/v1/attendance.html">Open offline attendance</a>
          </Button>
        </div>
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </div>
    </details>
  );
}

export function DeviceSignOut() {
  const [message, setMessage] = useState('');
  return (
    <form
      action={signOut}
      onSubmit={async (event) => {
        if (event.currentTarget.dataset.cleared === 'true') return;
        event.preventDefault();
        const form = event.currentTarget;
        try {
          if (!(await purge())) {
            if (!window.confirm('Discard pending offline attendance drafts and sign out?')) return;
            await purge(true);
          }
          form.dataset.cleared = 'true';
          form.requestSubmit();
        } catch {
          setMessage(
            'Offline storage could not be cleared. Clear this site’s local data in your browser before signing out.',
          );
        }
      }}
    >
      <button
        type="submit"
        className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-sm font-semibold hover:bg-muted"
      >
        <LogOut size={16} aria-hidden /> Sign out
      </button>
      {message && (
        <p role="alert" className="p-2 text-xs">
          {message}
        </p>
      )}
    </form>
  );
}
