"use client";

import { ShieldBan } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  BlockIdentityForm,
  UnblockIdentityForm,
} from "@/components/admin/payment-operations-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useHydrated } from "@/lib/use-hydrated";

import {
  paymentsHref,
  type PaymentsQueryContext,
  type SerializedBlockedIdentity,
} from "./payments-presenters";

const numberFormatter = new Intl.NumberFormat("es-CO");

export function BlockedIdentitiesPanel({
  items,
  total,
  page,
  totalPages,
  canWrite,
  query,
}: {
  readonly items: readonly SerializedBlockedIdentity[];
  readonly total: number;
  readonly page: number;
  readonly totalPages: number;
  readonly canWrite: boolean;
  readonly query: PaymentsQueryContext;
}) {
  const hydrated = useHydrated();
  const [blockDrawerOpen, setBlockDrawerOpen] = useState(false);
  const hasBlockedFilters = query.bloqueosEstado !== "ALL";

  return (
    <>
      <AdminCard
        id="identidades-bloqueadas"
        headingId="blocked-identities"
        title="Identidades bloqueadas para COD"
        badge={<AdminStatusBadge label={numberFormatter.format(total)} tone="neutral" />}
        actions={
          canWrite ? (
            <Button
              type="button"
              size="sm"
              disabled={!hydrated}
              onClick={() => setBlockDrawerOpen(true)}
            >
              <ShieldBan className="mr-1.5 size-3.5" aria-hidden="true" />
              Bloquear identidad COD
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-4">
          <AdminFilterBar
            action="/admin/pagos"
            formKey={`blocked|${query.q}|${query.estado}|${query.page}|${query.bloqueosEstado}`}
            clearHref={
              hasBlockedFilters
                ? paymentsHref({
                    tab: "bloqueos",
                    q: query.q,
                    estado: query.estado,
                    page: query.page,
                    bloqueosEstado: "ALL",
                    bloqueosPagina: 1,
                  })
                : undefined
            }
            clearLabel="Limpiar"
          >
            <input type="hidden" name="tab" value="bloqueos" />
            {query.q ? <input type="hidden" name="q" value={query.q} /> : null}
            {query.estado !== "ALL" ? (
              <input type="hidden" name="estado" value={query.estado} />
            ) : null}
            {query.page > 1 ? <input type="hidden" name="page" value={String(query.page)} /> : null}
            <Select
              name="bloqueosEstado"
              defaultValue={query.bloqueosEstado}
              aria-label="Filtrar identidades bloqueadas"
              fullWidth={false}
            >
              <option value="ALL">Todos los bloqueos</option>
              <option value="ACTIVE">Solo bloqueos activos</option>
            </Select>
            <Button type="submit" variant="outline">
              Filtrar
            </Button>
          </AdminFilterBar>

          {items.length === 0 ? (
            <AdminEmptyState
              title="Sin identidades bloqueadas"
              description={
                hasBlockedFilters
                  ? "No hay identidades con bloqueos activos."
                  : "No hay identidades bloqueadas."
              }
            />
          ) : (
            <ul className="space-y-3">
              {items.map((identity) => (
                <li
                  key={identity.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-foreground">{identity.kindLabel}</h3>
                        <AdminStatusBadge
                          status={identity.active ? "BLOCKED" : "ARCHIVED"}
                          label={identity.active ? "Bloqueo activo" : "Bloqueo histórico"}
                          dot
                          className="shrink-0 whitespace-nowrap"
                        />
                      </div>
                      <p className="text-sm wrap-break-word text-muted-foreground">
                        {identity.reason}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {identity.expiresAtLabel} · El hash no se muestra.
                      </p>
                    </div>
                    {canWrite && identity.active ? (
                      <UnblockIdentityForm blockedIdentityId={identity.id} />
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {total > 0 ? (
            <nav
              aria-label="Paginación de identidades bloqueadas"
              className="flex flex-wrap items-center justify-between gap-3 pt-2"
            >
              <span className="text-sm text-muted-foreground">
                Página {page} de {totalPages} · {numberFormatter.format(total)}{" "}
                {total === 1 ? "identidad bloqueada" : "identidades bloqueadas"}
              </span>
              <div className="flex gap-2">
                {page > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={paymentsHref({
                        tab: "bloqueos",
                        q: query.q,
                        estado: query.estado,
                        page: query.page,
                        bloqueosEstado: query.bloqueosEstado,
                        bloqueosPagina: page - 1,
                      })}
                    >
                      Anterior
                    </Link>
                  </Button>
                ) : null}
                {page < totalPages ? (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={paymentsHref({
                        tab: "bloqueos",
                        q: query.q,
                        estado: query.estado,
                        page: query.page,
                        bloqueosEstado: query.bloqueosEstado,
                        bloqueosPagina: page + 1,
                      })}
                    >
                      Siguiente
                    </Link>
                  </Button>
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>
      </AdminCard>

      <AdminSlideOver
        open={blockDrawerOpen}
        onClose={() => setBlockDrawerOpen(false)}
        width="md"
        eyebrow="Seguridad contraentrega · COD"
        title="Bloquear identidad para COD"
        subtitle="El valor se almacena como huella criptográfica HMAC-SHA256 con auditoría y MFA reciente."
        testId="payment-drawer-block-identity"
      >
        <BlockIdentityForm />
      </AdminSlideOver>
    </>
  );
}
