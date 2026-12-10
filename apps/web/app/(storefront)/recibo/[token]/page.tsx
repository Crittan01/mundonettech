import { randomUUID } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import { formatCopCents } from "@mundonettech/core";
import {
  consumeOperationRateLimit,
  OperationRateLimitError,
  ReceiptBalanceError,
  type OrderStatus,
  type PaymentStatus,
} from "@mundonettech/db";
import {
  PaymentConflictError,
  PaymentProviderError,
  PaymentValidationError,
} from "@mundonettech/integrations";
import { AlertCircle, CheckCircle2, Clock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { formatPercentageBps } from "@/components/forms/numeric-utils";
import { PrintReceiptButton } from "@/components/orders/receipt-actions";
import { ReceiptPaymentPanel } from "@/components/orders/receipt-payment-panel";
import { WompiPendingRefresh } from "@/components/orders/wompi-widget-launcher";
import { Button } from "@/components/ui/button";
import { optionalCustomerId } from "@/lib/cart";
import { hashCartToken } from "@/lib/cart-token";
import { orderService } from "@/lib/checkout";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import {
  getBankTransferInstructions,
  getIntegrationCredentialVault,
  getIntegrationEnvironment,
  getPublicSiteUrl,
  paymentService,
  storeCreditService,
  wompiWebhookService,
} from "@/lib/integrations";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const paymentStatusLabels: Record<PaymentStatus, string> = {
  UNPAID: "Pago pendiente",
  PARTIALLY_PAID: "Pago parcial",
  PAID: "Pagado",
  PARTIALLY_REFUNDED: "Reembolso parcial",
  REFUNDED: "Reembolsado",
  FAILED: "Pago fallido",
};

const orderStatusLabels: Record<OrderStatus, string> = {
  PENDING: "En validación",
  CONFIRMED: "Confirmado",
  CANCELLED: "Cancelado",
  COMPLETED: "Completado",
};

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "long",
  timeStyle: "short",
});

export const metadata = {
  title: "Comprobante de compra",
  robots: { index: false, follow: false, nocache: true },
};

export default async function ReceiptPage({ params, searchParams }: PageProps<"/recibo/[token]">) {
  await connection();
  const [{ token }, query] = await Promise.all([params, searchParams]);
  let receipt;
  let integrityBlocked = false;
  try {
    receipt = await orderService().getReceiptByToken(hashCartToken(token));
  } catch (error) {
    if (error instanceof TypeError) notFound();
    if (error instanceof ReceiptBalanceError) {
      integrityBlocked = true;
    } else {
      throw error;
    }
  }
  if (integrityBlocked) {
    return (
      <section
        role="alert"
        className="mx-auto max-w-2xl rounded-2xl border border-warning bg-card p-8"
      >
        <h1 className="text-2xl font-bold tracking-tight">
          Comprobante retenido por verificación aritmética
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Detectamos una discrepancia en la verificación de integridad del comprobante y generamos
          una alerta operativa automática para revisar tu pedido.
        </p>
        <div className="mt-6 flex flex-wrap gap-4 text-sm font-medium">
          <Link href="/legal/pqrs" className="text-primary hover:underline">
            Consultar canales de atención
          </Link>
          <Link href="/ayuda" className="text-primary hover:underline">
            Ir al Centro de ayuda
          </Link>
        </div>
      </section>
    );
  }
  if (!receipt) notFound();
  const db = getDatabase();
  const rawTxId = typeof query.id === "string" ? query.id.trim() : "";
  const validTxId = /^[A-Za-z0-9_-]{3,128}$/.test(rawTxId) ? rawTxId : null;
  type AutoVerifyState =
    "none" | "approved" | "pending" | "verifying" | "rate_limited" | "declined" | "mismatch";
  let autoVerifyState: AutoVerifyState = "none";
  if (validTxId && receipt.orderStatus !== "CANCELLED") {
    if (receipt.paymentStatus === "PAID") {
      const paidWompi = await db.paymentTransaction.findFirst({
        where: {
          provider: "WOMPI",
          kind: "CAPTURE",
          status: "SUCCEEDED",
          externalId: validTxId,
          attempt: { orderId: receipt.orderId },
        },
        select: { id: true },
      });
      if (paidWompi) autoVerifyState = "approved";
    } else {
      try {
        const { ipHash } = await getRequestSecurityContext();
        await consumeOperationRateLimit(db, {
          operation: "payments.wompi.return-verify.ip",
          subject: { type: "IP" },
          ipHash,
          limit: 20,
          windowSeconds: 60,
        });
        await consumeOperationRateLimit(db, {
          operation: "payments.wompi.return-verify.order",
          subject: { type: "ORDER", orderId: receipt.orderId },
          ipHash,
          limit: 10,
          windowSeconds: 60,
        });
        const matchedTx = await db.paymentTransaction.findFirst({
          where: { provider: "WOMPI", externalId: validTxId },
          select: { attempt: { select: { orderId: true, credentialId: true } } },
        });
        if (matchedTx && matchedTx.attempt.orderId !== receipt.orderId) {
          autoVerifyState = "mismatch";
        } else {
          let credentialId = matchedTx?.attempt.credentialId ?? null;
          if (!credentialId) {
            const fallbackAttempt = await db.paymentAttempt.findFirst({
              where: { orderId: receipt.orderId, provider: "WOMPI", credentialId: { not: null } },
              orderBy: { createdAt: "desc" },
              select: { credentialId: true },
            });
            credentialId = fallbackAttempt?.credentialId ?? null;
          }
          if (credentialId) {
            await wompiWebhookService(db).synchronize({
              externalId: validTxId,
              environment: getIntegrationEnvironment(),
              credentialId,
              expectedOrderId: receipt.orderId,
            });
            const refreshed = await orderService().getReceiptByToken(hashCartToken(token));
            if (refreshed) receipt = refreshed;
            if (receipt.paymentStatus === "PAID") {
              autoVerifyState = "approved";
            } else {
              const latestAttempt = await db.paymentAttempt.findFirst({
                where: { orderId: receipt.orderId, provider: "WOMPI" },
                orderBy: { createdAt: "desc" },
                select: { status: true },
              });
              if (latestAttempt && ["FAILED", "CANCELLED"].includes(latestAttempt.status)) {
                autoVerifyState = "declined";
              } else {
                autoVerifyState = "pending";
              }
            }
          }
        }
      } catch (error) {
        if (error instanceof OperationRateLimitError) {
          autoVerifyState = "rate_limited";
        } else if (
          error instanceof PaymentValidationError ||
          error instanceof PaymentConflictError
        ) {
          autoVerifyState = "mismatch";
        } else if (error instanceof PaymentProviderError) {
          autoVerifyState = "verifying";
        } else {
          autoVerifyState = "verifying";
        }
      }
    }
  }
  const confirmed = query.confirmado === "1";
  const cityLabel =
    !receipt.departmentNameSnapshot ||
    receipt.municipalityNameSnapshot.trim().toLocaleLowerCase("es-CO") ===
      receipt.departmentNameSnapshot.trim().toLocaleLowerCase("es-CO")
      ? receipt.municipalityNameSnapshot
      : `${receipt.municipalityNameSnapshot}, ${receipt.departmentNameSnapshot}`;
  const address = [
    receipt.addressLine1Snapshot,
    receipt.addressLine2Snapshot,
    receipt.neighborhoodSnapshot,
    receipt.localityNameSnapshot ? `Localidad ${receipt.localityNameSnapshot}` : null,
    cityLabel,
    receipt.postalCodeSnapshot,
  ]
    .filter(Boolean)
    .join(" · ");
  const formatSentenceDate = (value: string | Date) =>
    dateFormatter.format(new Date(value)).replace(/\.+$/, "");
  const [
    attempts,
    rawAttempts,
    order,
    acceptedInvoice,
    customerId,
    credentials,
    now,
    fulfillmentStarted,
    shipmentStarted,
    packageStarted,
    storeSettings,
  ] = await Promise.all([
    paymentService().listOrderPayments(receipt.orderId),
    getDatabase().paymentAttempt.findMany({
      where: { orderId: receipt.orderId },
      select: {
        id: true,
        provider: true,
        status: true,
        amountCents: true,
        expiresAt: true,
        codReconciliation: { select: { status: true } },
        transactions: { where: { kind: "CAPTURE" }, select: { id: true } },
      },
    }),
    getDatabase().order.findUnique({
      where: { id: receipt.orderId },
      select: {
        customerId: true,
        shippingCodEligible: true,
        codRiskStatus: true,
        fulfillmentMethod: true,
        sourceProposal: { select: { id: true } },
      },
    }),
    getDatabase().taxInvoice.findFirst({
      where: { orderId: receipt.orderId, status: "ACCEPTED" },
      select: {
        id: true,
        fullNumber: true,
        cufe: true,
        creditNotes: {
          where: { status: "ACCEPTED" },
          select: { id: true, fullNumber: true, cude: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        },
      },
    }),
    optionalCustomerId(),
    getIntegrationCredentialVault().forSystemProvider("wompi").list({ limit: 100 }),
    getDatabaseClock(getDatabase()),
    getDatabase().orderFulfillment.findFirst({
      where: { orderId: receipt.orderId, status: { notIn: ["PENDING", "CANCELLED"] } },
      select: { id: true },
    }),
    getDatabase().shipment.findFirst({
      where: { orderId: receipt.orderId, status: { notIn: ["PENDING", "CANCELLED"] } },
      select: { id: true },
    }),
    getDatabase().shipmentPackage.findFirst({
      where: { shipment: { orderId: receipt.orderId, status: { not: "CANCELLED" } } },
      select: { id: true },
    }),
    getDatabase().storeSettings.findUnique({
      where: { key: "default" },
      select: { codEnabled: true },
    }),
  ]);
  const codEnabled =
    (storeSettings?.codEnabled ?? storeConfig.storefront.codEnabled) &&
    Boolean(
      order &&
      (order.shippingCodEligible ||
        order.fulfillmentMethod === "CLICK_COLLECT" ||
        order.fulfillmentMethod === "LOCAL_DELIVERY" ||
        order.sourceProposal) &&
      order.codRiskStatus !== "PENDING_REVIEW" &&
      order.codRiskStatus !== "REJECTED",
    );
  const codSealed = Boolean(fulfillmentStarted || shipmentStarted || packageStarted);
  const credit =
    customerId && order?.customerId === customerId
      ? await storeCreditService().get(customerId)
      : null;
  const capturedCents = rawAttempts
    .filter((attempt) => attempt.status === "SUCCEEDED")
    .reduce((sum, attempt) => sum + attempt.amountCents, 0n);
  const committedCents = rawAttempts
    .filter((attempt) => {
      if (!["REQUIRES_ACTION", "PENDING", "PROCESSING", "AUTHORIZED"].includes(attempt.status)) {
        return false;
      }
      const codUntouched =
        !attempt.codReconciliation || attempt.codReconciliation.status === "PENDING_COLLECTION";
      const expiredUntouched =
        ["REQUIRES_ACTION", "PENDING"].includes(attempt.status) &&
        !(attempt.provider === "COD" && codSealed) &&
        codUntouched &&
        attempt.expiresAt !== null &&
        attempt.expiresAt.getTime() <= now.getTime() &&
        attempt.transactions.length === 0;
      return !expiredUntouched;
    })
    .reduce((sum, attempt) => sum + attempt.amountCents, 0n);
  const rawRemaining = BigInt(receipt.totalCents) - capturedCents - committedCents;
  const uncommittedCents = rawRemaining > 0n ? rawRemaining.toString() : "0";
  const resumableWompiAttemptId =
    rawAttempts.find(
      (attempt) =>
        attempt.provider === "WOMPI" &&
        attempt.status === "REQUIRES_ACTION" &&
        (attempt.expiresAt === null || attempt.expiresAt.getTime() > now.getTime()),
    )?.id ?? null;
  const wompiWidgetPayload =
    resumableWompiAttemptId &&
    receipt.orderStatus !== "CANCELLED" &&
    receipt.paymentStatus !== "PAID"
      ? await paymentService(db)
          .getWompiWidgetPayload({
            paymentAttemptId: resumableWompiAttemptId,
            orderId: receipt.orderId,
            returnUrl: `${getPublicSiteUrl()}/recibo/${token}`,
          })
          .catch(() => null)
      : null;
  const autoOpenWompi = query.pagar === "wompi" && !validTxId && wompiWidgetPayload !== null;
  const allowNewPayment =
    receipt.orderStatus !== "CANCELLED" &&
    ["UNPAID", "PARTIALLY_PAID", "FAILED"].includes(receipt.paymentStatus) &&
    rawRemaining > 0n;
  return (
    <div className="mx-auto max-w-4xl space-y-8 print:max-w-none print:space-y-6">
      <div className="hidden border-b border-border pb-4 print:flex print:items-center print:justify-between">
        <div>
          <p className="text-lg font-bold tracking-tight">{storeConfig.name}</p>
          <p className="text-xs text-muted-foreground">{storeConfig.domain}</p>
        </div>
        <div className="text-right text-xs text-muted-foreground tabular-nums">
          <p className="font-semibold text-foreground">{receipt.receiptNumber}</p>
          <p>Pedido {receipt.orderNumber}</p>
        </div>
      </div>
      <div className="mnt-store-surface flex flex-wrap items-start justify-between gap-4 rounded-[24px] border border-border/80 p-6 print:block print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <div>
          <p className="text-xs font-semibold tracking-widest text-primary uppercase">
            {confirmed ? "Pedido registrado" : "Comprobante verificado"}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">
            {confirmed ? "Tu pedido quedó registrado" : "Comprobante de compra"}
          </h1>
          <p className="mt-2 font-mono text-sm text-muted-foreground">
            {receipt.receiptNumber} · Pedido {receipt.orderNumber}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Emitido el {dateFormatter.format(new Date(receipt.issuedAt))} (hora de Colombia).
          </p>
        </div>
        <div className="flex flex-wrap gap-3 print:hidden">
          <PrintReceiptButton />
          <Button asChild variant="outline">
            <a href={`/api/recibos/${encodeURIComponent(token)}/descargar`}>
              Descargar comprobante
            </a>
          </Button>
        </div>
      </div>

      {(receipt.paymentStatus === "UNPAID" || receipt.paymentStatus === "FAILED") &&
      receipt.orderStatus !== "CANCELLED" ? (
        <p role="status" className="rounded-xl border border-border bg-card p-4 text-sm">
          La aceptación definitiva del pedido queda sujeta a la validación del pago, el inventario y
          las condiciones de la operación. Este registro no acredita un cobro ni una venta cerrada.
        </p>
      ) : null}
      {receipt.orderStatus === "CANCELLED" ? (
        <p role="alert" className="rounded-xl border border-warning bg-card p-4 font-medium">
          Este pedido fue cancelado. El comprobante conserva el registro histórico y no representa
          una venta vigente ni un pago.
        </p>
      ) : null}

      {autoVerifyState === "approved" ? (
        <div
          role="status"
          data-testid="wompi-return-approved"
          className="flex items-start gap-3 rounded-xl border border-success/40 bg-success/10 p-4 text-sm print:hidden"
        >
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold text-foreground">¡Pago confirmado con Wompi!</p>
            <p className="mt-1 text-muted-foreground">
              Verificamos tu transacción directamente con Wompi y tu pedido quedó acreditado.
              {validTxId ? (
                <>
                  {" "}
                  Referencia de transacción:{" "}
                  <span className="font-mono text-xs text-foreground">{validTxId}</span>.
                </>
              ) : null}
            </p>
          </div>
        </div>
      ) : null}
      {autoVerifyState === "pending" ||
      autoVerifyState === "verifying" ||
      autoVerifyState === "rate_limited" ? (
        <div
          role="status"
          data-testid="wompi-return-pending"
          className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm print:hidden"
        >
          <Clock className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold text-foreground">
              {autoVerifyState === "pending"
                ? "Wompi está procesando tu transacción"
                : "Estamos verificando tu pago con Wompi"}
            </p>
            <p className="mt-1 text-muted-foreground">
              {autoVerifyState === "rate_limited"
                ? "Recibimos varias consultas seguidas. Espera unos segundos y vuelve a consultar desde el panel de pagos."
                : "En medios como PSE o Nequi la confirmación puede tomar unos segundos. No vuelvas a pagar mientras validamos el resultado oficial."}
            </p>
            <WompiPendingRefresh
              active={autoVerifyState === "pending" || autoVerifyState === "verifying"}
            />
          </div>
        </div>
      ) : null}
      {autoVerifyState === "declined" ? (
        <div
          role="alert"
          data-testid="wompi-return-declined"
          className="flex items-start gap-3 rounded-xl border border-warning bg-card p-4 text-sm print:hidden"
        >
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold text-foreground">Wompi no aprobó esta transacción</p>
            <p className="mt-1 text-muted-foreground">
              No se realizó ningún cobro sobre este intento. Puedes intentarlo de nuevo o elegir
              otro medio de pago en el panel inferior.
            </p>
          </div>
        </div>
      ) : null}
      {autoVerifyState === "mismatch" ? (
        <div
          role="alert"
          data-testid="wompi-return-mismatch"
          className="flex items-start gap-3 rounded-xl border border-warning bg-card p-4 text-sm print:hidden"
        >
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold text-foreground">
              No pudimos asociar esa transacción a este pedido
            </p>
            <p className="mt-1 text-muted-foreground">
              Usa el botón «Consultar estado en Wompi» en el panel de pagos para validar el último
              intento oficial de esta orden.
            </p>
          </div>
        </div>
      ) : null}
      {query.pago === "pendiente" ? (
        <p
          role="status"
          className="rounded-xl border border-warning bg-card p-4 text-sm print:hidden"
        >
          Tu pedido quedó registrado, pero el método de pago inicial no pudo abrirse. Selecciona un
          medio disponible abajo para completar el pago sin perder tu reserva.
        </p>
      ) : null}
      {query.pago === "iniciado" ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-card p-4 text-sm print:hidden"
        >
          Intento de pago registrado. Revisa el estado y las instrucciones en el panel de pagos.
        </p>
      ) : null}
      {query.verificado === "1" ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-card p-4 text-sm print:hidden"
        >
          Consultamos el estado de la transacción con Wompi y actualizamos el comprobante.
        </p>
      ) : null}

      <ReceiptPaymentPanel
        token={token}
        operationId={randomUUID()}
        orderNumber={receipt.orderNumber}
        attempts={attempts}
        wompiAccounts={credentials.items
          .filter((credential) => credential.provider === "wompi" && !credential.revokedAt)
          .map((credential, index) => ({
            id: credential.id,
            accountName: `Cuenta Wompi ${index + 1}`,
          }))}
        codEnabled={codEnabled}
        bankTransferInstructions={getBankTransferInstructions()}
        storeCreditAvailableCents={
          credit?.active && BigInt(credit.availableCents) > 0n ? credit.availableCents : null
        }
        allowNewPayment={allowNewPayment}
        uncommittedCents={uncommittedCents}
        resumableWompiAttemptId={resumableWompiAttemptId}
        wompiWidgetPayload={wompiWidgetPayload}
        autoOpenWompi={autoOpenWompi}
        externalId={validTxId ?? ""}
        paymentStatus={receipt.paymentStatus}
      />

      <section className="mnt-store-surface grid gap-5 rounded-[24px] border border-border/80 p-6 sm:grid-cols-2 print:rounded-xl print:shadow-none">
        <div className="min-w-0">
          <h2 className="font-semibold">Cliente y contacto</h2>
          <p className="mt-2 text-sm break-words">{receipt.recipientNameSnapshot}</p>
          <p className="mt-1 text-sm break-all text-muted-foreground">{receipt.emailSnapshot}</p>
          <p className="mt-1 text-sm text-muted-foreground">{receipt.phoneE164Snapshot}</p>
        </div>
        <div className="min-w-0">
          <h2 className="font-semibold">
            {receipt.fulfillmentMethod === "CLICK_COLLECT"
              ? "Recogida en sede"
              : receipt.fulfillmentMethod === "LOCAL_DELIVERY"
                ? "Envío propio en Bogotá"
                : "Dirección de envío"}
          </h2>
          {receipt.pickupLocationName ? (
            <p className="mt-2 text-sm font-medium">{receipt.pickupLocationName}</p>
          ) : receipt.shippingCarrierName ? (
            <p className="mt-2 text-sm font-medium">
              Transportadora: {receipt.shippingCarrierName}
            </p>
          ) : null}
          <p className="mt-2 text-sm break-words text-muted-foreground">{address}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Promesa máxima: {formatSentenceDate(receipt.deliveryPromiseAt)}.
          </p>
        </div>
        <div className="min-w-0">
          <h2 className="font-semibold">Estado financiero</h2>
          <p className="mt-2 text-sm font-medium">{paymentStatusLabels[receipt.paymentStatus]}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Estado del pedido: {orderStatusLabels[receipt.orderStatus]}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {receipt.paymentStatus === "UNPAID" || receipt.paymentStatus === "FAILED"
              ? "Este documento no acredita ningún cobro."
              : "Consulta el detalle de pagos asociado a tu orden."}
          </p>
        </div>
        <div className="min-w-0">
          <h2 className="font-semibold">Régimen</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {receipt.taxRegime === "NO_RESPONSABLE_IVA"
              ? "No responsable de IVA"
              : "Responsable de IVA"}
          </p>
        </div>
      </section>

      <section
        aria-label="Detalle del comprobante"
        className="mnt-store-surface overflow-hidden rounded-[24px] border border-border/80 print:rounded-xl print:shadow-none"
      >
        <ul className="divide-y divide-border">
          {receipt.items.map((item) => (
            <li key={item.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-semibold">{item.titleSnapshot}</h2>
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    Ref. {item.skuSnapshot}
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground tabular-nums">
                    {item.quantity} × {formatCopCents(item.unitPriceCents)}
                  </p>
                </div>
                <p className="shrink-0 font-semibold whitespace-nowrap tabular-nums">
                  {formatCopCents(item.totalCents)}
                </p>
              </div>
              {BigInt(item.discountCents) > 0n ? (
                <p className="mt-2 text-sm text-success tabular-nums">
                  Descuentos: −{formatCopCents(item.discountCents)}
                </p>
              ) : null}
              <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
                {item.taxLines.map((line) => (
                  <li key={line.id}>
                    {line.taxGroupName} · tarifa aplicada{" "}
                    {formatPercentageBps(BigInt(line.appliedRateBps))} · base{" "}
                    {formatCopCents(line.taxableBaseCents)} · IVA {formatCopCents(line.taxCents)}
                    {line.uvtLimit !== null ? ` · tope ${line.uvtLimit} UVT (${line.uvtYear})` : ""}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <dl className="space-y-3 border-t border-border bg-secondary/30 p-5 text-sm tabular-nums">
          <div className="flex items-baseline justify-between gap-4">
            <dt>Subtotal</dt>
            <dd className="shrink-0 whitespace-nowrap">{formatCopCents(receipt.subtotalCents)}</dd>
          </div>
          {BigInt(receipt.discountCents) > 0n ? (
            <div className="flex items-baseline justify-between gap-4 text-success">
              <dt>
                Descuentos
                {receipt.couponCodeSnapshot ? ` (cupón ${receipt.couponCodeSnapshot})` : ""}
              </dt>
              <dd className="shrink-0 whitespace-nowrap">
                −{formatCopCents(receipt.discountCents)}
              </dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between gap-4">
            <dt>IVA</dt>
            <dd className="shrink-0 whitespace-nowrap">{formatCopCents(receipt.taxCents)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt>
              Envío
              {receipt.shippingCarrierName ? ` (${receipt.shippingCarrierName})` : ""}
            </dt>
            <dd className="shrink-0 whitespace-nowrap">{formatCopCents(receipt.shippingCents)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3 text-lg font-bold sm:text-xl">
            <dt className="min-w-0">Total del pedido</dt>
            <dd className="shrink-0 whitespace-nowrap tabular-nums">
              {formatCopCents(receipt.totalCents)}
            </dd>
          </div>
        </dl>
      </section>

      {acceptedInvoice ? (
        <section
          aria-labelledby="fiscal-documents"
          className="space-y-3 rounded-xl border border-border bg-card p-5 text-sm"
        >
          <h2 id="fiscal-documents" className="font-semibold">
            Documentos electrónicos aceptados por DIAN
          </h2>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">Factura electrónica {acceptedInvoice.fullNumber}</p>
              <p className="mt-1 font-mono text-xs break-all text-muted-foreground">
                CUFE: {acceptedInvoice.cufe}
              </p>
            </div>
            <a
              href={`/api/recibos/${encodeURIComponent(token)}/documentos/invoice/${acceptedInvoice.id}`}
              className="font-medium text-primary underline print:hidden"
            >
              Descargar XML firmado
            </a>
          </div>
          {acceptedInvoice.creditNotes.map((note) => (
            <div
              key={note.id}
              className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"
            >
              <div>
                <p className="font-medium">Nota crédito {note.fullNumber}</p>
                <p className="mt-1 font-mono text-xs break-all text-muted-foreground">
                  CUDE: {note.cude}
                </p>
              </div>
              <a
                href={`/api/recibos/${encodeURIComponent(token)}/documentos/credit-note/${note.id}`}
                className="font-medium text-primary underline print:hidden"
              >
                Descargar nota crédito XML
              </a>
            </div>
          ))}
        </section>
      ) : null}

      <section className="rounded-xl border border-border bg-card p-5 text-sm leading-6 text-muted-foreground">
        <h2 className="font-semibold text-foreground">Comprobante de compra no fiscal</h2>
        <p className="mt-2">
          Documento emitido como constancia de la orden y sus condiciones comerciales. No es factura
          electrónica de venta ni documento equivalente de facturación DIAN. Los valores fueron
          verificados contra los registros oficiales de tu compra. Para compras a distancia
          elegibles cuentas con 5 días hábiles desde la entrega para ejercer el derecho de retracto
          (Ley 1480 de 2011).
        </p>
        {receipt.deliveryNotesSnapshot ? (
          <p className="mt-2">Notas registradas: {receipt.deliveryNotesSnapshot}</p>
        ) : null}
      </section>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm font-medium print:hidden">
        {customerId && order?.customerId === customerId ? (
          <Link
            href={`/mi-cuenta/pedidos/${receipt.orderId}`}
            className="inline-flex min-h-11 items-center text-primary sm:min-h-0 hover-fine:underline"
          >
            Ver seguimiento y posventa del pedido
          </Link>
        ) : (
          <Link
            href={`/pedido/${encodeURIComponent(token)}`}
            prefetch={false}
            className="inline-flex min-h-11 items-center text-primary sm:min-h-0 hover-fine:underline"
          >
            Seguimiento y posventa del pedido
          </Link>
        )}
        <Link
          href="/legal/retracto-y-devoluciones"
          className="inline-flex min-h-11 items-center text-primary sm:min-h-0 hover-fine:underline"
        >
          Retracto y devoluciones
        </Link>
        <Link
          href="/productos"
          className="inline-flex min-h-11 items-center text-primary sm:min-h-0 hover-fine:underline"
        >
          Seguir comprando
        </Link>
        <Link
          href="/ayuda"
          className="inline-flex min-h-11 items-center text-primary sm:min-h-0 hover-fine:underline"
        >
          Centro de ayuda
        </Link>
      </div>
    </div>
  );
}
