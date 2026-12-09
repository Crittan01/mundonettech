import { AdminCard, AdminPageHeader, AdminStatusBadge } from "@/components/admin/ui";

export function ChannelConfigFallback({
  environment,
  isMissingMedia,
}: {
  readonly environment: string;
  readonly isMissingMedia: boolean;
}) {
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Mercado Libre MCO"
        title="Canales de venta"
        description={
          <>
            Ambiente activo: <span className="font-mono">{environment}</span>.
          </>
        }
        badge={<AdminStatusBadge label="Configuración pendiente" tone="warning" dot />}
      />
      <AdminCard
        title="Configuración previa requerida para canales externos"
        className="border-warning"
      >
        <p role="alert" className="text-sm text-muted-foreground">
          {isMissingMedia
            ? "Define NEXT_PUBLIC_MEDIA_BASE_URL (origen público de medios) para habilitar la gestión de publicaciones e imágenes de Mercado Libre."
            : `Configura INTEGRATION_CREDENTIAL_KEYS_${environment} e INTEGRATION_CREDENTIAL_ACTIVE_KEY_VERSION_${environment} para habilitar la bóveda de canales.`}
        </p>
      </AdminCard>
    </div>
  );
}
