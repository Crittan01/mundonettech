import { hasAdminPermission } from "@mundonettech/core";
import { FunnelService } from "@mundonettech/db";
import { ArrowRight, BellRing } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import { AreaTrendChart } from "@/components/admin/charts/area-trend-chart";
import { ConversionFunnelChart } from "@/components/admin/charts/conversion-funnel-chart";
import { Sparkline } from "@/components/admin/charts/sparkline";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminLinkTabs,
  AdminPageHeader,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Dashboard del embudo" };

const numberFormatter = new Intl.NumberFormat("es-CO");
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  day: "2-digit",
  month: "short",
});
const periods = [7, 30, 90] as const;

function percentage(value: number | null): string {
  return value === null ? "Sin base" : `${numberFormatter.format(value / 100)} %`;
}

export default async function FunnelDashboardPage({ searchParams }: PageProps<"/admin/dashboard">) {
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
  const snapshot = await new FunnelService(getDatabase()).dashboard(session.profile.id, days);

  const labels = snapshot.days.map((day) =>
    dateFormatter.format(new Date(`${day.metricDate}T12:00:00-05:00`)),
  );
  const pageViewsSeries = snapshot.days.map((day) => Number(day.pageViews));
  const productViewsSeries = snapshot.days.map((day) => Number(day.productViews));
  const cartSeries = snapshot.days.map((day) => Number(day.cartAdditions));
  const checkoutSeries = snapshot.days.map((day) => Number(day.checkoutStarts));
  const ordersSeries = snapshot.days.map((day) => Number(day.ordersConfirmed));
  const paidSeries = snapshot.days.map((day) => Number(day.ordersPaid));

  const cards = [
    {
      label: "Páginas vistas",
      value: snapshot.totals.pageViews,
      series: pageViewsSeries,
      tone: "primary" as const,
    },
    {
      label: "Vistas de producto",
      value: snapshot.totals.productViews,
      series: productViewsSeries,
      tone: "cyan" as const,
    },
    {
      label: "Adiciones al carrito",
      value: snapshot.totals.cartAdditions,
      series: cartSeries,
      tone: "cyan" as const,
    },
    {
      label: "Finalizaciones de compra iniciadas",
      value: snapshot.totals.checkoutStarts,
      series: checkoutSeries,
      tone: "primary" as const,
    },
    {
      label: "Pedidos confirmados",
      value: snapshot.totals.ordersConfirmed,
      series: ordersSeries,
      tone: "success" as const,
    },
    {
      label: "Pedidos pagados",
      value: snapshot.totals.ordersPaid,
      series: paidSeries,
      tone: "success" as const,
    },
  ];
  const empty = cards.every((card) => card.value === "0");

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

  const dailyRows: AdminDataTableRow[] = [...snapshot.days].reverse().map((day) => {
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
        eyebrow="Analítica de conversión"
        title="Dashboard del embudo"
        description="Contadores diarios agregados en America/Bogota, sin cookies, identificadores de sesión, direcciones IP ni eventos de telemetría por visita individuales en PostgreSQL."
        actions={
          <AdminLinkTabs
            ariaLabel="Periodo del embudo"
            items={periods.map((period) => ({
              href: `/admin/dashboard?days=${period}`,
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

      {snapshot.unreadNotifications > 0 ? (
        <p className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3.5 text-sm shadow-xs">
          <BellRing className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Tienes{" "}
            <strong className="font-mono tabular-nums">{snapshot.unreadNotifications}</strong>{" "}
            notificaciones operativas sin leer en{" "}
            <Link href="/admin/hoy" className="font-semibold text-primary underline">
              la bandeja de hoy
            </Link>
            .
          </span>
        </p>
      ) : null}

      {empty ? (
        <AdminEmptyState>Todavía no hay actividad agregada en este periodo.</AdminEmptyState>
      ) : null}

      {/* KPI Bento with Razor-Thin Precision Sparklines */}
      <section aria-label="Totales del embudo" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <AdminCard key={card.label} className="flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                {card.label}
              </h2>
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
      </section>

      {/* Interactive Stripe-Grade Multi-Series Trend Chart */}
      <AreaTrendChart
        title={`Evolución diaria (${days} días)`}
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

      {/* Conversion Funnel Bars + Cumulative Ratios */}
      <AdminCard
        headingId="conversion-title"
        title="Conversión acumulada"
        description="Progresión del embudo comercial y tasas de paso entre etapas clave."
        actions={
          hasAdminPermission(session.profile.role, "finance:read") ? (
            <Link
              href="/admin/finanzas"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              <span>Ver ingresos en Finanzas</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : undefined
        }
      >
        <dl className="grid gap-3 sm:grid-cols-3">
          {[
            ["Producto → carrito", snapshot.productToCartBps],
            ["Finalización de compra → pedido", snapshot.checkoutToOrderBps],
            ["Pedido → pago", snapshot.orderToPaidBps],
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
              { label: "Vistas de producto", count: Number(snapshot.totals.productViews) },
              {
                label: "Adiciones al carrito",
                count: Number(snapshot.totals.cartAdditions),
                conversionLabel: percentage(snapshot.productToCartBps),
              },
              {
                label: "Finalizaciones de compra iniciadas",
                count: Number(snapshot.totals.checkoutStarts),
              },
              {
                label: "Pedidos confirmados",
                count: Number(snapshot.totals.ordersConfirmed),
                conversionLabel: percentage(snapshot.checkoutToOrderBps),
              },
              {
                label: "Pedidos pagados",
                count: Number(snapshot.totals.ordersPaid),
                conversionLabel: percentage(snapshot.orderToPaidBps),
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
          ariaLabel="Tabla de serie diaria del embudo"
          minWidthClass="min-w-[760px]"
          columns={dailyColumns}
          rows={dailyRows}
        />
      </section>
    </div>
  );
}
