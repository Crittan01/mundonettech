"use client";

import type { WompiWidgetPayload } from "@mundonettech/integrations";
import { ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

interface WompiWidgetResult {
  readonly transaction?: {
    readonly id?: unknown;
  } | null;
}

interface WompiWidgetInstance {
  open(callback: (result: WompiWidgetResult) => void): void;
}

interface WompiWidgetConfig {
  readonly currency: "COP";
  readonly amountInCents: number;
  readonly reference: string;
  readonly publicKey: string;
  readonly signature: { readonly integrity: string };
  readonly expirationTime: string;
  readonly redirectUrl?: string;
  readonly customerData?: WompiWidgetPayload["customerData"];
}

type WompiWidgetConstructor = new (config: WompiWidgetConfig) => WompiWidgetInstance;

declare global {
  interface Window {
    WidgetCheckout?: WompiWidgetConstructor;
  }
}

const WOMPI_WIDGET_SCRIPT_SRC = "https://checkout.wompi.co/widget.js";
const TRANSACTION_ID_PATTERN = /^[A-Za-z0-9_-]{3,128}$/;

function buildWidgetConfig(payload: WompiWidgetPayload): WompiWidgetConfig {
  const hasCustomerData = Object.keys(payload.customerData).length > 0;
  return {
    currency: payload.currency,
    amountInCents: payload.amountInCents,
    reference: payload.reference,
    publicKey: payload.publicKey,
    signature: { integrity: payload.signatureIntegrity },
    expirationTime: payload.expirationTime,
    ...(payload.redirectUrl ? { redirectUrl: payload.redirectUrl } : {}),
    ...(hasCustomerData ? { customerData: payload.customerData } : {}),
  };
}

export function WompiWidgetLauncher({
  receiptToken,
  payload,
  autoOpen = false,
}: {
  receiptToken: string;
  payload: WompiWidgetPayload;
  autoOpen?: boolean;
}) {
  const hydrated = useHydrated();
  const router = useRouter();
  const [scriptOutcome, setScriptOutcome] = useState<"idle" | "ready" | "error">("idle");
  const [phase, setPhase] = useState<"idle" | "open" | "closed" | "verifying" | "error">("idle");
  const autoOpenedRef = useRef(false);

  const scriptState: "loading" | "ready" | "error" = !hydrated
    ? "loading"
    : scriptOutcome !== "idle"
      ? scriptOutcome
      : typeof window !== "undefined" && typeof window.WidgetCheckout === "function"
        ? "ready"
        : "loading";

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (typeof window.WidgetCheckout === "function") return;

    let script = document.querySelector<HTMLScriptElement>(
      `script[src="${WOMPI_WIDGET_SCRIPT_SRC}"]`,
    );
    const onLoad = () => {
      setScriptOutcome(typeof window.WidgetCheckout === "function" ? "ready" : "error");
    };
    const onError = () => {
      setScriptOutcome("error");
    };

    if (!script) {
      script = document.createElement("script");
      script.src = WOMPI_WIDGET_SCRIPT_SRC;
      script.async = true;
      script.dataset.wompiWidget = "1";
      document.head.appendChild(script);
    }

    script.addEventListener("load", onLoad);
    script.addEventListener("error", onError);
    return () => {
      script?.removeEventListener("load", onLoad);
      script?.removeEventListener("error", onError);
    };
  }, []);

  const launchWidget = useCallback((): boolean => {
    if (typeof window === "undefined" || typeof window.WidgetCheckout !== "function") {
      return false;
    }
    const widget = new window.WidgetCheckout(buildWidgetConfig(payload));
    widget.open((result) => {
      const rawTxId = result?.transaction?.id;
      if (typeof rawTxId === "string" && TRANSACTION_ID_PATTERN.test(rawTxId)) {
        setPhase("verifying");
        router.replace(
          `/recibo/${encodeURIComponent(receiptToken)}?id=${encodeURIComponent(rawTxId)}`,
        );
        return;
      }
      setPhase("closed");
    });
    return true;
  }, [payload, receiptToken, router]);

  const handleOpenClick = useCallback(() => {
    try {
      setPhase("open");
      if (!launchWidget()) {
        setScriptOutcome("error");
        setPhase("error");
      }
    } catch {
      setPhase("error");
    }
  }, [launchWidget]);

  useEffect(() => {
    if (!autoOpen || !hydrated || scriptState !== "ready" || autoOpenedRef.current) return;
    autoOpenedRef.current = true;
    const timer = window.setTimeout(() => {
      try {
        if (!launchWidget()) {
          setScriptOutcome("error");
          setPhase("error");
        }
      } catch {
        setPhase("error");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autoOpen, hydrated, launchWidget, scriptState]);

  const busy = phase === "verifying" || (autoOpen && scriptState === "loading");

  return (
    <div
      data-testid="wompi-widget-launcher"
      data-wompi-reference={payload.reference}
      className="space-y-3 rounded-2xl border border-primary/25 bg-accent/35 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
            Pago seguro en línea con Wompi
          </p>
          <p className="text-xs leading-5 text-muted-foreground">
            {phase === "verifying"
              ? "Recibimos la respuesta de Wompi. Estamos verificando el pago en el servidor…"
              : scriptState === "error" || phase === "error"
                ? "No pudimos abrir la ventana integrada de Wompi en este navegador. Continúa en la página completa de Wompi sin perder tu pedido."
                : "Completa tu pago con tarjeta, PSE, Nequi o Bancolombia en la ventana oficial de Wompi; al terminar regresarás automáticamente a este comprobante."}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {scriptState !== "error" && phase !== "error" ? (
          <Button
            type="button"
            onClick={handleOpenClick}
            disabled={!hydrated || scriptState !== "ready" || phase === "verifying"}
            aria-busy={busy}
          >
            {busy ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                {phase === "verifying" ? "Verificando tu pago…" : "Cargando pasarela Wompi…"}
              </>
            ) : (
              "Pagar ahora con Wompi"
            )}
          </Button>
        ) : (
          <Button asChild>
            <a href={payload.hostedCheckoutUrl} rel="noopener noreferrer">
              Abrir página segura de Wompi
              <ExternalLink className="ml-2 size-4" aria-hidden="true" />
            </a>
          </Button>
        )}

        <a
          href={payload.hostedCheckoutUrl}
          rel="noopener noreferrer"
          data-testid="wompi-hosted-fallback"
          className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-primary underline-offset-4 sm:min-h-0 hover-fine:underline"
        >
          ¿No se abrió la ventana? Pagar en página completa
          <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
        </a>
      </div>

      {phase === "closed" ? (
        <p role="status" className="text-xs text-muted-foreground">
          Cerraste la ventana de Wompi sin finalizar la transacción. Puedes volver a abrirla cuando
          estés listo.
        </p>
      ) : null}
    </div>
  );
}

export function WompiPendingRefresh({
  active,
  maxCycles = 8,
  intervalMs = 4_000,
}: {
  active: boolean;
  maxCycles?: number;
  intervalMs?: number;
}) {
  const router = useRouter();
  const [cycles, setCycles] = useState(0);

  useEffect(() => {
    if (!active || cycles >= maxCycles) return;
    const timer = window.setTimeout(() => {
      setCycles((current) => current + 1);
      router.refresh();
    }, intervalMs);
    return () => window.clearTimeout(timer);
  }, [active, cycles, intervalMs, maxCycles, router]);

  if (!active) return null;

  return (
    <p className="mt-2 inline-flex items-center gap-2 text-xs text-muted-foreground">
      <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
      {cycles < maxCycles
        ? "Actualizando el estado de tu pago automáticamente…"
        : "Puedes usar el botón «Consultar estado en Wompi» abajo si el banco tarda unos segundos más."}
    </p>
  );
}
