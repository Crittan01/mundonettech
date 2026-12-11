"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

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
