export function AccountPageLoading() {
  return (
    <div role="status" aria-live="polite" className="w-full animate-pulse space-y-6 py-2">
      <span className="sr-only">Cargando tu cuenta…</span>
      <div className="h-28 w-full rounded-[24px] bg-muted" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="h-24 rounded-[22px] bg-muted" />
        <div className="h-24 rounded-[22px] bg-muted" />
        <div className="h-24 rounded-[22px] bg-muted" />
        <div className="h-24 rounded-[22px] bg-muted" />
      </div>
      <div className="h-48 rounded-[24px] bg-muted" />
    </div>
  );
}
