import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { FieldHelpHint } from "@/components/forms";

import { LoyaltyPagination } from "./loyalty-pagination";
import { loyaltyColumns, loyaltyNumberFormatter, referralColumns } from "./loyalty-presenters";

export function LoyaltyLedgerPanel({
  rows,
  total,
  page,
  totalPages,
}: {
  readonly rows: readonly AdminDataTableRow[];
  readonly total: number;
  readonly page: number;
  readonly totalPages: number;
}) {
  return (
    <AdminCard
      headingId="admin-ledger"
      title={`Movimientos recientes (${loyaltyNumberFormatter.format(total)})`}
      description={
        total > 0
          ? `Mostrando ${loyaltyNumberFormatter.format(rows.length)} de ${loyaltyNumberFormatter.format(total)}`
          : undefined
      }
    >
      <div className="space-y-4">
        <FieldHelpHint
          id="loyalty-impact"
          description="El registro es inmutable y solo agrega nuevos movimientos: las capturas otorgan puntos y las anulaciones o devoluciones completadas los revierten con trazabilidad."
          impact="Saldo del cliente, beneficios y conciliación financiera."
        />
        {rows.length === 0 ? (
          <AdminEmptyState
            title="Sin movimientos de lealtad"
            description={
              total > 0
                ? `No hay más movimientos de lealtad en la página ${page} (${loyaltyNumberFormatter.format(total)} en total).`
                : "No hay movimientos de lealtad registrados todavía."
            }
          />
        ) : (
          <AdminDataTable
            caption="Últimos movimientos del libro de lealtad"
            ariaLabel="Tabla de movimientos recientes de lealtad"
            columns={loyaltyColumns}
            rows={rows}
            minWidthClass="min-w-[58rem]"
          />
        )}
        <LoyaltyPagination
          section="LOYALTY"
          label="movimientos de lealtad"
          page={Math.min(page, totalPages)}
          totalPages={totalPages}
          total={total}
        />
      </div>
    </AdminCard>
  );
}

export function ReferralsPanel({
  rows,
  total,
  page,
  totalPages,
}: {
  readonly rows: readonly AdminDataTableRow[];
  readonly total: number;
  readonly page: number;
  readonly totalPages: number;
}) {
  return (
    <AdminCard
      headingId="admin-referrals"
      title={`Referidos verificables (${loyaltyNumberFormatter.format(total)})`}
      description={
        total > 0
          ? `Mostrando ${loyaltyNumberFormatter.format(rows.length)} de ${loyaltyNumberFormatter.format(total)}`
          : undefined
      }
    >
      <div className="space-y-4">
        <FieldHelpHint
          id="referrals-impact"
          description="Solo califica la primera compra pagada elegible de una cuenta activa; autorreferidos y segundas compras quedan rechazados."
          impact="Recompensas, atribución y prevención de fraude."
        />
        {rows.length === 0 ? (
          <AdminEmptyState
            title="Sin referidos"
            description={
              total > 0
                ? `No hay más referidos en la página ${page} (${loyaltyNumberFormatter.format(total)} en total).`
                : "No hay atribuciones de referidos registradas."
            }
          />
        ) : (
          <AdminDataTable
            caption="Atribuciones y recompensas del programa de referidos"
            ariaLabel="Tabla de referidos verificables"
            columns={referralColumns}
            rows={rows}
            minWidthClass="min-w-[58rem]"
          />
        )}
        <LoyaltyPagination
          section="REFERRALS"
          label="referidos"
          page={Math.min(page, totalPages)}
          totalPages={totalPages}
          total={total}
        />
      </div>
    </AdminCard>
  );
}
