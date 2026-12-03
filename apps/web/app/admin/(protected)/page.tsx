import { formatCopCents, formatSignedCopCents, hasAdminPermission } from "@mundonettech/core";
import { bogotaDayStart, FunnelService, OperationsService } from "@mundonettech/db";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Clock,
  CreditCard,
  PackageCheck,
  RotateCcw,
  Scale,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import { AreaTrendChart } from "@/components/admin/charts/area-trend-chart";
import { ConversionFunnelChart } from "@/components/admin/charts/conversion-funnel-chart";
import { Sparkline } from "@/components/admin/charts/sparkline";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminLinkTabs,
  AdminPageHeader,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { buildDashboardInsights } from "@/lib/admin-dashboard-insights";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { financeService } from "@/lib/finance";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Dashboard" };

const numberFormatter = new Intl.NumberFormat("es-CO");
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  day: "2-digit",
  month: "short",
});
const bogotaIsoDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Bogota",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const periods = [7, 30, 90] as const;

const fiscalStatusLabels: Record<string, string> = {
  WITHIN_LIMIT: "Dentro del umbral",
  APPROACHING_LIMIT: "Próximo al umbral",
  THRESHOLD_REACHED: "Umbral alcanzado",
};

function percentage(value: number | null): string {
  return value === null ? "Sin base" : `${numberFormatter.format(value / 100)} %`;
}

function periodFinanceRange(now: Date, days: number): { from: Date; to: Date } {
  const todayIso = bogotaIsoDateFormatter.format(now);
  const todayStart = bogotaDayStart(todayIso);
  const to = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { from, to };
}

export default async function AdminDashboardPage({ searchParams }: PageProps<"/admin">) {
  const session = await requireAdminPage();
  const query = await searchParams;
  const rawDays = Array.isArray(query.days) ? query.days[0] : query.days;
  const parsedDays = z.coerce
    .number()
    .int()
    .refine((value): value is (typeof periods)[number] => periods.includes(value as 7 | 30 | 90))
    .safeParse(rawDays ?? 30);
  const days = parsedDays.success ? parsedDays.data : 30;
  const invalidPeriod = rawDays !== undefined && !parsedDays.success;

  const db = getDatabase();
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");
  const canReadCatalog = hasAdminPermission(session.profile.role, "catalog:read");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const canReadPayments = hasAdminPermission(session.profile.role, "payments:read");

  const [funnel, operations, financeData] = await Promise.all([
    new FunnelService(db).dashboard(session.profile.id, days),
    new OperationsService(db).snapshot(session.profile.id, {
      notificationsPage: 1,
      notificationsPageSize: 1,
    }),
    canReadFinance
      ? (async () => {
          const service = financeService();
          const [now, history] = await Promise.all([
            getDatabaseClock(db),
            service.fiscalHistory(1),
          ]);
          const report = await service.report(periodFinanceRange(now, days), 1);
          return { summary: report.summary, fiscalWatch: history[0] ?? null };
        })()
      : Promise.resolve(null),
  ]);

  const insights = buildDashboardInsights({
    days,
    funnel,
    operations,
    financeSummary: financeData?.summary ?? null,
    fiscalWatch: financeData?.fiscalWatch ?? null,
    canReadCatalog,
    canReadOrders,
    canReadPayments,
    canReadFinance,
  });

  const executiveKpis: Array<{
    readonly label: string;
    readonly value: string;
    readonly hint?: string;
    readonly tone: AdminStatusTone;
    readonly icon: typeof Wallet;
  }> = [];

  if (financeData) {
    const { summary, fiscalWatch } = financeData;
    executiveKpis.push(
      {
        label: `Ingresos netos (${days} d)`,
        value: formatCopCents(summary.netRevenueCents),
        hint: `${numberFormatter.format(summary.orderCount)} ${
          summary.orderCount === 1 ? "pedido cobrado" : "pedidos cobrados"
        }`,
        tone: BigInt(summary.netRevenueCents) > 0n ? "success" : "neutral",
        icon: Wallet,
      },
      {
        label: `Margen neto (${days} d)`,
        value: formatSignedCopCents(summary.marginCents),
        hint: `Margen ${percentage(summary.marginBps)}`,
        tone:
          summary.marginBps === null
            ? "neutral"
            : summary.marginBps >= 1500
              ? "primary"
              : "warning",
        icon: TrendingUp,
      },
    );
    if (fiscalWatch) {
      const thresholdCents = BigInt(fiscalWatch.thresholdCents);
      const grossCents = BigInt(fiscalWatch.grossCapturedCents);
      const usagePercent =
        thresholdCents > 0n ? Number((grossCents * 10_000n) / thresholdCents) / 100 : 0;
      executiveKpis.push({
        label: `Vigilancia ${numberFormatter.format(fiscalWatch.thresholdUvt)} UVT`,
        value: `${numberFormatter.format(usagePercent)} %`,
        hint: fiscalStatusLabels[fiscalWatch.status] ?? fiscalWatch.status,
        tone:
          fiscalWatch.status === "THRESHOLD_REACHED"
            ? "destructive"
            : fiscalWatch.status === "APPROACHING_LIMIT"
              ? "warning"
              : "info",
        icon: Scale,
      });
    }
  }

  if (operations.permissions.orders) {
    executiveKpis.push(
      {
        label: "Pedidos por alistar",
        value: numberFormatter.format(operations.totals.pendingOrders),
        hint: "Pagados esperando despacho",
        tone: operations.totals.pendingOrders > 0 ? "warning" : "neutral",
        icon: PackageCheck,
      },
      {
        label: "Envíos fuera de promesa",
        value: numberFormatter.format(operations.totals.lateShipments),
        hint: "Prioridad operativa",
        tone: operations.totals.lateShipments > 0 ? "destructive" : "neutral",
        icon: Clock,
      },
    );
  }

  if (operations.permissions.payments) {
    executiveKpis.push(
      {
        label: "Pagos por revisar",
        value: numberFormatter.format(operations.totals.pendingPayments),
        hint: "Transferencias y validaciones",
        tone: operations.totals.pendingPayments > 0 ? "warning" : "neutral",
        icon: CreditCard,
      },
      {
        label: "Reembolsos pendientes",
        value: numberFormatter.format(operations.totals.pendingRefunds),
        hint: "Por aprobar o conciliar",
        tone: operations.totals.pendingRefunds > 0 ? "warning" : "neutral",
        icon: RotateCcw,
      },
    );
  }

  executiveKpis.push({
    label: "Notificaciones sin leer",
    value: numberFormatter.format(operations.totals.unreadNotifications),
    hint: "Alertas habilitadas para tu rol",
    tone: operations.totals.unreadNotifications > 0 ? "info" : "neutral",
    icon: Bell,
  });

  const labels = funnel.days.map((day) =>
    dateFormatter.format(new Date(`${day.metricDate}T12:00:00-05:00`)),
  );
  const pageViewsSeries = funnel.days.map((day) => Number(day.pageViews));
  const productViewsSeries = funnel.days.map((day) => Number(day.productViews));
  const cartSeries = funnel.days.map((day) => Number(day.cartAdditions));
  const checkoutSeries = funnel.days.map((day) => Number(day.checkoutStarts));
  const ordersSeries = funnel.days.map((day) => Number(day.ordersConfirmed));
  const paidSeries = funnel.days.map((day) => Number(day.ordersPaid));

  const funnelCards = [
    {
      label: "Páginas vistas",
      value: funnel.totals.pageViews,
      series: pageViewsSeries,
      tone: "primary" as const,
    },
    {
      label: "Vistas de producto",
      value: funnel.totals.productViews,
      series: productViewsSeries,
      tone: "cyan" as const,
    },
    {
      label: "Adiciones al carrito",
      value: funnel.totals.cartAdditions,
      series: cartSeries,
      tone: "cyan" as const,
    },
    {
      label: "Finalizaciones de compra iniciadas",
      value: funnel.totals.checkoutStarts,
      series: checkoutSeries,
      tone: "primary" as const,
    },
    {
      label: "Pedidos confirmados",
      value: funnel.totals.ordersConfirmed,
      series: ordersSeries,
      tone: "success" as const,
    },
    {
      label: "Pedidos pagados",
      value: funnel.totals.ordersPaid,
      series: paidSeries,
      tone: "success" as const,
    },
  ];
  const funnelEmpty = funnelCards.every((card) => card.value === "0");

  const dailyColumns: AdminDataTableColumn[] = [
    { key: "date", header: "Día", sortable: true, hideOnMobile: true },
    { key: "pageViews", header: "Páginas", align: "right", mono: true, sortable: true },
    { key: "productViews", header: "Producto", align: "right", mono: true, sortable: true },
    { key: "cartAdditions", header: "Carritos", align: "right", mono: true, sortable: true },
    {
      key: "checkoutStarts",
      header: "Finalizaciones de compra",
      align: "right",
      mono: true,
      sortable: true,
    },
    { key: "ordersConfirmed", header: "Pedidos", align: "right", mono: true, sortable: true },
    { key: "ordersPaid", header: "Pagos", align: "right", mono: true, sortable: true },
  ];

  const dailyRows: AdminDataTableRow[] = [...funnel.days].reverse().map((day) => {
    const formattedDate = dateFormatter.format(new Date(`${day.metricDate}T12:00:00-05:00`));
    return {
      id: day.metricDate,
      cells: {
        date: formattedDate,
        pageViews: numberFormatter.format(BigInt(day.pageViews)),
        productViews: numberFormatter.format(BigInt(day.productViews)),
        cartAdditions: numberFormatter.format(BigInt(day.cartAdditions)),
        checkoutStarts: numberFormatter.format(BigInt(day.checkoutStarts)),
        ordersConfirmed: numberFormatter.format(BigInt(day.ordersConfirmed)),
        ordersPaid: numberFormatter.format(BigInt(day.ordersPaid)),
      },
      sortValues: {
        date: day.metricDate,
        pageViews: Number(day.pageViews),
        productViews: Number(day.productViews),
        cartAdditions: Number(day.cartAdditions),
        checkoutStarts: Number(day.checkoutStarts),
        ordersConfirmed: Number(day.ordersConfirmed),
        ordersPaid: Number(day.ordersPaid),
      },
      mobileTitle: formattedDate,
      mobileSubtitle: `${numberFormatter.format(BigInt(day.ordersConfirmed))} pedidos · ${numberFormatter.format(BigInt(day.ordersPaid))} pagos`,
    };
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Panel principal"
        title="Dashboard"
        description="Indicadores del negocio, insights priorizados y desempeño comercial agregado en America/Bogota."
        actions={
          <AdminLinkTabs
            ariaLabel="Periodo del dashboard"
            items={periods.map((period) => ({
              href: `/admin?days=${period}`,
              label: `${period} días`,
              active: days === period,
            }))}
          />
        }
      />

      {invalidPeriod ? (
        <p role="alert" className="rounded-2xl border border-destructive bg-card p-4 text-sm">
          El periodo solicitado no es válido. Mostramos la ventana predeterminada de 30 días.
        </p>
      ) : null}

      {operations.permissions.audit && operations.failedOutbox > 0 ? (
        <section
          role="alert"
          className="flex items-start gap-3.5 rounded-2xl border border-destructive bg-card p-5 shadow-xs"
        >
          <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive text-destructive-foreground">
            <AlertTriangle className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-foreground">
              Integraciones que requieren intervención
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {numberFormatter.format(operations.failedOutbox)} eventos agotaron sus reintentos.
              Revísalos desde{" "}
              <Link
                href="/admin/hoy"
                className="rounded-sm font-semibold text-primary underline outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                Bandeja de hoy
              </Link>{" "}
              antes de reprogramar procesos.
            </p>
          </div>
        </section>
      ) : null}

      {/* Executive KPIs */}
      <section
        aria-label="Indicadores ejecutivos"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {executiveKpis.slice(0, 8).map((kpi) => {
          const Icon = kpi.icon;
          return (
            <AdminKpiCard
              key={kpi.label}
              label={kpi.label}
              value={kpi.value}
              hint={kpi.hint}
              tone={kpi.tone}
              icon={<Icon className="size-4" strokeWidth={1.9} aria-hidden="true" />}
            />
          );
        })}
      </section>

      {/* Normalized Insights */}
      <AdminCard
        headingId="dashboard-insights-title"
        title="Insights del periodo"
        description="Hallazgos priorizados a partir de tus datos reales de operación, finanzas y conversión."
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-muted-foreground">
            <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
            <span>Ventana de {days} días</span>
          </span>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          {insights.map((insight) => (
            <article
              key={insight.id}
              data-testid={`dashboard-insight-${insight.id}`}
              className="group flex flex-col justify-between gap-4 rounded-2xl border border-border/80 bg-secondary/45 p-5 transition-[border-color,background-color,box-shadow,translate] duration-200 hover:border-primary/40 hover:bg-card hover:shadow-md motion-safe:hover:-translate-y-0.5"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <AdminStatusBadge tone={insight.tone} label={insight.category} dot />
                  <span className="rounded-full border border-border/80 bg-card px-2.5 py-0.5 font-mono text-xs font-bold text-foreground tabular-nums">
                    {insight.metric}
                  </span>
                </div>
                <h3 className="text-sm font-bold tracking-tight text-foreground">
                  {insight.title}
                </h3>
                <p className="text-xs leading-5 text-muted-foreground">{insight.summary}</p>
              </div>
              <div>
                <Link
                  href={insight.href}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-primary shadow-2xs outline-hidden transition-all duration-150 group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{insight.actionLabel}</span>
                  <ArrowRight
                    className="size-3.5 transition-[transform,translate] duration-150 motion-safe:group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </AdminCard>

      {/* Activity & Conversion Bento */}
      <section aria-labelledby="commercial-activity-title" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="commercial-activity-title" className="text-xl font-semibold tracking-tight">
              Actividad comercial ({days} días)
            </h2>
            <p className="text-sm text-muted-foreground">
              Contadores diarios agregados en America/Bogota, sin cookies ni telemetría individual.
            </p>
          </div>
        </div>

        {funnelEmpty ? (
          <AdminEmptyState>Todavía no hay actividad agregada en este periodo.</AdminEmptyState>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {funnelCards.map((card) => (
            <AdminCard key={card.label} className="flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  {card.label}
                </h3>
                <Sparkline
                  values={card.series}
                  tone={card.tone}
                  label={`Tendencia de ${card.label} en ${days} días`}
                />
              </div>
              <p className="font-mono text-3xl font-bold tracking-tight text-foreground tabular-nums">
                {numberFormatter.format(BigInt(card.value))}
              </p>
            </AdminCard>
          ))}
        </div>
      </section>

      <AreaTrendChart
        title={`Evolución comercial (${days} días)`}
        subtitle="Pasa el cursor sobre cualquier fecha para inspeccionar el detalle exacto por etapa."
        labels={labels}
        series={[
          {
            key: "productViews",
            label: "Vistas de producto",
            tone: "primary",
            values: productViewsSeries,
            formattedValues: productViewsSeries.map((val) => numberFormatter.format(val)),
          },
          {
            key: "cartAdditions",
            label: "Adiciones al carrito",
            tone: "cyan",
            values: cartSeries,
            formattedValues: cartSeries.map((val) => numberFormatter.format(val)),
          },
          {
            key: "ordersPaid",
            label: "Pedidos pagados",
            tone: "success",
            values: paidSeries,
            formattedValues: paidSeries.map((val) => numberFormatter.format(val)),
          },
        ]}
        emptyLabel="Todavía no hay actividad diaria para graficar en este periodo."
      />

      <AdminCard
        headingId="conversion-title"
        title="Conversión por etapa"
        description="Progresión comercial y tasas de paso entre vistas, carritos, pedidos y recaudo."
        actions={
          canReadFinance ? (
            <Link
              href="/admin/finanzas"
              className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary shadow-2xs outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Ver ingresos en Finanzas</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : undefined
        }
      >
        <dl className="grid gap-3 sm:grid-cols-3">
          {[
            ["Producto → carrito", funnel.productToCartBps],
            ["Finalización de compra → pedido", funnel.checkoutToOrderBps],
            ["Pedido → pago", funnel.orderToPaidBps],
          ].map(([label, value]) => (
            <div
              key={label as string}
              className="rounded-xl border border-border/80 bg-secondary/55 px-4 py-3.5"
            >
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd className="mt-1.5 font-mono text-2xl font-bold text-foreground tabular-nums">
                {percentage(value as number | null)}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 border-t border-border/80 pt-5">
          <ConversionFunnelChart
            steps={[
              { label: "Vistas de producto", count: Number(funnel.totals.productViews) },
              {
                label: "Adiciones al carrito",
                count: Number(funnel.totals.cartAdditions),
                conversionLabel: percentage(funnel.productToCartBps),
              },
              {
                label: "Finalizaciones de compra iniciadas",
                count: Number(funnel.totals.checkoutStarts),
              },
              {
                label: "Pedidos confirmados",
                count: Number(funnel.totals.ordersConfirmed),
                conversionLabel: percentage(funnel.checkoutToOrderBps),
              },
              {
                label: "Pedidos pagados",
                count: Number(funnel.totals.ordersPaid),
                conversionLabel: percentage(funnel.orderToPaidBps),
              },
            ]}
          />
        </div>
      </AdminCard>

      <section aria-labelledby="daily-title" className="space-y-4">
        <h2 id="daily-title" className="text-xl font-semibold tracking-tight">
          Serie diaria
        </h2>
        <AdminDataTable
          caption="Contadores agregados por día en el periodo seleccionado"
          ariaLabel="Tabla de serie diaria comercial"
          minWidthClass="min-w-[760px]"
          columns={dailyColumns}
          rows={dailyRows}
        />
      </section>

      <AdminCard title="Accesos rápidos" headingId="quick-links-title">
        <nav aria-label="Accesos rápidos administrativos" className="flex flex-wrap gap-3">
          <Link
            href="/admin/hoy"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Bandeja de hoy</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
          <Link
            href="/admin/notificaciones"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Notificaciones</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
          {canReadOrders ? (
            <Link
              href="/admin/pedidos"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Pedidos</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
          {canReadCatalog ? (
            <Link
              href="/admin/catalogo"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Catálogo</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
          {canReadFinance ? (
            <Link
              href="/admin/finanzas"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Finanzas</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
          <Link
            href="/admin/seguridad"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Seguridad y MFA</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </nav>
      </AdminCard>
    </div>
  );
}
