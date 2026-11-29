"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const WhatsAppFloatingWidget = dynamic(
  () =>
    import("@/components/layout/whatsapp-floating-widget").then(({ default: Widget }) => Widget),
  { ssr: false },
);

function isCatalogOrPdpRoute(pathname: string): boolean {
  return (
    pathname === "/productos" ||
    pathname.startsWith("/categoria/") ||
    pathname.startsWith("/marca/") ||
    pathname.startsWith("/producto/")
  );
}

export function WhatsAppFloatingButton({
  whatsappE164,
  enabled,
  defaultMessage,
  productMessageTemplate,
}: {
  readonly whatsappE164: string | null;
  readonly enabled: boolean;
  readonly defaultMessage: string;
  readonly productMessageTemplate: string;
}) {
  const pathname = usePathname() ?? "";
  const [mountWidget, setMountWidget] = useState(false);
  const eligible = enabled && Boolean(whatsappE164) && isCatalogOrPdpRoute(pathname);

  useEffect(() => {
    if (!eligible || mountWidget) return;
    if (typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(() => setMountWidget(true), { timeout: 2500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = window.setTimeout(() => setMountWidget(true), 1200);
    return () => window.clearTimeout(timer);
  }, [eligible, mountWidget]);

  if (!eligible || !mountWidget || !whatsappE164) return null;

  return (
    <WhatsAppFloatingWidget
      pathname={pathname}
      whatsappE164={whatsappE164}
      defaultMessage={defaultMessage}
      productMessageTemplate={productMessageTemplate}
    />
  );
}
