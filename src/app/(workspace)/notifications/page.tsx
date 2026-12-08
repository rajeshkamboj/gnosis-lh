import Link from 'next/link';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { registry } from '@/lib/registry/data';
import { missingCommunications } from '@/lib/communications/data';
import { inboxSchema } from '@/lib/communications/model';
import { readNotification } from '@/lib/communications/actions';

export const metadata = { title: 'Notifications' };
const kinds: Record<string, string> = {
  holiday: 'Holiday',
  exam: 'Exam',
  birthday: 'Birthday',
  handoff: 'Manual handoff',
};

export default async function Notifications() {
  const { db, id } = await registry();
  const { data, error } = await db.rpc('communication_inbox', { p_tenant: id });
  const missing = missingCommunications(error);
  if (error && !missing) throw new Error('Notifications could not be loaded');
  const events = missing ? [] : inboxSchema.parse(data);
  return (
    <div className="space-y-4">
      <PageHeading
        title="Notifications"
        subtitle="Upcoming exams, holidays, birthdays, and your recent message handoffs."
      />
      {missing ? (
        <Card>Notifications will be available after the database update.</Card>
      ) : !events.length ? (
        <Card>No notifications in this period.</Card>
      ) : (
        <Card className="divide-y divide-border">
          {events.map((event) => {
            const [, id] = event.event_key.split(':');
            const path =
              event.kind === 'birthday'
                ? '/students/' + id
                : event.kind === 'exam'
                  ? '/exams/' + id
                  : event.kind === 'handoff'
                    ? '/communications/' + id
                    : '/calendar?day=' + event.day + '&month=' + event.day.slice(0, 7);
            return (
              <div
                key={event.event_key}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">
                    {kinds[event.kind] ?? event.kind} · {event.day}
                  </p>
                  <Link href={path} className="font-semibold text-primary">
                    {event.title}
                  </Link>
                </div>
                {event.read_at ? (
                  <span className="text-sm text-muted-foreground">Read</span>
                ) : (
                  <form action={readNotification}>
                    <input type="hidden" value={event.event_key} name="event" />
                    <Button variant="outline">Mark as read</Button>
                  </form>
                )}
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
