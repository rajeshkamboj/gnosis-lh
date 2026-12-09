const formatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function workspaceDate(day: string) {
  return formatter.format(new Date(day + 'T00:00:00Z'));
}
