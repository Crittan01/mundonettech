"use client";

import { Smartphone, X } from "lucide-react";
import Image from "next/image";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";

import { buildArShareUrl } from "@/lib/model-3d-studio";

export default function ArQrDialog({
  productName,
  onClose,
}: {
  readonly productName: string;
  readonly onClose: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    closeButtonRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    const shareUrl = typeof window !== "undefined" ? buildArShareUrl(window.location.href) : null;
    if (!shareUrl) {
      queueMicrotask(() => {
        if (active) setFailed(true);
      });
      return () => {
        active = false;
      };
    }
    void QRCode.toDataURL(shareUrl, {
      width: 224,
      margin: 2,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-ar-qr-title"
      data-testid="pdp-ar-qr-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-brand-surface/70 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6 text-center shadow-xl">
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label="Cerrar código QR de realidad aumentada"
          className="absolute top-3.5 right-3.5 inline-flex size-10 items-center justify-center rounded-full border border-border/80 bg-card text-muted-foreground outline-hidden transition-colors hover:border-primary/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>

        <div className="mx-auto inline-flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Smartphone className="size-5" aria-hidden="true" />
        </div>

        <div className="space-y-1">
          <h2 id="pdp-ar-qr-title" className="text-base font-semibold text-foreground">
            Ver en tu espacio (AR)
          </h2>
          <p className="text-xs leading-5 text-muted-foreground">
            Escanea este código con la cámara de tu celular para ubicar{" "}
            <span className="font-medium text-foreground">{productName}</span> a escala real en tu
            escritorio o habitación.
          </p>
        </div>

        <div className="mx-auto flex size-56 items-center justify-center rounded-xl border border-border/80 bg-background p-2">
          {qrDataUrl ? (
            <Image
              src={qrDataUrl}
              alt={`Código QR para abrir ${productName} en realidad aumentada`}
              width={208}
              height={208}
              unoptimized
              className="size-52 rounded-md"
            />
          ) : failed ? (
            <p role="alert" className="px-4 text-xs text-destructive">
              No pudimos generar el código QR en este navegador.
            </p>
          ) : (
            <p role="status" className="text-xs text-muted-foreground">
              Generando código QR…
            </p>
          )}
        </div>

        <p className="text-[11px] text-muted-foreground">
          Compatible con Android (ARCore) e iPhone / iPad (Quick Look), sin instalar apps.
        </p>
      </div>
    </div>
  );
}
