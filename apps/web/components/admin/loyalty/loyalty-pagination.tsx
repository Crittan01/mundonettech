import Link from "next/link";

import { Button } from "@/components/ui/button";

import { loyaltyHref, type LoyaltySection } from "./loyalty-presenters";

export function LoyaltyPagination({
  section,
  label,
  page,
  totalPages,
  total,
}: {
  readonly section: Exclude<LoyaltySection, "ALL">;
  readonly label: string;
  readonly page: number;
  readonly totalPages: number;
  readonly total: number;
}) {
  if (total === 0) return null;
  return (
    <nav
      aria-label={`Paginación de ${label}`}
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <span className="text-sm text-muted-foreground">
        Página {page} de {totalPages}
      </span>
      <div className="flex flex-wrap gap-2">
        {page > 1 ? (
          <Button asChild variant="outline" size="sm">
            <Link href={loyaltyHref(section, page - 1)}>Anterior</Link>
          </Button>
        ) : null}
        {page < totalPages ? (
          <Button asChild variant="outline" size="sm">
            <Link href={loyaltyHref(section, page + 1)}>Siguiente</Link>
          </Button>
        ) : null}
      </div>
    </nav>
  );
}
