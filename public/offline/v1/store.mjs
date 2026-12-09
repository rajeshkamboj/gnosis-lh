const database = 'gnosis-offline-attendance';
const retention = 24 * 60 * 60 * 1000;
export const maxRoster = 100;
export const maxRegisters = 8;

function change(update, announce = true) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('device');
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error('Close other GnosisLH tabs and try again.'));
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('device', 'readwrite');
      const store = tx.objectStore('device');
      const read = store.get('attendance');
      let result;
      let failure;
      let changed = false;
      read.onsuccess = () => {
        try {
          const state = read.result ?? { scope: null, blocked: false, entries: {}, expired: 0 };
          const before = JSON.stringify(state);
          for (const [id, entry] of Object.entries(state.entries)) {
            if (entry.expires <= Date.now()) {
              if (entry.draft) state.expired++;
              delete state.entries[id];
            }
          }
          result = update(state);
          changed = JSON.stringify(state) !== before;
          if (changed) store.put(state, 'attendance');
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => {
        db.close();
        if (announce && changed && typeof BroadcastChannel !== 'undefined') {
          const channel = new BroadcastChannel(database);
          channel.postMessage('changed');
          channel.close();
        }
        resolve(result);
      };
      tx.onabort = () => {
        db.close();
        reject(failure ?? tx.error);
      };
    };
  });
}

function clear(state) {
  state.scope = null;
  state.blocked = false;
  state.entries = {};
  state.expired = 0;
}
function pending(state) {
  return Object.values(state.entries).filter((entry) => entry.draft).length;
}
function summary(state, scope = state.scope) {
  const allowed = Boolean(scope && state.scope === scope && !state.blocked);
  return {
    enabled: allowed,
    mismatch: state.blocked,
    pending: allowed || state.blocked ? pending(state) : 0,
    expired: allowed ? state.expired : 0,
  };
}

export function verifyScope(scope) {
  return change((state) => {
    if (state.scope && state.scope !== scope) {
      if (pending(state)) state.blocked = true;
      else clear(state);
    } else if (state.scope === scope) {
      state.blocked = false;
    }
    return summary(state, scope);
  });
}

export function enable(scope) {
  return change((state) => {
    if (state.scope && (state.scope !== scope || state.blocked))
      throw new Error('Resolve previous device drafts before enabling offline attendance.');
    state.scope = scope;
    return summary(state);
  });
}

export function inspect(scope) {
  return change((state) => summary(state, scope));
}

export function purge(confirmPending = false) {
  return change((state) => {
    if (pending(state) && !confirmPending) return false;
    clear(state);
    return true;
  });
}

function requireScope(state, scope) {
  if (!scope || scope !== state.scope || state.blocked)
    throw new Error('Offline attendance is unavailable for this account.');
}

export function prepare(scope, snapshot) {
  return change((state) => {
    requireScope(state, scope);
    const id = snapshot.batch_id + ':' + snapshot.day;
    if (snapshot.roster.length > maxRoster)
      throw new Error('This register exceeds the offline limit of 100 students.');
    if (state.entries[id]?.draft)
      throw new Error('Resolve the pending offline draft before refreshing this register.');
    if (!state.entries[id] && Object.keys(state.entries).length >= maxRegisters)
      throw new Error('Remove a downloaded register before adding another.');
    state.entries[id] = { ...snapshot, id, expires: Date.now() + retention };
  });
}

export function list(scope) {
  return change((state) => {
    const current = scope ?? state.scope;
    const status = summary(state, current);
    return {
      ...status,
      scope: status.enabled ? current : null,
      entries: status.enabled ? Object.values(state.entries) : [],
    };
  });
}

export function queue(scope, id, expires, marks, reason) {
  return change((state) => {
    requireScope(state, scope);
    const entry = state.entries[id];
    if (!entry || entry.expires !== expires || entry.draft)
      throw new Error('The downloaded register changed. Open it again to review.');
    entry.draft = {
      key: crypto.randomUUID(),
      day: entry.day,
      batch_id: entry.batch_id,
      revision: entry.revision,
      roster_key: entry.roster_key,
      marks,
      reason,
    };
  });
}

export function remove(scope, id, expires, draftKey) {
  return change((state) => {
    requireScope(state, scope);
    const entry = state.entries[id];
    if (entry?.expires === expires && entry.draft?.key === draftKey) delete state.entries[id];
  });
}

function conflict(scope, id, draftKey, message) {
  return change((state) => {
    const entry = state.entries[id];
    if (state.scope === scope && !state.blocked && entry?.draft?.key === draftKey)
      entry.conflict = message;
  });
}

export function watch(listener) {
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(database);
  if (channel) channel.onmessage = listener;
  return () => channel?.close();
}

export async function sync(scope) {
  const current = await list(scope);
  if (!current.scope) return 'disabled';
  for (const entry of current.entries) {
    if (!entry.draft || entry.conflict) continue;
    const latest = await list(scope);
    if (!latest.entries.some((row) => row.draft?.key === entry.draft.key && !row.conflict))
      continue;
    let response;
    try {
      response = await fetch('/api/attendance/offline', {
        method: 'POST',
        cache: 'no-store',
        redirect: 'manual',
        signal: AbortSignal.timeout(12000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, draft: entry.draft }),
      });
    } catch {
      return 'retry';
    }
    if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403)
      return 'auth';
    if (response.status === 409 || response.status === 422) {
      const { message } = await response.json();
      await conflict(scope, entry.id, entry.draft.key, message);
    } else if (response.ok && (await response.json()).saved === true) {
      await remove(scope, entry.id, entry.expires, entry.draft.key);
    } else return 'retry';
  }
  return 'done';
}
