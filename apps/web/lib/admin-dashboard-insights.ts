import { formatCopCents, formatSignedCopCents } from "@mundonettech/core";
import type {
  DashboardSnapshot,
  FinanceSummary,
  FiscalWatchView,
  OperationsSnapshot,
} from "@mundonettech/db";

export type DashboardInsightTone =
  "primary" | "success" | "info" | "warning" | "destructive" | "neutral";

export interface DashboardInsight {
  readonly id: string;
  readonly category: string;
  readonly title: string;
  readonly summary: string;
  readonly metric: string;
  readonly tone: DashboardInsightTone;
  readonly href: string;
  readonly actionLabel: string;
  readonly priority: number;
}

export interface BuildDashboardInsightsInput {
  readonly days: number;
  readonly funnel: DashboardSnapshot;
  readonly operations: OperationsSnapshot;
  readonly financeSummary?: FinanceSummary | null;
  readonly fiscalWatch?: FiscalWatchView | null;
  readonly canReadCatalog?: boolean;
  readonly canReadOrders?: boolean;
  readonly canReadPayments?: boolean;
  readonly canReadFinance?: boolean;
}

const numberFormatter = new Intl.NumberFormat("es-CO");
const maxSafeBigIntBps = BigInt(Number.MAX_SAFE_INTEGER);

function formatBpsPercent(bps: number | null): string {
  if (bps === null) return "Sin base";
  return `${numberFormatter.format(bps / 100)} %`;
}

function formatFiscalUsagePercent(grossCents: bigint, thresholdCents: bigint): string {
  if (thresholdCents <= 0n || grossCents <= 0n) {
    return `${numberFormatter.format(0)} %`;
  }
  const rawBps = (grossCents * 10_000n) / thresholdCents;
  if (rawBps <= maxSafeBigIntBps) {
    return `${numberFormatter.format(Number(rawBps) / 100)} %`;
  }
  return `${numberFormatter.format(rawBps / 100n)} %`;
}

export function buildDashboardInsights(
  input: BuildDashboardInsightsInput,
): readonly DashboardInsight[] {
  const { days, funnel, operations, financeSummary, fiscalWatch } = input;
  const insights: DashboardInsight[] = [];

  if (operations.permissions.audit && operations.failedOutbox > 0) {
    insights.push({
      id: "failed-outbox",
      category: "Integraciones",
      title: "Eventos fallidos en cola de salida",
      summary:
        "Hay eventos que agotaron sus reintentos automáticos. Revisa la causa antes de reprocesar.",
      metric: `${numberFormatter.format(operations.failedOutbox)} ${
        operations.failedOutbox === 1 ? "evento" : "eventos"
      }`,
      tone: "destructive",
      href: "/admin/hoy",
      actionLabel: "Revisar en Bandeja de hoy",
      priority: 100,
    });
  }

  if (operations.permissions.orders && operations.totals.lateShipments > 0) {
    insights.push({
      id: "late-shipments",
      category: "Logística",
      title: "Envíos fuera de promesa de entrega",
      summary:
        "Prioriza estos despachos para evitar reclamos posventa y actualizar el estado de guía.",
      metric: `${numberFormatter.format(operations.totals.lateShipments)} ${
        operations.totals.lateShipments === 1 ? "envío" : "envíos"
      }`,
      tone: "destructive",
      href: "/admin/hoy",
      actionLabel: "Atender envíos vencidos",
      priority: 95,
    });
  }

  if (fiscalWatch && input.canReadFinance) {
    const thresholdCents = BigInt(fiscalWatch.thresholdCents);
    const grossCents = BigInt(fiscalWatch.grossCapturedCents);
    const usageMetric = formatFiscalUsagePercent(grossCents, thresholdCents);
    if (fiscalWatch.status === "THRESHOLD_REACHED") {
      insights.push({
        id: "fiscal-threshold-reached",
        category: "Cumplimiento fiscal",
        title: `Umbral de ${numberFormatter.format(fiscalWatch.thresholdUvt)} UVT alcanzado`,
        summary:
          "Los ingresos brutos acumulados alcanzaron el tope anual configurado. Coordina revisión tributaria.",
        metric: usageMetric,
        tone: "destructive",
        href: "/admin/finanzas",
        actionLabel: "Abrir vigilancia fiscal",
        priority: 92,
      });
    } else if (fiscalWatch.status === "APPROACHING_LIMIT") {
      insights.push({
        id: "fiscal-threshold-approaching",
        category: "Cumplimiento fiscal",
        title: `Próximo al umbral de ${numberFormatter.format(fiscalWatch.thresholdUvt)} UVT`,
        summary:
          "Superaste el 80 % del tope anual de ingresos brutos. Prepara transición tributaria y facturación.",
        metric: usageMetric,
        tone: "warning",
        href: "/admin/finanzas",
        actionLabel: "Revisar proyección UVT",
        priority: 82,
      });
    }
  }

  if (operations.permissions.orders && operations.totals.pendingOrders > 0) {
    insights.push({
      id: "pending-orders",
      category: "Operación",
      title: "Pedidos pagados pendientes de alistar",
      summary: "Ya tienen recaudo confirmado y esperan preparación, empaque o asignación de guía.",
      metric: `${numberFormatter.format(operations.totals.pendingOrders)} ${
        operations.totals.pendingOrders === 1 ? "pedido" : "pedidos"
      }`,
      tone: "warning",
      href: "/admin/hoy",
      actionLabel: "Ir a Bandeja de hoy",
      priority: 80,
    });
  }

  const pendingMoneyReviews = operations.totals.pendingPayments + operations.totals.pendingRefunds;
  if (operations.permissions.payments && pendingMoneyReviews > 0) {
    insights.push({
      id: "pending-payments-refunds",
      category: "Tesorería",
      title: "Conciliaciones o reembolsos por revisar",
      summary: `${numberFormatter.format(operations.totals.pendingPayments)} pagos manuales y ${numberFormatter.format(operations.totals.pendingRefunds)} reembolsos esperan decisión.`,
      metric: `${numberFormatter.format(pendingMoneyReviews)} pendientes`,
      tone: "warning",
      href: "/admin/pagos",
      actionLabel: "Gestionar pagos",
      priority: 76,
    });
  }

  if (operations.totals.unreadNotifications > 0) {
    insights.push({
      id: "unread-notifications",
      category: "Alertas",
      title: "Notificaciones operativas sin leer",
      summary:
        "Revisa los avisos filtrados para tu rol y márcalos como leídos al validar cada caso.",
      metric: `${numberFormatter.format(operations.totals.unreadNotifications)} sin leer`,
      tone: "info",
      href: "/admin/notificaciones",
      actionLabel: "Abrir notificaciones",
      priority: 70,
    });
  }

  if (financeSummary && input.canReadFinance && financeSummary.orderCount > 0) {
    const lowMargin = financeSummary.marginBps !== null && financeSummary.marginBps < 1500;
    insights.push({
      id: "finance-period-margin",
      category: `Finanzas (${days} d)`,
      title: lowMargin
        ? "Margen neto ajustado en el periodo"
        : "Ingresos y margen neto del periodo",
      summary: `${numberFormatter.format(financeSummary.orderCount)} pedidos recaudados con margen neto de ${formatSignedCopCents(financeSummary.marginCents)} (${formatBpsPercent(financeSummary.marginBps)}).`,
      metric: formatCopCents(financeSummary.netRevenueCents),
      tone: lowMargin ? "warning" : "success",
      href: "/admin/finanzas",
      actionLabel: "Ver detalle financiero",
      priority: lowMargin ? 74 : 58,
    });
  }

  const productViews = BigInt(funnel.totals.productViews);
  const cartAdditions = BigInt(funnel.totals.cartAdditions);
  const ordersConfirmed = BigInt(funnel.totals.ordersConfirmed);
  const ordersPaid = BigInt(funnel.totals.ordersPaid);

  if (productViews > 0n && cartAdditions === 0n) {
    insights.push({
      id: "conversion-views-without-cart",
      category: `Conversión (${days} d)`,
      title: "Vistas de producto sin adiciones al carrito",
      summary:
        "Hay interés en fichas de producto, pero todavía no se registran carritos. Revisa precios, stock visible y fotos.",
      metric: `${numberFormatter.format(productViews)} vistas`,
      tone: "warning",
      href: input.canReadCatalog ? "/admin/catalogo" : "/admin/hoy",
      actionLabel: input.canReadCatalog ? "Revisar catálogo" : "Ver operación",
      priority: 65,
    });
  } else if (
    ordersConfirmed > 0n &&
    funnel.orderToPaidBps !== null &&
    funnel.orderToPaidBps < 6000
  ) {
    insights.push({
      id: "conversion-payment-dropoff",
      category: `Conversión (${days} d)`,
      title: "Oportunidad en confirmación de pago",
      summary:
        "Menos del 60 % de los pedidos confirmados completó el pago. Revisa pasarela, transferencias manuales o vencimientos.",
      metric: formatBpsPercent(funnel.orderToPaidBps),
      tone: "warning",
      href: input.canReadPayments
        ? "/admin/pagos"
        : input.canReadOrders
          ? "/admin/pedidos"
          : "/admin/hoy",
      actionLabel: input.canReadPayments
        ? "Revisar pagos"
        : input.canReadOrders
          ? "Ver pedidos"
          : "Ir a bandeja de hoy",
      priority: 68,
    });
  } else if (ordersPaid > 0n) {
    insights.push({
      id: "conversion-healthy",
      category: `Conversión (${days} d)`,
      title: "Conversión comercial activa",
      summary: `Paso producto → carrito en ${formatBpsPercent(funnel.productToCartBps)} y pedido → pago en ${formatBpsPercent(funnel.orderToPaidBps)}.`,
      metric: `${numberFormatter.format(ordersPaid)} pagados`,
      tone: "success",
      href: input.canReadOrders ? "/admin/pedidos" : "/admin/hoy",
      actionLabel: input.canReadOrders ? "Ver pedidos" : "Ir a Bandeja de hoy",
      priority: 52,
    });
  }

  if (insights.length === 0) {
    insights.push({
      id: "all-clear",
      category: "Estado general",
      title: "Operación al día sin alertas pendientes",
      summary:
        "No tienes bloqueos operativos, envíos vencidos ni notificaciones sin leer en este momento.",
      metric: "Al día",
      tone: "success",
      href: "/admin/hoy",
      actionLabel: "Ir a Bandeja de hoy",
      priority: 10,
    });
  }

  return insights.sort((a, b) => b.priority - a.priority).slice(0, 4);
}
