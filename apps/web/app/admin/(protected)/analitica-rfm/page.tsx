import {
  formatSignedCopCents,
  hasAdminPermission,
  parseWholeCopToCents,
  rfmClasses,
  rfmClassLabels,
} from "@mundonettech/core";
import { RfmAnalyticsError } from "@mundonettech/db";
import Link from "next/link";
import { z } from "zod";

import { SegmentBarChart } from "@/components/admin/charts/segment-bar-chart";
import {
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { single } from "@/lib/admin-search-params";
import { rfmAnalyticsService } from "@/lib/lifecycle";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Analítica RFM y LTV" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const rfmClassSchema = z.enum(rfmClasses).optional();
const minLtvCopSchema = z
  .string()
  .regex(/^[0-9]+$/)
  .optional();
const cursorSchema = z.string().max(500).optional();

const rfmToneByClass: Readonly<Record<(typeof rfmClasses)[number], AdminStatusTone>> = {
  PROSPECT: "neutral",
  CHAMPIONS: "success",
  LOYAL: "success",
  POTENTIAL: "info",
  NEW: "primary",
  NEEDS_ATTENTION: "warning",
  AT_RISK: "warning",
  HIBERNATING: "destructive",
};

export default async function RfmAnalyticsPage({
  searchParams,
}: PageProps<"/admin/analitica-rfm">) {
  const session = await requireAdminPage("finance:read");
  const canReadCrm = hasAdminPermission(session.profile.role, "crm:read");
  const raw = await searchParams;
  const rawRfmClass = single(raw.rfmClass) || undefined;
  const rawMinLtvCop = single(raw.minLtvCop)?.trim() || undefined;
  const rawCursor = single(raw.cursor) || undefined;

  const parsedRfmClass = rfmClassSchema.safeParse(rawRfmClass);
  const parsedMinLtvCop = minLtvCopSchema.safeParse(rawMinLtvCop);
  const parsedCursor = cursorSchema.safeParse(rawCursor);

  const validRfmClass = parsedRfmClass.success ? parsedRfmClass.data : undefined;
  const validMinLtvCop = parsedMinLtvCop.success ? parsedMinLtvCop.data : undefined;
  const validCursor = parsedCursor.success ? parsedCursor.data : undefined;
  const paramsValid = parsedRfmClass.success && parsedMinLtvCop.success && parsedCursor.success;

  const service = rfmAnalyticsService();
  const [summary, reportResult] = await Promise.all([
    service.summary(session.profile.id),
    paramsValid
      ? (async () => {
          try {
            const minNetLtvCents = validMinLtvCop
              ? BigInt(parseWholeCopToCents(validMinLtvCop))
              : undefined;
            const list = await service.list(session.profile.id, {
              ...(validCursor ? { cursor: validCursor } : {}),
              filter: {
                ...(validRfmClass ? { rfmClass: validRfmClass } : {}),
                ...(minNetLtvCents !== undefined ? { minNetLtvCents } : {}),
              },
            });
            return { ...list, invalid: false };
          } catch (error) {
            if (
              (error instanceof RfmAnalyticsError && error.code === "VALIDATION") ||
              error instanceof RangeError ||
              error instanceof TypeError
            ) {
              return { items: [], nextCursor: null, invalid: true };
            }
            throw error;
          }
        })()
      : Promise.resolve({ items: [], nextCursor: null, invalid: true }),
  ]);
  const invalidQuery = reportResult.invalid;
  const report = reportResult;

  const baseFilterParams = new URLSearchParams();
  if (validRfmClass) baseFilterParams.set("rfmClass", validRfmClass);
  if (validMinLtvCop) baseFilterParams.set("minLtvCop", validMinLtvCop);
  const firstPageHref = baseFilterParams.size
    ? `/admin/analitica-rfm?${baseFilterParams.toString()}`
    : "/admin/analitica-rfm";

  const nextParams = new URLSearchParams(baseFilterParams);
  if (report.nextCursor) nextParams.set("cursor", report.nextCursor);

  const hasActiveFilters =
    Boolean(validRfmClass) || Boolean(validMinLtvCop) || Boolean(rawCursor) || invalidQuery;

  const chartRows = summary.map((row) => ({
    key: row.rfmClass,
    label: rfmClassLabels[row.rfmClass],
    customers: row.customers,
    ltvNumber: Number(row.ltvCents) / 100,
    formattedLtv: formatSignedCopCents(row.ltvCents),
  }));

  const rfmColumns: AdminDataTableColumn[] = [
    { key: "customer", header: "Cliente", sortable: true, hideOnMobile: true },
    { key: "rfmClass", header: "Clase", sortable: true, hideOnMobile: true },
    { key: "scores", header: "R / F / M", align: "right", mono: true },
    { key: "recency", header: "Recencia", align: "right", mono: true, sortable: true },
    { key: "frequency", header: "Pedidos", align: "right", mono: true, sortable: true },
    { key: "ltv", header: "LTV neto", align: "right", mono: true, sortable: true },
    { key: "lastCapturedAt", header: "Última captura", sortable: true, hideOnMobile: true },
  ];

  const rfmRows: AdminDataTableRow[] = report.items.map((row) => {
    const classLabel = rfmClassLabels[row.rfmClass];
    const classTone = rfmToneByClass[row.rfmClass] ?? "neutral";
    const lastCapturedLabel = row.lastCapturedAt ? dateFormatter.format(row.lastCapturedAt) : "—";
    return {
      id: row.customerId,
      cells: {
        customer: row.customerEmail,
        rfmClass: <AdminStatusBadge tone={classTone} label={classLabel} />,
        scores: `${row.scores.recency} / ${row.scores.frequency} / ${row.scores.monetary}`,
        recency: row.recencyDays === null ? "Sin compra" : `${row.recencyDays} días`,
        frequency: row.frequency,
        ltv: <span className="font-semibold">{formatSignedCopCents(row.ltvCents)}</span>,
        lastCapturedAt: lastCapturedLabel,
      },
      sortValues: {
        customer: row.customerEmail,
        rfmClass: classLabel,
        recency: row.recencyDays ?? 999_999,
        frequency: row.frequency,
        ltv: Number(row.ltvCents),
        lastCapturedAt: row.lastCapturedAt ? row.lastCapturedAt.getTime() : 0,
      },
      mobileTitle: row.customerEmail,
      mobileSubtitle: `Última captura: ${lastCapturedLabel}`,
      mobileBadge: <AdminStatusBadge tone={classTone} label={classLabel} />,
    };
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Inteligencia de clientes"
        title="Analítica RFM y LTV"
        description="Recencia desde la primera captura de cada pedido, frecuencia de pedidos con recaudo y LTV neto de anulaciones y reembolsos completados. Los importes se calculan con precisión entera en centavos COP."
        links={
          <>
            <Link
              className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
              href="/admin/finanzas"
            >
              Abrir informe financiero
            </Link>
            {canReadCrm ? (
              <>
                <Link
                  className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
                  href="/admin/crm"
                >
                  Abrir consola CRM 360°
                </Link>
                <Link
                  className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
                  href="/admin/fidelizacion"
                >
                  Ver fidelización y referidos
                </Link>
                <Link
                  className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
                  href="/admin/segmentos"
                >
                  Administrar segmentos
                </Link>
                <Link
                  className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
                  href="/admin/lifecycle"
                >
                  Administrar recorridos de ciclo de vida
                </Link>
              </>
            ) : null}
          </>
        }
      />

      <section aria-labelledby="rfm-summary" className="space-y-5">
        <h2 id="rfm-summary" className="text-xl font-semibold tracking-tight">
          Distribución actual
        </h2>
        <SegmentBarChart rows={chartRows} />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {summary.map((row) => (
            <AdminKpiCard
              key={row.rfmClass}
              label={rfmClassLabels[row.rfmClass]}
              value={row.customers}
              tone={rfmToneByClass[row.rfmClass] ?? "neutral"}
              hint={
                <>
                  LTV {formatSignedCopCents(row.ltvCents)}
                  {BigInt(row.refundExcessCents) > 0n
                    ? ` · Exceso de reembolsos ${formatSignedCopCents(row.refundExcessCents)}`
                    : ""}
                </>
              }
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="rfm-customers" className="space-y-4">
        <h2 id="rfm-customers" className="text-xl font-semibold tracking-tight">
          Clientes por LTV
        </h2>
        <AdminFilterBar
          action="/admin/analitica-rfm"
          formKey={`${validRfmClass ?? ""}|${validMinLtvCop ?? ""}`}
          clearHref={hasActiveFilters ? "/admin/analitica-rfm" : undefined}
        >
          <div className="space-y-2">
            <Label htmlFor="rfm-class-filter">Clase RFM</Label>
            <Select
              id="rfm-class-filter"
              name="rfmClass"
              fullWidth={false}
              defaultValue={validRfmClass ?? ""}
            >
              <option value="">Todas</option>
              {rfmClasses.map((rfmClass) => (
                <option key={rfmClass} value={rfmClass}>
                  {rfmClassLabels[rfmClass]}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rfm-min-ltv">LTV mínimo en COP</Label>
            <Input
              id="rfm-min-ltv"
              name="minLtvCop"
              type="number"
              min={0}
              step={1}
              defaultValue={validMinLtvCop ?? ""}
              placeholder="Sin mínimo"
            />
          </div>
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
        </AdminFilterBar>
        {invalidQuery ? (
          <p role="alert" className="text-sm text-destructive">
            Los filtros o el cursor no son válidos.
          </p>
        ) : report.items.length === 0 ? (
          <AdminEmptyState>No hay clientes que coincidan con estos filtros.</AdminEmptyState>
        ) : (
          <AdminDataTable
            caption="Métricas RFM y valor de vida neto por cliente"
            ariaLabel="Tabla de analítica RFM y valor de vida por cliente"
            minWidthClass="min-w-[960px]"
            columns={rfmColumns}
            rows={rfmRows}
          />
        )}
        {rawCursor || report.nextCursor ? (
          <nav
            aria-label="Paginación de clientes RFM"
            className="flex flex-wrap items-center gap-3"
          >
            {rawCursor ? (
              <Button asChild variant="outline" size="sm">
                <Link href={firstPageHref}>Primera página</Link>
              </Button>
            ) : null}
            {report.nextCursor ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/admin/analitica-rfm?${nextParams.toString()}`}>Página siguiente</Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </section>
    </div>
  );
}
