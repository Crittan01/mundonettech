import Link from "next/link";

import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { emailTopicLabels } from "@/lib/admin-presenters";

import {
  allowedEventStates,
  allowedTopics,
  commNumberFormatter,
  communicationsHref,
  emailEventColumns,
  emailEventStatusLabels,
} from "./communications-presenters";

export function EmailEventsPanel({
  q,
  estado,
  tema,
  hasFilters,
  eventRows,
  total,
  page,
  totalPages,
}: {
  readonly q: string;
  readonly estado: string;
  readonly tema: string;
  readonly hasFilters: boolean;
  readonly eventRows: readonly AdminDataTableRow[];
  readonly total: number;
  readonly page: number;
  readonly totalPages: number;
}) {
  return (
    <AdminCard headingId="email-events" title="Eventos recientes">
      <div className="space-y-4">
        <AdminFilterBar
          action="/admin/comunicaciones"
          formKey={`${q}|${estado}|${tema}`}
          clearHref={hasFilters ? "/admin/comunicaciones?tab=eventos" : undefined}
          clearLabel="Limpiar"
        >
          <input type="hidden" name="tab" value="eventos" />
          <div className="w-full min-w-0 flex-1 sm:w-auto sm:min-w-56">
            <label htmlFor="comm-q" className="sr-only">
              Buscar eventos de correo
            </label>
            <Input
              id="comm-q"
              name="q"
              defaultValue={q}
              maxLength={100}
              placeholder="Número de pedido, clave de plantilla o tema"
            />
          </div>
          <Select
            name="estado"
            defaultValue={estado}
            aria-label="Filtrar por estado de envío"
            fullWidth={false}
          >
            <option value="">Todos los estados</option>
            {allowedEventStates.map((st) => (
              <option key={st} value={st}>
                {emailEventStatusLabels[st]}
              </option>
            ))}
          </Select>
          <Select name="tema" defaultValue={tema} aria-label="Filtrar por tema" fullWidth={false}>
            <option value="">Todos los temas</option>
            {allowedTopics.map((tp) => (
              <option key={tp} value={tp}>
                {emailTopicLabels[tp]}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
        </AdminFilterBar>

        {eventRows.length === 0 ? (
          <AdminEmptyState
            description={
              hasFilters
                ? "No hay correos que coincidan con estos filtros."
                : "Aún no hay correos transaccionales registrados."
            }
          />
        ) : (
          <AdminDataTable
            caption="Eventos recientes de correo transaccional"
            ariaLabel="Tabla de eventos de correo transaccional"
            columns={emailEventColumns}
            rows={eventRows}
          />
        )}

        {total > 0 ? (
          <nav
            aria-label="Paginación de eventos de correo"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <span className="text-sm text-muted-foreground">
              Página {page} de {totalPages} · {commNumberFormatter.format(total)}{" "}
              {total === 1 ? "correo" : "correos"}
            </span>
            <div className="flex gap-2">
              {page > 1 ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={communicationsHref(q, estado, tema, page - 1)}>Anterior</Link>
                </Button>
              ) : null}
              {page < totalPages ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={communicationsHref(q, estado, tema, page + 1)}>Siguiente</Link>
                </Button>
              ) : null}
            </div>
          </nav>
        ) : null}
      </div>
    </AdminCard>
  );
}
