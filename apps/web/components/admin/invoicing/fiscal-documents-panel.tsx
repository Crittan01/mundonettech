"use client";

import { Download, FileText, Lock } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";

import { FiscalOperationForm } from "@/components/admin/fiscal-operation-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { formatCopCurrency } from "@/components/forms/numeric-utils";
import { Button } from "@/components/ui/button";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { useHydrated } from "@/lib/use-hydrated";

import {
  formatFiscalFailureMessage,
  queueSummary,
  shortFiscalHash,
  type SerializedFiscalDocument,
} from "./invoicing-presenters";

const numberFormatter = new Intl.NumberFormat("es-CO");

function FiscalDocumentSection({
  id,
  headingId,
  title,
  emptyTitle,
  emptyDescription,
  documents,
  total,
  page,
  canWrite,
  canReadOrders,
  recentMfa,
  hydrated,
  onSelect,
}: {
  readonly id: string;
  readonly headingId: string;
  readonly title: string;
  readonly emptyTitle: string;
  readonly emptyDescription: string;
  readonly documents: readonly SerializedFiscalDocument[];
  readonly total: number;
  readonly page: number;
  readonly canWrite: boolean;
  readonly canReadOrders: boolean;
  readonly recentMfa: boolean;
  readonly hydrated: boolean;
  readonly onSelect: (doc: SerializedFiscalDocument) => void;
}) {
  return (
    <AdminCard
      id={id}
      headingId={headingId}
      title={title}
      badge={<AdminStatusBadge label={numberFormatter.format(total)} tone="neutral" />}
      description={queueSummary(documents.length, total, page)}
    >
      {documents.length === 0 ? (
        <AdminEmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <ul className="space-y-3">
          {documents.map((doc) => {
            const canTransmit =
              canWrite && ["DRAFT", "UNCERTAIN", "TRANSMITTING"].includes(doc.status);
            const transmitKind =
              doc.kind === "invoice" ? "transmit-invoice" : "transmit-credit-note";
            return (
              <li
                key={doc.id}
                className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-foreground">
                        {doc.fullNumber} ·{" "}
                        {canReadOrders ? (
                          <Link
                            href={`/admin/pedidos/${doc.orderId}`}
                            className="text-primary underline-offset-4 hover:underline"
                          >
                            {doc.orderNumber}
                          </Link>
                        ) : (
                          doc.orderNumber
                        )}
                      </h3>
                      <AdminStatusBadge
                        status={doc.status}
                        label={doc.statusLabel}
                        dot
                        className="shrink-0 whitespace-nowrap"
                      />
                    </div>
                    {doc.maskedEmail || doc.maskedDocument ? (
                      <p className="text-sm text-muted-foreground">
                        {doc.maskedEmail ?? "Sin correo"} ·{" "}
                        {doc.maskedDocument ?? "Documento incompleto"}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground">
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCopCurrency(BigInt(doc.totalCents))}
                      </span>
                      <span
                        className="rounded-md bg-secondary/70 px-2 py-0.5 font-mono text-xs text-muted-foreground"
                        title={doc.hash}
                      >
                        {doc.hashLabel}: {shortFiscalHash(doc.hash)}
                      </span>
                      {doc.failureCode ? (
                        <span className="text-xs font-medium text-destructive">
                          {formatFiscalFailureMessage(doc.failureCode)}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canTransmit ? (
                      <FiscalOperationForm
                        kind={transmitKind}
                        id={doc.id}
                        label={doc.status === "DRAFT" ? "Transmitir" : "Conciliar"}
                      />
                    ) : null}
                    {doc.status === "ACCEPTED" ? (
                      recentMfa ? (
                        <Button asChild variant="outline" size="sm">
                          <a href={doc.downloadHref} download>
                            <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                            Descargar XML
                          </a>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!hydrated}
                          onClick={() => requestAdminMfaReauth()}
                        >
                          <Lock className="mr-1.5 size-3.5" aria-hidden="true" />
                          Confirmar MFA para XML
                        </Button>
                      )
                    ) : null}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!hydrated}
                      onClick={() => onSelect(doc)}
                    >
                      <FileText className="mr-1.5 size-3.5" aria-hidden="true" />
                      Ver detalle
                      <span className="sr-only"> de {doc.fullNumber}</span>
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </AdminCard>
  );
}

export function FiscalDocumentsPanel({
  showInvoices,
  showCreditNotes,
  invoices,
  invoicesTotal,
  creditNotes,
  creditNotesTotal,
  page,
  hasFilters,
  canWrite,
  canReadOrders,
  recentMfa,
  betweenSectionsSlot,
}: {
  readonly showInvoices: boolean;
  readonly showCreditNotes: boolean;
  readonly invoices: readonly SerializedFiscalDocument[];
  readonly invoicesTotal: number;
  readonly creditNotes: readonly SerializedFiscalDocument[];
  readonly creditNotesTotal: number;
  readonly page: number;
  readonly hasFilters: boolean;
  readonly canWrite: boolean;
  readonly canReadOrders: boolean;
  readonly recentMfa: boolean;
  readonly betweenSectionsSlot?: ReactNode;
}) {
  const hydrated = useHydrated();
  const [selectedDoc, setSelectedDoc] = useState<SerializedFiscalDocument | null>(null);

  return (
    <>
      {showInvoices ? (
        <FiscalDocumentSection
          id="facturas"
          headingId="invoice-list"
          title="Facturas"
          emptyTitle="Sin facturas"
          emptyDescription={
            invoicesTotal > 0
              ? `No hay más facturas en la página ${page}; revisa las páginas anteriores o filtra por esta cola.`
              : hasFilters
                ? "No hay facturas electrónicas con estos criterios."
                : "Aún no hay facturas electrónicas."
          }
          documents={invoices}
          total={invoicesTotal}
          page={page}
          canWrite={canWrite}
          canReadOrders={canReadOrders}
          recentMfa={recentMfa}
          hydrated={hydrated}
          onSelect={setSelectedDoc}
        />
      ) : null}

      {betweenSectionsSlot}

      {showCreditNotes ? (
        <FiscalDocumentSection
          id="notas-credito"
          headingId="credit-note-list"
          title="Notas crédito"
          emptyTitle="Sin notas crédito"
          emptyDescription={
            creditNotesTotal > 0
              ? `No hay más notas crédito en la página ${page}; revisa las páginas anteriores o filtra por esta cola.`
              : hasFilters
                ? "No hay notas crédito con estos criterios."
                : "Aún no hay notas crédito."
          }
          documents={creditNotes}
          total={creditNotesTotal}
          page={page}
          canWrite={canWrite}
          canReadOrders={canReadOrders}
          recentMfa={recentMfa}
          hydrated={hydrated}
          onSelect={setSelectedDoc}
        />
      ) : null}

      <AdminSlideOver
        open={selectedDoc !== null}
        onClose={() => setSelectedDoc(null)}
        width="md"
        eyebrow={
          selectedDoc?.kind === "invoice"
            ? "Factura electrónica DIAN · UBL 2.1"
            : "Nota crédito electrónica DIAN · UBL 2.1"
        }
        title={selectedDoc ? `${selectedDoc.fullNumber}` : ""}
        subtitle={
          selectedDoc
            ? `Pedido ${selectedDoc.orderNumber} · ${formatCopCurrency(BigInt(selectedDoc.totalCents))}`
            : undefined
        }
        testId="fiscal-document-drawer"
      >
        {selectedDoc ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/20 p-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Estado DIAN</p>
                <AdminStatusBadge status={selectedDoc.status} label={selectedDoc.statusLabel} dot />
              </div>
              <div className="text-right">
                <p className="text-xs font-medium text-muted-foreground">Valor total</p>
                <p className="font-mono text-base font-semibold text-foreground tabular-nums">
                  {formatCopCurrency(BigInt(selectedDoc.totalCents))}
                </p>
              </div>
            </div>

            <dl className="space-y-4 text-sm">
              <div>
                <dt className="text-xs font-medium text-muted-foreground">Pedido asociado</dt>
                <dd className="mt-1 font-medium text-foreground">
                  {canReadOrders ? (
                    <Link
                      href={`/admin/pedidos/${selectedDoc.orderId}`}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {selectedDoc.orderNumber}
                    </Link>
                  ) : (
                    selectedDoc.orderNumber
                  )}
                </dd>
              </div>

              {selectedDoc.maskedEmail || selectedDoc.maskedDocument ? (
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">
                    Adquirente (enmascarado)
                  </dt>
                  <dd className="mt-1 text-foreground">
                    {selectedDoc.maskedEmail ?? "Sin correo"} ·{" "}
                    {selectedDoc.maskedDocument ?? "Documento incompleto"}
                  </dd>
                </div>
              ) : null}

              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Huella {selectedDoc.hashLabel} (SHA-384)
                </dt>
                <dd className="mt-1 rounded-lg border border-border bg-secondary/30 p-3 font-mono text-xs break-all text-foreground select-all">
                  {selectedDoc.hash}
                </dd>
              </div>

              {selectedDoc.failureCode ? (
                <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3.5">
                  <dt className="text-xs font-semibold text-destructive">
                    Diagnóstico de transmisión DIAN
                  </dt>
                  <dd className="mt-1 text-xs leading-relaxed text-destructive">
                    {formatFiscalFailureMessage(selectedDoc.failureCode)}
                  </dd>
                </div>
              ) : null}
            </dl>

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              {canWrite && ["DRAFT", "UNCERTAIN", "TRANSMITTING"].includes(selectedDoc.status) ? (
                <FiscalOperationForm
                  key={`drawer-fiscal-${selectedDoc.id}`}
                  kind={
                    selectedDoc.kind === "invoice" ? "transmit-invoice" : "transmit-credit-note"
                  }
                  id={selectedDoc.id}
                  label={selectedDoc.status === "DRAFT" ? "Transmitir" : "Conciliar"}
                />
              ) : null}
              {selectedDoc.status === "ACCEPTED" ? (
                recentMfa ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={selectedDoc.downloadHref} download>
                      <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                      Descargar XML firmado
                    </a>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!hydrated}
                    onClick={() => requestAdminMfaReauth()}
                  >
                    <Lock className="mr-1.5 size-3.5" aria-hidden="true" />
                    Confirmar MFA para descargar XML
                  </Button>
                )
              ) : null}
            </div>
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}
