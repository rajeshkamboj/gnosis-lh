import { list, purge, queue, remove, sync, verifyScope, watch } from './store.mjs';

const output = document.querySelector('#registers');
const status = document.querySelector('#status');
const labels = { present: 'Present', absent: 'Absent', leave: 'Leave', '': 'Unmarked' };
let rendered = '';
let running = false;
let notice = '';

function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function button(name, callback) {
  const el = element('button', name);
  el.type = 'button';
  el.addEventListener('click', async () => {
    el.disabled = true;
    try {
      await callback();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      el.disabled = false;
    }
  });
  return el;
}

function renderRegister(scope, entry) {
  const section = element('section', '', 'card');
  section.append(element('h2', entry.batch_name + ' · ' + entry.day));
  section.append(
    element('p', 'Expires ' + new Date(entry.expires).toLocaleString() + ' on this device.'),
  );
  const actions = element('div', '', 'actions');
  const discard = button(entry.draft ? 'Discard draft' : 'Remove download', async () => {
    if (entry.draft && !confirm('Discard these unsynced attendance changes?')) return;
    await remove(scope, entry.id, entry.expires, entry.draft?.key);
    await render();
  });
  if (entry.draft) {
    section.append(
      element(
        'p',
        entry.conflict || 'Queued on this device. Awaiting server confirmation.',
        entry.conflict ? 'conflict' : '',
      ),
    );
    const details = element('details');
    details.append(element('summary', 'Review proposed marks'));
    const changes = element('ul');
    for (const mark of entry.draft.marks) {
      const row = entry.roster.find((student) => student.student_id === mark.student_id);
      changes.append(
        element(
          'li',
          row.name + ' · ' + labels[row.status ?? ''] + ' → ' + labels[mark.status ?? ''],
        ),
      );
    }
    details.append(changes);
    section.append(details);
    if (entry.conflict) {
      const link = element('a', 'Open latest register online');
      link.href = '/attendance?' + new URLSearchParams({ batch: entry.batch_id, day: entry.day });
      actions.append(link);
    }
  } else {
    const form = element('form');
    const fields = element('fieldset');
    const legend = element('legend', 'Attendance marks');
    fields.append(legend);
    const controls = entry.roster.map((row) => {
      const label = element('label', row.name, 'mark');
      const select = element('select');
      for (const [value, title] of Object.entries(labels)) {
        const option = element('option', title);
        option.value = value;
        select.append(option);
      }
      select.value = row.status ?? '';
      label.append(select);
      fields.append(label);
      return { row, select };
    });
    const reason = element('input');
    reason.maxLength = 500;
    if (entry.revision) {
      const label = element('label', 'Reason for editing', 'reason');
      reason.required = true;
      label.append(reason);
      fields.append(label);
    }
    const save = element('button', 'Queue attendance', 'primary');
    form.append(fields, save);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        const marks = controls
          .filter(({ row, select }) => (row.status ?? '') !== select.value)
          .map(({ row, select }) => ({
            student_id: row.student_id,
            enrolment_id: row.enrolment_id,
            status: select.value || null,
          }));
        if (!marks.length || (entry.revision && !reason.value.trim())) {
          status.textContent =
            'Change at least one mark and enter a reason if you are editing saved attendance.';
          return;
        }
        save.disabled = true;
        await queue(scope, entry.id, entry.expires, marks, reason.value.trim());
        await render();
        if (navigator.onLine) void resume();
      } catch (error) {
        status.textContent = error.message;
        save.disabled = false;
      }
    });
    section.append(form);
  }
  actions.append(discard);
  section.append(actions);
  return section;
}

async function render() {
  const device = await list();
  const key = JSON.stringify([device.scope, device.mismatch, device.entries]);
  status.textContent = [
    navigator.onLine ? 'Connection available.' : 'Offline.',
    device.pending ? device.pending + ' pending draft(s).' : '',
    device.expired ? device.expired + ' unsynced draft(s) expired.' : '',
    notice,
  ]
    .filter(Boolean)
    .join(' ');
  if (key === rendered) return;
  rendered = key;
  output.replaceChildren();
  if (device.mismatch) {
    const card = element('section', '', 'card');
    card.append(
      element('p', 'Sign in to the original workspace and reopen this page to sync its drafts.'),
    );
    card.append(
      button('Discard previous session drafts', async () => {
        if (!confirm('Permanently discard the previous session’s unsynced drafts?')) return;
        await purge(true);
        await render();
      }),
    );
    output.append(card);
    return;
  }
  if (!device.entries.length)
    output.append(
      element(
        'p',
        'Download a register from workspace attendance while online to use it here.',
        'card',
      ),
    );
  for (const entry of device.entries) output.append(renderRegister(device.scope, entry));
  if (device.pending)
    output.append(
      button('Sync now', async () => {
        if (!navigator.onLine) {
          status.textContent = 'Reconnect to sync pending drafts.';
          return;
        }
        await resume();
      }),
    );
  if (device.enabled)
    output.append(
      button('Disable offline attendance on this device', async () => {
        if (!(await purge())) {
          if (!confirm('Discard pending drafts and disable offline attendance on this device?'))
            return;
          await purge(true);
        }
        await render();
      }),
    );
}

async function resume() {
  if (running || document.hidden || !navigator.onLine) return;
  running = true;
  try {
    const response = await fetch('/api/attendance/offline', {
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const { scope } = await response.json();
      await verifyScope(scope);
      const result = await sync(scope);
      notice =
        result === 'retry'
          ? 'Sync could not be confirmed. Your draft is still queued.'
          : result === 'auth'
            ? 'Sign in to the original workspace to sync.'
            : '';
    } else if (response.type === 'opaqueredirect' || [401, 403].includes(response.status)) {
      await verifyScope(null);
      notice = 'Sign in again to sync.';
    } else notice = 'Could not verify the current session. Drafts remain on this device.';
  } catch {
    notice = 'The server could not be reached. Drafts remain on this device.';
  } finally {
    running = false;
    await render();
  }
}

const show = () =>
  render().catch(() => {
    status.textContent = 'Offline storage is unavailable in this browser.';
  });
watch(show);
window.addEventListener('offline', show);
window.addEventListener('online', resume);
window.addEventListener('pageshow', () => {
  if (navigator.onLine) void resume();
  else void show();
});
document.addEventListener('visibilitychange', () => {
  void show();
  void resume();
});
window.setInterval(() => {
  void show();
  void resume();
}, 30_000);
if (navigator.onLine) void resume().catch(show);
else void show();
