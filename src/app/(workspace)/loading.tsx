export default function Loading() {
  return (
    <div className="space-y-4 p-6" role="status">
      <p className="text-sm text-muted-foreground">Loading workspace…</p>
      <div aria-hidden className="h-28 rounded-xl border border-border bg-card" />
      <div aria-hidden className="h-48 rounded-xl border border-border bg-card" />
    </div>
  );
}
