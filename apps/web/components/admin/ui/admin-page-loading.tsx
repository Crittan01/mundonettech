export function AdminPageLoading() {
  return (
    <div className="space-y-6" role="status" aria-live="polite" aria-label="Cargando panel">
      <div className="mnt-admin-hero space-y-3 rounded-3xl border border-border/80 p-6">
        <div className="h-5 w-36 animate-pulse rounded-full bg-secondary" />
        <div className="h-9 w-72 max-w-full animate-pulse rounded-xl bg-secondary" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded-full bg-secondary/80" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="mnt-admin-surface h-28 animate-pulse rounded-2xl border border-border/80 bg-card" />
        <div className="mnt-admin-surface h-28 animate-pulse rounded-2xl border border-border/80 bg-card" />
        <div className="mnt-admin-surface h-28 animate-pulse rounded-2xl border border-border/80 bg-card" />
        <div className="mnt-admin-surface h-28 animate-pulse rounded-2xl border border-border/80 bg-card" />
      </div>
      <div className="mnt-admin-surface h-72 animate-pulse rounded-3xl border border-border/80 bg-card" />
    </div>
  );
}
