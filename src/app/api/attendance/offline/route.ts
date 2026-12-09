import { z } from 'zod';
import { requireWorkspace } from '@/lib/auth/session';
import { saveAttendance } from '@/lib/attendance/actions';
import { markSchema } from '@/lib/attendance/model';

const headers = { 'Cache-Control': 'private, no-store' };
const payload = z.object({
  scope: z.string().max(73),
  draft: z.object({
    key: z.uuid(),
    batch_id: z.uuid(),
    day: z.iso.date(),
    revision: z.number().int().nonnegative().max(999_999_999),
    roster_key: z.string().regex(/^[0-9a-f]{32}$/),
    reason: z.string().max(500),
    marks: z
      .array(
        z.object({
          student_id: z.uuid(),
          enrolment_id: z.uuid(),
          status: markSchema.nullable(),
        }),
      )
      .min(1)
      .max(100),
  }),
});

async function workspaceScope() {
  const { institute, userId } = await requireWorkspace();
  return userId + ':' + institute.id;
}

export async function GET() {
  return Response.json({ scope: await workspaceScope() }, { headers });
}

export async function POST(request: Request) {
  // Next can normalize its internal request URL to localhost behind the listener.
  const host = request.headers.get('host');
  const protocol =
    request.headers.get('x-forwarded-proto') === 'https' ? 'https:' : new URL(request.url).protocol;
  if (!host || request.headers.get('origin') !== protocol + '//' + host)
    return Response.json(
      { message: 'Use GnosisLH to submit attendance.' },
      { headers, status: 403 },
    );
  const scope = await workspaceScope();
  // Bound parsing even when a request does not provide a Content-Length header.
  const reader = request.body?.pipeThrough(new TextDecoderStream()).getReader();
  let body = '';
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      body += value;
      if (body.length > 20_000) {
        await reader.cancel();
        return Response.json(
          { message: 'This attendance draft is too large.' },
          { headers, status: 422 },
        );
      }
    }
  }
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return Response.json(
      { message: 'This attendance draft could not be read.' },
      { headers, status: 422 },
    );
  }
  const parsed = payload.safeParse(input);
  if (!parsed.success)
    return Response.json(
      { message: 'This attendance draft is invalid.' },
      { headers, status: 422 },
    );
  if (parsed.data.scope !== scope)
    return Response.json(
      { message: 'Sign in to the original workspace to sync.' },
      { headers, status: 403 },
    );
  const form = new FormData();
  for (const [key, value] of Object.entries(parsed.data.draft)) {
    form.set(key, key === 'marks' ? JSON.stringify(value) : String(value));
  }
  const result = await saveAttendance('save', {}, form);
  if (result.saved) return Response.json({ saved: true, revision: result.revision }, { headers });

  return Response.json(
    { message: result.error ?? 'The draft could not be confirmed.' },
    { headers, status: result.retry ? 503 : result.unauthorized ? 403 : 409 },
  );
}
