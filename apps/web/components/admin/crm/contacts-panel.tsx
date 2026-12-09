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
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

import { contactColumns, crmHref } from "./crm-presenters";

export function CrmContactsPanel({
  query,
  filterValid,
  hasContactFilters,
  contactRows,
  rawCursor,
  nextCursor,
  firstPageHref,
}: {
  readonly query: {
    readonly q?: string | undefined;
    readonly status?: "ACTIVE" | "MERGED" | "ANONYMIZED" | undefined;
  };
  readonly filterValid: boolean;
  readonly hasContactFilters: boolean;
  readonly contactRows: readonly AdminDataTableRow[];
  readonly rawCursor?: string | undefined;
  readonly nextCursor: string | null;
  readonly firstPageHref: string;
}) {
  return (
    <AdminCard headingId="crm-search" title="Contactos">
      <div className="space-y-4">
        <AdminFilterBar
          action="/admin/crm"
          formKey={`${query.q ?? ""}|${query.status ?? "ACTIVE"}`}
          clearHref={hasContactFilters ? "/admin/crm" : undefined}
        >
          <div className="w-full space-y-2 sm:w-auto sm:min-w-64 sm:flex-1">
            <Label htmlFor="crm-q">Buscar</Label>
            <Input
              id="crm-q"
              name="q"
              defaultValue={query.q ?? ""}
              maxLength={320}
              placeholder="Nombre, organización, correo, teléfono o documento"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="crm-status">Estado</Label>
            <Select
              id="crm-status"
              name="status"
              fullWidth={false}
              defaultValue={query.status ?? "ACTIVE"}
            >
              <option value="ACTIVE">Activos</option>
              <option value="MERGED">Fusionados</option>
              <option value="ANONYMIZED">Anonimizados</option>
            </Select>
          </div>
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
        </AdminFilterBar>

        {!filterValid ? (
          <p role="alert" className="text-sm text-destructive">
            Los filtros o el cursor no son válidos.
          </p>
        ) : null}

        {filterValid && contactRows.length === 0 ? (
          <AdminEmptyState
            title="Sin contactos"
            description="No hay contactos para estos filtros."
          />
        ) : filterValid ? (
          <AdminDataTable
            caption="Listado de contactos CRM con PII enmascarada"
            ariaLabel="Tabla de contactos CRM"
            columns={contactColumns}
            rows={contactRows}
          />
        ) : null}

        {rawCursor || nextCursor ? (
          <nav
            aria-label="Paginación de contactos CRM"
            className="flex flex-wrap items-center gap-3"
          >
            {rawCursor ? (
              <Button asChild variant="outline" size="sm">
                <Link href={firstPageHref}>Primera página</Link>
              </Button>
            ) : null}
            {nextCursor ? (
              <Button asChild variant="outline" size="sm">
                <Link
                  href={crmHref({
                    ...(query.q ? { q: query.q } : {}),
                    ...(query.status ? { status: query.status } : {}),
                    cursor: nextCursor,
                  })}
                >
                  Página siguiente
                </Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </div>
    </AdminCard>
  );
}
