import { hasAdminPermission } from "@mundonettech/core";
import { OperationalHealthService } from "@mundonettech/db";
import {
  Activity,
  AlertTriangle,
  Database,
  HardDriveDownload,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";

import { HealthUptimeStrip } from "@/components/admin/charts/health-uptime-strip";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { getDatabase } from "@/lib/db";
import { getIntegrationEnvironment } from "@/lib/integrations";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Salud y recuperación" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");
const statusLabels = {
  HEALTHY: "Saludable",
  DEGRADED: "Degradada",
  CRITICAL: "Crítica",
  RUNNING: "En ejecución",
  SUCCEEDED: "Exitosa",
  FAILED: "Fallida",
} as const;
const failureLabels = {
  AUTH_SCHEMA_MISSING: "La base de origen no contiene el esquema auth o la tabla auth.users.",
  BACKUP_EVIDENCE_FAILED: "No fue posible sellar la evidencia final del respaldo.",
  BACKUP_HASH_MISMATCH: "El hash del objeto cifrado no coincide con el manifiesto.",
  BACKUP_MANIFEST_EMPTY: "El manifiesto del respaldo está vacío.",
  BACKUP_MANIFEST_INVALID: "El manifiesto del respaldo no tiene un formato JSON/UTF-8 válido.",
  BACKUP_MANIFEST_MISMATCH: "El manifiesto no coincide con la evidencia persistida.",
  BACKUP_MANIFEST_TOO_LARGE: "El manifiesto del respaldo supera el tamaño máximo permitido.",
  BACKUP_NOT_FOUND: "No existe un respaldo cifrado exitoso disponible.",
  BACKUP_NOT_FRESH: "El respaldo superó la ventana de vigencia de 36 horas.",
  BACKUP_OBJECT_EMPTY: "El objeto cifrado descargado desde R2 está vacío.",
  BACKUP_SIZE_MISMATCH: "El tamaño del objeto cifrado no coincide con el manifiesto.",
  BACKUP_STALE_RUN: "La ejecución de respaldo superó su tiempo máximo permitido.",
  CONCURRENT_RUN_ACTIVE: "Ya existe una ejecución de recuperación activa para este ambiente.",
  DATABASE_CONFIGURATION_INVALID: "La configuración de conexión PostgreSQL es inválida.",
  DATABASE_RLS_TRIGGER_MISSING:
    "La base de datos de origen no tiene activo el disparador de seguridad RLS.",
  DATABASE_SCHEMA_EMPTY: "El esquema de la base de datos de origen está incompleto.",
  DATABASE_VERSION_UNSUPPORTED: "El respaldo exige PostgreSQL 17 o superior.",
  DR_BUCKET_COVERAGE_INCOMPLETE: "La cobertura, inventario o lectura de buckets es incompleta.",
  DR_DATABASE_VERSION_UNSUPPORTED: "El servidor aislado de DR exige PostgreSQL 17 o superior.",
  DR_EVIDENCE_FAILED: "No fue posible sellar la evidencia final del simulacro DR.",
  DR_MIGRATIONS_INVALID: "El historial de migraciones restaurado está incompleto.",
  DR_SCHEMA_MISMATCH: "La restauración no reproduce exactamente las relaciones public y auth.",
  DR_STALE_RUN: "El simulacro DR superó su tiempo máximo permitido.",
  DR_TARGET_NOT_ISOLATED: "El destino de DR no está aislado de la base de datos de origen.",
  GPG_DECRYPTION_FAILED: "GPG no pudo descifrar con la credencial configurada.",
  GPG_ENCRYPTION_FAILED: "GPG no completó el cifrado del flujo.",
  GPG_PASSPHRASE_CONFIGURATION_INVALID: "La configuración de la frase secreta GPG es inválida.",
  PG_DUMP_FAILED: "PostgreSQL no completó el volcado.",
  PG_RESTORE_FAILED: "PostgreSQL no completó la restauración transaccional.",
  POSTGRES_RUNNER_INVALID: "El ejecutor de herramientas PostgreSQL configurado no es válido.",
  R2_BUCKET_ACCESS_FAILED: "Al menos un bucket configurado no está accesible.",
  R2_BUCKET_COVERAGE_MISMATCH: "Los buckets configurados no coinciden con los descubiertos en R2.",
  R2_BUCKET_DISCOVERY_FAILED: "No fue posible descubrir los buckets visibles en R2.",
  R2_BUCKET_OBJECT_INVALID: "R2 devolvió un objeto sin clave verificable.",
  R2_BUCKET_PAGINATION_INVALID: "R2 devolvió un cursor de paginación inválido.",
  R2_BUCKET_READ_FAILED: "No fue posible verificar la lectura de objetos en R2.",
  R2_CONFIGURATION_INVALID: "La configuración o separación de credenciales R2 es inválida.",
  R2_MULTIPART_UPLOAD_FAILED: "La carga en múltiples partes cifrada hacia R2 falló y fue abortada.",
  RECOVERY_ENVIRONMENT_INVALID: "Los parámetros de entorno de recuperación son inválidos.",
  RECOVERY_STREAM_FAILED: "Un flujo de respaldo o restauración se cerró de forma inesperada.",
  RECOVERY_UNEXPECTED_FAILURE: "Se produjo un fallo inesperado durante el procedimiento.",
} as const satisfies Record<string, string>;

const defaultFailureMessage =
  "Fallo operativo registrado. Revisa el código en la bitácora del servidor.";

function describeFailure(code: string): string {
  if (Object.hasOwn(failureLabels, code)) {
    return failureLabels[code as keyof typeof failureLabels];
  }
  return defaultFailureMessage;
}

function date(value: string | null): string {
  return value ? dateFormatter.format(new Date(value)) : "Sin evidencia";
}

export default async function HealthPage() {
  const session = await requireAdminPage("audit:read");
  const dashboard = await new OperationalHealthService(getDatabase()).dashboard(
    session.profile.id,
    getIntegrationEnvironment(),
  );
  const { snapshot } = dashboard;
  const latestBackup = dashboard.backups[0];
  const latestDrill = dashboard.drills[0];
  const drillCritical =
    latestDrill?.status === "FAILED" ||
    (dashboard.nextDrillDueAt !== null &&
      new Date(snapshot.capturedAt).getTime() - new Date(dashboard.nextDrillDueAt).getTime() >
        24 * 60 * 60 * 1000);
  const cards = [
    {
      label: "Base de datos",
      value: snapshot.databaseReady ? "Apta" : "No apta",
      tone: snapshot.databaseReady ? ("success" as const) : ("destructive" as const),
      icon: Database,
    },
    {
      label: "Eventos pendientes",
      value: numberFormatter.format(snapshot.pendingOutbox),
      tone: snapshot.pendingOutbox === 0 ? ("success" as const) : ("warning" as const),
      icon: Activity,
    },
    {
      label: "Eventos fallidos",
      value: numberFormatter.format(snapshot.failedOutbox),
      tone: snapshot.failedOutbox === 0 ? ("success" as const) : ("destructive" as const),
      icon: AlertTriangle,
    },
    {
      label: "Respaldo ≤ 36 h",
      value: snapshot.backupFresh ? "Vigente" : "Requiere acción",
      tone:
        snapshot.backupFresh && latestBackup?.status !== "FAILED"
          ? ("success" as const)
          : ("destructive" as const),
      icon: HardDriveDownload,
    },
    {
      label: "DR mensual",
      value: snapshot.drillCurrent ? "Vigente" : "Requiere acción",
      tone: snapshot.drillCurrent
        ? ("success" as const)
        : drillCritical
          ? ("destructive" as const)
          : ("warning" as const),
      icon: RefreshCw,
    },
  ] as const;
  const canReadUsers = hasAdminPermission(session.profile.role, "users:read");
  const canReadOwnSecurity = hasAdminPermission(session.profile.role, "security:read_own");

  const timelineEntries = dashboard.recentSnapshots.map((record) => ({
    id: record.id,
    capturedLabel: date(record.capturedAt),
    status: record.status,
    statusLabel: statusLabels[record.status],
    pendingOutbox: record.pendingOutbox,
    failedOutbox: record.failedOutbox,
    backupFresh: record.backupFresh,
    drillCurrent: record.drillCurrent,
  }));

  const bucketColumns: AdminDataTableColumn[] = [
    { key: "bucket", header: "Bucket", sortable: true, hideOnMobile: true },
    { key: "accessible", header: "Acceso", sortable: true, hideOnMobile: true },
    { key: "objectCount", header: "Objetos", align: "right", mono: true, sortable: true },
    { key: "readVerified", header: "Lectura", sortable: true, hideOnMobile: true },
  ];

  const snapshotColumns: AdminDataTableColumn[] = [
    { key: "capturedAt", header: "Captura", sortable: true, hideOnMobile: true },
    { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
    {
      key: "pendingOutbox",
      header: "Pendientes",
      align: "right",
      mono: true,
      sortable: true,
      hideOnMobile: true,
    },
    {
      key: "failedOutbox",
      header: "Fallidos",
      align: "right",
      mono: true,
      sortable: true,
      hideOnMobile: true,
    },
    { key: "backupFresh", header: "Respaldo", sortable: true },
    { key: "drillCurrent", header: "DR", sortable: true },
  ];

  const snapshotRows: AdminDataTableRow[] = dashboard.recentSnapshots.map((record) => {
    const capturedLabel = date(record.capturedAt);
    const statusLabel = statusLabels[record.status];
    return {
      id: record.id,
      cells: {
        capturedAt: capturedLabel,
        status: <AdminStatusBadge status={record.status} label={statusLabel} dot />,
        pendingOutbox: numberFormatter.format(record.pendingOutbox),
        failedOutbox: numberFormatter.format(record.failedOutbox),
        backupFresh: (
          <AdminStatusBadge
            status={record.backupFresh ? "VERIFIED" : "EXPIRED"}
            label={record.backupFresh ? "Vigente" : "Vencido"}
          />
        ),
        drillCurrent: (
          <AdminStatusBadge
            status={record.drillCurrent ? "VERIFIED" : "PENDING"}
            label={record.drillCurrent ? "Vigente" : "Pendiente"}
          />
        ),
      },
      sortValues: {
        capturedAt: new Date(record.capturedAt).getTime(),
        status: statusLabel,
        pendingOutbox: record.pendingOutbox,
        failedOutbox: record.failedOutbox,
        backupFresh: record.backupFresh ? 1 : 0,
        drillCurrent: record.drillCurrent ? 1 : 0,
      },
      mobileTitle: capturedLabel,
      mobileSubtitle: `Pendientes: ${numberFormatter.format(record.pendingOutbox)} · Fallidos: ${numberFormatter.format(record.failedOutbox)}`,
      mobileBadge: <AdminStatusBadge status={record.status} label={statusLabel} dot />,
    };
  });

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Observabilidad sin telemetría por visita cruda"
        title="Salud operativa y recuperación"
        description="Sondas, contadores agregados y evidencia inmutable de respaldos cifrados y restauraciones. Las alertas operativas se gestionan desde Notificaciones con permisos de auditoría."
        badge={
          <AdminStatusBadge status={snapshot.status} label={statusLabels[snapshot.status]} dot />
        }
        links={
          <>
            <Link
              className="inline-flex min-h-8 items-center rounded-lg border border-border bg-secondary px-3 text-xs font-semibold text-primary transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
              href="/admin/auditoria"
            >
              Consultar registros de auditoría
            </Link>
            {canReadUsers ? (
              <Link
                className="inline-flex min-h-8 items-center rounded-lg border border-border bg-secondary px-3 text-xs font-semibold text-primary transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
                href="/admin/usuarios"
              >
                Administrar usuarios
              </Link>
            ) : null}
            {canReadOwnSecurity ? (
              <Link
                className="inline-flex min-h-8 items-center rounded-lg border border-border bg-secondary px-3 text-xs font-semibold text-primary transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
                href="/admin/seguridad"
              >
                Configurar mi seguridad y MFA
              </Link>
            ) : null}
          </>
        }
      />

      <section
        role={snapshot.status === "HEALTHY" ? "status" : "alert"}
        className={`rounded-xl border bg-card p-4 shadow-2xs sm:p-5 ${
          snapshot.status === "HEALTHY"
            ? "border-border/80"
            : snapshot.status === "DEGRADED"
              ? "border-warning/40"
              : "border-destructive"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${
                snapshot.status === "HEALTHY"
                  ? "bg-success text-success-foreground"
                  : snapshot.status === "DEGRADED"
                    ? "bg-warning text-warning-foreground"
                    : "bg-destructive text-destructive-foreground"
              }`}
            >
              <ShieldCheck className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold tracking-tight sm:text-lg">
                  Estado del sistema
                </h2>
                <AdminStatusBadge
                  status={snapshot.status}
                  label={statusLabels[snapshot.status]}
                  dot
                />
              </div>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Captura {date(snapshot.capturedAt)} · latencia de consulta{" "}
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {numberFormatter.format(snapshot.databaseLatencyMs)} ms
                </span>
                .
                {snapshot.status === "HEALTHY"
                  ? " Todas las comprobaciones vigentes están dentro de sus umbrales."
                  : " Revisa las secciones siguientes y ejecuta el procedimiento indicado antes de promover cambios."}
              </p>
            </div>
          </div>
          <Link
            href="/admin/notificaciones"
            className="inline-flex min-h-9 items-center rounded-lg border border-border bg-secondary px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
          >
            Revisar alertas accionables
          </Link>
        </div>
      </section>

      <section
        aria-label="Resumen de salud"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
      >
        {cards.map((card, index) => {
          const Icon = card.icon;
          const isLastOdd = cards.length % 2 === 1 && index === cards.length - 1;
          return (
            <AdminKpiCard
              key={card.label}
              label={card.label}
              value={card.value}
              tone={card.tone}
              className={isLastOdd ? "sm:col-span-2 lg:col-span-1" : undefined}
              icon={<Icon className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />}
            />
          );
        })}
      </section>

      <AdminTabs
        ariaLabel="Secciones de salud y recuperación"
        sticky
        tabs={[
          {
            id: "respaldos-dr",
            label: "Respaldos y simulacros DR",
            badge: dashboard.backups.length + dashboard.drills.length,
            content: (
              <div className="space-y-6">
                <section aria-labelledby="backup-history" className="space-y-4">
                  <div>
                    <h2 id="backup-history" className="text-lg font-bold tracking-tight">
                      Respaldos recientes
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Últimos {numberFormatter.format(dashboard.backups.length)} respaldos (ventana
                      de los 5 más recientes) · Último éxito:{" "}
                      {date(snapshot.latestSuccessfulBackupAt)}
                      {latestBackup?.failureCode
                        ? ` · Último fallo: ${describeFailure(latestBackup.failureCode)}`
                        : ""}
                    </p>
                  </div>
                  {dashboard.backups.length === 0 ? (
                    <AdminEmptyState>
                      No existe evidencia de respaldos. Ejecuta el procedimiento antes de continuar.
                    </AdminEmptyState>
                  ) : (
                    <div className="space-y-4">
                      {dashboard.backups.map((backup) => (
                        <AdminCard
                          key={backup.id}
                          headingId={`backup-run-${backup.id}`}
                          headingLevel="h3"
                          title="Respaldo cifrado"
                          badge={
                            <AdminStatusBadge
                              status={backup.status}
                              label={statusLabels[backup.status]}
                              dot
                            />
                          }
                          actions={
                            <p className="text-xs font-medium text-muted-foreground">
                              {date(backup.startedAt)}
                            </p>
                          }
                        >
                          <dl className="grid gap-3 text-sm sm:grid-cols-3">
                            <div>
                              <dt className="text-muted-foreground">Finalizó</dt>
                              <dd className="mt-1">{date(backup.completedAt)}</dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Bytes cifrados</dt>
                              <dd className="mt-1 font-mono tabular-nums">
                                {backup.byteSize
                                  ? numberFormatter.format(BigInt(backup.byteSize))
                                  : "—"}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Esquema auth</dt>
                              <dd className="mt-1">
                                {backup.authSchemaVerified ? "Verificado" : "No verificado"}
                              </dd>
                            </div>
                          </dl>
                          {backup.failureCode ? (
                            <p className="mt-4 text-sm text-destructive">
                              {describeFailure(backup.failureCode)}
                            </p>
                          ) : null}
                          {backup.buckets.length > 0 ? (
                            <ul
                              aria-label="Cobertura de buckets"
                              className="mt-4 flex flex-wrap gap-2 text-xs"
                            >
                              {backup.buckets.map((bucket) => (
                                <li key={bucket.bucketName}>
                                  <AdminStatusBadge
                                    status={bucket.accessible ? "VERIFIED" : "FAILED"}
                                    label={`${bucket.bucketName}: ${bucket.accessible ? "accesible" : "sin acceso"}`}
                                  />
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-4 text-xs text-muted-foreground">
                              Sin verificación de buckets registrada en esta corrida.
                            </p>
                          )}
                        </AdminCard>
                      ))}
                    </div>
                  )}
                </section>

                <section aria-labelledby="dr-history" className="space-y-4">
                  <div>
                    <h2 id="dr-history" className="text-lg font-bold tracking-tight">
                      Simulacros de recuperación
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Últimos {numberFormatter.format(dashboard.drills.length)} simulacros (ventana
                      de los 5 más recientes) · Último éxito:{" "}
                      {date(snapshot.latestSuccessfulDrillAt)} · próximo vencimiento:{" "}
                      {date(dashboard.nextDrillDueAt)}
                    </p>
                  </div>
                  {dashboard.drills.length === 0 ? (
                    <AdminEmptyState>
                      No existe evidencia de restauración. Programa el primer simulacro mensual.
                    </AdminEmptyState>
                  ) : (
                    <div className="space-y-4">
                      {dashboard.drills.map((drill, index) => {
                        const drillBucketRows: AdminDataTableRow[] = drill.buckets.map((bucket) => {
                          const accessLabel = bucket.accessible ? "Verificado" : "Fallido";
                          const readLabel =
                            bucket.objectCount === "0"
                              ? "Vacío; no aplica"
                              : bucket.readVerified
                                ? "Verificada"
                                : "No verificada";
                          return {
                            id: `${drill.id}-${bucket.bucketName}`,
                            cells: {
                              bucket: bucket.bucketName,
                              accessible: (
                                <AdminStatusBadge
                                  status={bucket.accessible ? "VERIFIED" : "FAILED"}
                                  label={accessLabel}
                                  dot
                                />
                              ),
                              objectCount: bucket.objectCount
                                ? numberFormatter.format(BigInt(bucket.objectCount))
                                : "—",
                              readVerified: readLabel,
                            },
                            sortValues: {
                              bucket: bucket.bucketName,
                              accessible: accessLabel,
                              objectCount: bucket.objectCount ? BigInt(bucket.objectCount) : -1n,
                              readVerified: readLabel,
                            },
                            mobileTitle: bucket.bucketName,
                            mobileSubtitle: `Lectura: ${readLabel}`,
                            mobileBadge: (
                              <AdminStatusBadge
                                status={bucket.accessible ? "VERIFIED" : "FAILED"}
                                label={accessLabel}
                                dot
                              />
                            ),
                          };
                        });

                        return (
                          <AdminCard
                            key={drill.id}
                            headingId={`dr-drill-${drill.id}`}
                            headingLevel="h3"
                            title="Simulacro de restauración"
                            badge={
                              <AdminStatusBadge
                                status={drill.status}
                                label={statusLabels[drill.status]}
                                dot
                              />
                            }
                            actions={
                              <p className="text-xs font-medium text-muted-foreground">
                                {date(drill.startedAt)}
                              </p>
                            }
                          >
                            <p className="text-sm text-muted-foreground">
                              {numberFormatter.format(drill.verifiedRelationCount)}{" "}
                              {drill.verifiedRelationCount === 1
                                ? "relación verificada"
                                : "relaciones verificadas"}{" "}
                              · auth {drill.authSchemaVerified ? "verificado" : "no verificado"} ·
                              siguiente ejercicio {date(drill.nextDueAt)}
                            </p>
                            {drill.failureCode ? (
                              <p className="mt-4 text-sm text-destructive">
                                {describeFailure(drill.failureCode)}
                              </p>
                            ) : null}
                            {drill.buckets.length > 0 ? (
                              <div className="mt-4">
                                <AdminDataTable
                                  caption="Verificación del 100 % de los buckets"
                                  ariaLabel={`Verificación de buckets del simulacro ${index + 1}`}
                                  minWidthClass="min-w-[560px]"
                                  columns={bucketColumns}
                                  rows={drillBucketRows}
                                />
                              </div>
                            ) : (
                              <p className="mt-4 text-xs text-muted-foreground">
                                La corrida finalizó antes de inventariar los buckets.
                              </p>
                            )}
                          </AdminCard>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            ),
          },
          {
            id: "historial",
            label: "Historial de salud",
            badge: dashboard.recentSnapshots.length,
            content: (
              <div className="space-y-6">
                {timelineEntries.length > 0 ? (
                  <HealthUptimeStrip entries={timelineEntries} />
                ) : null}

                <section aria-labelledby="health-history" className="space-y-4">
                  <div>
                    <h2 id="health-history" className="text-lg font-bold tracking-tight">
                      Capturas agregadas recientes
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Últimas {numberFormatter.format(dashboard.recentSnapshots.length)} capturas
                      agregadas (ventana de las 12 más recientes).
                    </p>
                  </div>
                  {dashboard.recentSnapshots.length === 0 ? (
                    <AdminEmptyState>
                      Todavía no hay capturas agregadas de salud registradas.
                    </AdminEmptyState>
                  ) : (
                    <AdminDataTable
                      caption="Historial de salud sin eventos individuales ni PII"
                      ariaLabel="Tabla de capturas agregadas de salud"
                      minWidthClass="min-w-[720px]"
                      columns={snapshotColumns}
                      rows={snapshotRows}
                    />
                  )}
                </section>
              </div>
            ),
          },
          {
            id: "procedimiento",
            label: "Procedimiento operativo",
            content: (
              <AdminCard title="Procedimiento operativo" headingId="recovery-runbook">
                <ol className="list-decimal space-y-3 pl-6 text-sm leading-6 text-muted-foreground">
                  <li>
                    Programa <code className="font-mono text-foreground">pnpm backup:create</code>{" "}
                    al menos cada 24 horas y{" "}
                    <code className="font-mono text-foreground">pnpm dr:drill</code> mensualmente en
                    el ambiente aislado correspondiente.
                  </li>
                  <li>
                    Si una corrida falla, conserva su código, valida credenciales y conectividad sin
                    imprimir secretos y repite el comando. Nunca restaures sobre la base de origen.
                  </li>
                  <li>
                    Una ejecución exitosa no sustituye las aprobaciones de lanzamiento. Verifica
                    también las sondas{" "}
                    <code className="font-mono text-foreground">/api/health/live</code> y{" "}
                    <code className="font-mono text-foreground">/api/health/ready</code>.
                  </li>
                </ol>
              </AdminCard>
            ),
          },
        ]}
      />
    </div>
  );
}
