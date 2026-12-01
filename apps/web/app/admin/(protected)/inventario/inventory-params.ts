export type InventoryStatus = "DRAFT" | "ACTIVE" | "ARCHIVED";

export interface InventoryFilters {
  readonly q: string;
  readonly status: InventoryStatus | undefined;
  readonly page: number;
}

interface InventorySearchParams {
  readonly q?: unknown;
  readonly status?: unknown;
  readonly page?: unknown;
}

export function parseInventorySearchParams(raw: InventorySearchParams): InventoryFilters {
  const q =
    typeof raw.q === "string"
      ? raw.q
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 100)
      : "";
  const status =
    raw.status === "DRAFT" || raw.status === "ACTIVE" || raw.status === "ARCHIVED"
      ? raw.status
      : undefined;
  const rawPage = typeof raw.page === "string" && /^\d+$/.test(raw.page) ? raw.page : "1";
  const requestedPage = Number(rawPage);
  const page = Number.isSafeInteger(requestedPage)
    ? Math.min(10_000, Math.max(1, requestedPage))
    : 10_000;
  return { q, status, page };
}

export function inventoryPageHref(filters: InventoryFilters, page: number): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.status) params.set("status", filters.status);
  params.set("page", String(page));
  return `/admin/inventario?${params.toString()}`;
}
