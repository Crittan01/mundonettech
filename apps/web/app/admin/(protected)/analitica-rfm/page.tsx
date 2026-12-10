import {
  formatSignedCopCents,
  parseWholeCopToCents,
  rfmClasses,
  rfmClassLabels,
} from "@mundonettech/core";
import { RfmAnalyticsError } from "@mundonettech/db";
import { AlertTriangle, Crown, DollarSign, Users } from "lucide-react";
import { z } from "zod";

import { SegmentBarChart } from "@/components/admin/charts/segment-bar-chart";
import {
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminPagination,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { StrictIntegerInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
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
const numberFormatter = new Intl.NumberFormat("es-CO");
const copFormatter = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const minSignedBigInt = -9_223_372_036_854_775_808n;
const maxSignedBigInt = 9_223_372_036_854_775_807n;

function formatSummaryCopCents(value: string): string {
  const cents = BigInt(value);
  if (cents >= minSignedBigInt && cents <= maxSignedBigInt) {
    return formatSignedCopCents(cents);
  }
  const negative = cents < 0n;
  const absCents = negative ? -cents : cents;
  const wholePesos = (absCents + 50n) / 100n;
  const formatted = copFormatter.format(wholePesos);
  return negative ? `-${formatted}` : formatted;
}

function rfmClassLabel(value: string): string {
  return rfmClassLabels[value as keyof typeof rfmClassLabels] ?? "Clase desconocida";
}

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
    label: rfmClassLabel(row.rfmClass),
    customers: row.customers,
    ltvCents: row.ltvCents,
    formattedLtv: formatSummaryCopCents(row.ltvCents),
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
    const classLabel = rfmClassLabel(row.rfmClass);
    const classTone = rfmToneByClass[row.rfmClass] ?? "neutral";
    const lastCapturedLabel = row.lastCapturedAt ? dateFormatter.format(row.lastCapturedAt) : "—";
    const recencyLabel =
      row.recencyDays === null
        ? "Sin compra"
        : row.recencyDays === 1
          ? "1 día"
          : `${numberFormatter.format(row.recencyDays)} días`;
    return {
      id: row.customerId,
      cells: {
        customer: row.customerEmail,
        rfmClass: <AdminStatusBadge tone={classTone} label={classLabel} />,
        scores: `${row.scores.recency} / ${row.scores.frequency} / ${row.scores.monetary}`,
        recency: recencyLabel,
        frequency: numberFormatter.format(row.frequency),
        ltv: <span className="font-semibold">{formatSignedCopCents(row.ltvCents)}</span>,
        lastCapturedAt: lastCapturedLabel,
      },
      sortValues: {
        customer: row.customerEmail,
        rfmClass: classLabel,
        recency: row.recencyDays ?? 999_999,
        frequency: row.frequency,
        ltv: BigInt(row.ltvCents),
        lastCapturedAt: row.lastCapturedAt ? row.lastCapturedAt.getTime() : 0,
      },
      mobileTitle: row.customerEmail,
      mobileSubtitle: `Última captura: ${lastCapturedLabel}`,
      mobileBadge: <AdminStatusBadge tone={classTone} label={classLabel} />,
    };
  });

  const totalCustomers = summary.reduce((sum, row) => sum + row.customers, 0);
  const totalNetLtvCents = summary.reduce((sum, row) => sum + BigInt(row.ltvCents), 0n);
  const championsAndLoyal = summary
    .filter((row) => row.rfmClass === "CHAMPIONS" || row.rfmClass === "LOYAL")
    .reduce((sum, row) => sum + row.customers, 0);
  const atRiskCount = summary
    .filter(
      (row) =>
        row.rfmClass === "AT_RISK" ||
        row.rfmClass === "HIBERNATING" ||
        row.rfmClass === "NEEDS_ATTENTION",
    )
    .reduce((sum, row) => sum + row.customers, 0);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Inteligencia de clientes"
        title="Analítica RFM y LTV"
        description="Recencia desde la primera captura de cada pedido con saldo neto positivo, frecuencia de pedidos con recaudo neto y LTV neto de anulaciones y reembolsos completados. Los importes se calculan con precisión entera en pesos colombianos (COP)."
      />

      <section aria-label="Indicadores RFM" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          variant="hero"
          label="LTV neto acumulado"
          value={formatSummaryCopCents(totalNetLtvCents.toString())}
          hint={`${numberFormatter.format(totalCustomers)} clientes evaluados`}
          icon={<DollarSign className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Clientes clasificados"
          value={numberFormatter.format(totalCustomers)}
          tone="primary"
          hint="Segmentados en 8 cohortes RFM"
          icon={<Users className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Campeones y leales"
          value={numberFormatter.format(championsAndLoyal)}
          tone="success"
          hint="Mayor recurrencia y valor acumulado"
          icon={<Crown className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="En riesgo / atención"
          value={numberFormatter.format(atRiskCount)}
          tone={atRiskCount > 0 ? "warning" : "neutral"}
          hint="Candidatos a reactivación o retención"
          icon={<AlertTriangle className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      <section aria-labelledby="rfm-summary" className="space-y-4">
        <h2 id="rfm-summary" className="text-lg font-bold tracking-tight text-foreground">
          Distribución actual
        </h2>
        <SegmentBarChart rows={chartRows} />
      </section>

      <section aria-labelledby="rfm-customers" className="space-y-4">
        <h2 id="rfm-customers" className="text-xl font-semibold tracking-tight">
          Clientes por LTV
        </h2>
        <AdminFilterBar
          action="/admin/analitica-rfm"
          formKey={`${validRfmClass ?? ""}|${validMinLtvCop ?? ""}`}
          clearHref={hasActiveFilters ? "/admin/analitica-rfm" : undefined}
          gridClassName="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
        >
          <div className="flex w-full min-w-0 flex-col gap-2 sm:w-60">
            <Label htmlFor="rfm-class-filter">Clase RFM</Label>
            <Select id="rfm-class-filter" name="rfmClass" defaultValue={validRfmClass ?? ""}>
              <option value="">Todas</option>
              {rfmClasses.map((rfmClass) => (
                <option key={rfmClass} value={rfmClass}>
                  {rfmClassLabels[rfmClass]}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-full min-w-0 sm:w-60">
            <StrictIntegerInput
              id="rfm-min-ltv"
              name="minLtvCop"
              label="LTV mínimo en COP"
              defaultValue={validMinLtvCop ?? ""}
              min={0}
              optional
              suffix="COP"
            />
          </div>
          <Button type="submit" variant="outline" className="w-full sm:w-auto">
            Filtrar
          </Button>
        </AdminFilterBar>
        {invalidQuery ? (
          <AdminNoticeBanner tone="destructive" role="alert">
            Los filtros o el cursor no son válidos.
          </AdminNoticeBanner>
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
        <AdminPagination
          mode="cursor"
          ariaLabel="Paginación de clientes RFM"
          firstHref={rawCursor ? firstPageHref : undefined}
          nextHref={report.nextCursor ? `/admin/analitica-rfm?${nextParams.toString()}` : undefined}
        />
      </section>
    </div>
  );
}
