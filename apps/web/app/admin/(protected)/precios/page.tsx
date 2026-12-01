import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import { PricingService, type Prisma } from "@mundonettech/db";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { formatPercentageBps } from "@/components/forms/numeric-utils";
import {
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminLinkTabs,
  AdminPageHeader,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { productStatusLabels, wholesaleScopeLabels } from "@/lib/admin-presenters";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Precios y promociones" };

const views = ["mayoristas", "cupones", "bundles"] as const;
type View = (typeof views)[number];
const viewLabels: Record<View, string> = {
  mayoristas: "Escalas mayoristas",
  cupones: "Cupones",
  bundles: "Bundles",
};
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

function viewHref(view: View, page: number, q = "", estado = ""): string {
  const params = new URLSearchParams();
  params.set("vista", view);
  if (q) params.set("q", q);
  if (estado) params.set("estado", estado);
  if (page > 1) params.set("pagina", String(page));
  return `/admin/precios?${params.toString()}`;
}

const wholesaleColumns: readonly AdminDataTableColumn[] = [
  { key: "target", header: "Objetivo", sortable: true, hideOnMobile: true },
  { key: "scope", header: "Alcance y mínimo", sortable: true },
  { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
  { key: "price", header: "Precio unitario", align: "right", sortable: true, mono: true },
  { key: "action", header: "Acción", align: "right", hideOnMobile: true },
];

const couponColumns: readonly AdminDataTableColumn[] = [
  { key: "coupon", header: "Cupón", sortable: true, hideOnMobile: true },
  { key: "discount", header: "Beneficio", align: "right", sortable: true, mono: true },
  { key: "rules", header: "Vigencia y límites" },
  { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
  { key: "action", header: "Acción", align: "right", hideOnMobile: true },
];

const bundleColumns: readonly AdminDataTableColumn[] = [
  { key: "bundle", header: "Paquete", sortable: true, hideOnMobile: true },
  { key: "items", header: "Componentes" },
  { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
  { key: "price", header: "Precio efectivo", align: "right", sortable: true, mono: true },
  { key: "action", header: "Acción", align: "right", hideOnMobile: true },
];

export default async function AdminPricingPage({ searchParams }: PageProps<"/admin/precios">) {
  const session = await requireAdminPage("pricing:read");
  const query = await searchParams;
  const view = views.includes(query.vista as View) ? (query.vista as View) : "mayoristas";
  const q =
    typeof query.q === "string"
      ? query.q
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 100)
      : "";
  const allowedStates = view === "mayoristas" ? ["ACTIVE", "INACTIVE"] : ["ACTIVE", "DRAFT"];
  const estado = allowedStates.includes(String(query.estado)) ? String(query.estado) : "";
  const requestedPage = Number.parseInt(String(query.pagina ?? "1"), 10) || 1;
  const page = Math.max(1, Math.min(10_000, requestedPage));
  const pageSize = 20;
  const db = getDatabase();
  const service = new PricingService(db);

  const hasFilters = Boolean(q || estado);
  let wholesale: Awaited<ReturnType<PricingService["listWholesaleTiers"]>> | null = null;
  let coupons: Awaited<ReturnType<PricingService["listCoupons"]>> | null = null;
  let bundles: Awaited<ReturnType<PricingService["listBundles"]>> | null = null;

  if (view === "mayoristas") {
    if (!hasFilters) {
      wholesale = await service.listWholesaleTiers({ page, pageSize });
    } else {
      const matchesGlobal = /^(global|todo)/i.test(q);
      const where: Prisma.WholesaleTierWhereInput = {
        deletedAt: null,
        ...(estado === "ACTIVE"
          ? { active: true }
          : estado === "INACTIVE"
            ? { active: false }
            : {}),
        ...(q
          ? {
              OR: [
                ...(matchesGlobal ? [{ scope: "GLOBAL" as const }] : []),
                { variant: { sku: { contains: q, mode: "insensitive" } } },
                { product: { slug: { contains: q, mode: "insensitive" } } },
                { product: { name: { contains: q, mode: "insensitive" } } },
                { category: { slug: { contains: q, mode: "insensitive" } } },
                { category: { name: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {}),
      };
      const total = await db.wholesaleTier.count({ where });
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const items = await db.wholesaleTier.findMany({
        where,
        include: {
          variant: { select: { sku: true } },
          product: { select: { slug: true, name: true } },
          category: { select: { slug: true, name: true } },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: (safePage - 1) * pageSize,
        take: pageSize,
      });
      wholesale = { items, total, page: safePage, pageSize, totalPages };
    }
  } else if (view === "cupones") {
    if (!hasFilters) {
      coupons = await service.listCoupons({ page, pageSize });
    } else {
      const where: Prisma.CouponWhereInput = {
        deletedAt: null,
        ...(estado === "ACTIVE" || estado === "DRAFT" ? { status: estado } : {}),
        ...(q
          ? {
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { name: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      };
      const total = await db.coupon.count({ where });
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const items = await db.coupon.findMany({
        where,
        include: {
          products: { include: { product: { select: { slug: true, name: true } } } },
          categories: { include: { category: { select: { slug: true, name: true } } } },
          _count: { select: { usages: true } },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: (safePage - 1) * pageSize,
        take: pageSize,
      });
      coupons = { items, total, page: safePage, pageSize, totalPages };
    }
  } else {
    if (!hasFilters) {
      bundles = await service.listBundles({ page, pageSize });
    } else {
      const where: Prisma.BundleWhereInput = {
        deletedAt: null,
        ...(estado === "ACTIVE" || estado === "DRAFT" ? { status: estado } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { slug: { contains: q, mode: "insensitive" } },
                { items: { some: { variant: { sku: { contains: q, mode: "insensitive" } } } } },
              ],
            }
          : {}),
      };
      const total = await db.bundle.count({ where });
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const items = await db.bundle.findMany({
        where,
        include: {
          items: {
            include: {
              variant: {
                select: { sku: true, priceCents: true, product: { select: { name: true } } },
              },
            },
            orderBy: { variant: { sku: "asc" } },
          },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: (safePage - 1) * pageSize,
        take: pageSize,
      });
      bundles = { items, total, page: safePage, pageSize, totalPages };
    }
  }

  const result = wholesale ?? coupons ?? bundles!;
  const canWrite = hasAdminPermission(session.profile.role, "pricing:write");

  const activeCountOnPage = wholesale
    ? wholesale.items.filter((t) => t.active).length
    : coupons
      ? coupons.items.filter((c) => c.status === "ACTIVE").length
      : bundles!.items.filter((b) => b.status === "ACTIVE").length;

  const wholesaleRows: AdminDataTableRow[] = (wholesale?.items ?? []).map((tier) => {
    const target =
      tier.scope === "GLOBAL"
        ? "Todo el catálogo"
        : (tier.variant?.sku ??
          tier.product?.slug ??
          tier.category?.slug ??
          "Referencia archivada");
    const scopeLabel =
      (wholesaleScopeLabels as Record<string, string | undefined>)[tier.scope] ?? tier.scope;
    const statusBadge = (
      <AdminStatusBadge
        status={tier.active ? "ACTIVE" : "INACTIVE"}
        label={tier.active ? "Activa" : "Inactiva"}
        dot
      />
    );
    const editLink = (
      <Link
        href={`/admin/precios/mayoristas/${tier.id}`}
        prefetch={false}
        className="text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        Ver y editar <span className="sr-only">escala mayorista {target}</span>
      </Link>
    );

    return {
      id: tier.id,
      sortValues: {
        target,
        scope: `${scopeLabel} ${tier.minimumQuantity}`,
        status: tier.active ? "Activa" : "Inactiva",
        price: tier.unitPriceCents,
      },
      mobileTitle: <span className="break-all">{target}</span>,
      mobileSubtitle: `${scopeLabel} · desde ${tier.minimumQuantity} unidades`,
      mobileBadge: statusBadge,
      mobileFooter: editLink,
      cells: {
        target: <span className="font-semibold break-all text-foreground">{target}</span>,
        scope: (
          <span className="text-sm text-muted-foreground">
            {scopeLabel} · desde {tier.minimumQuantity} uds.
          </span>
        ),
        status: statusBadge,
        price: (
          <span className="font-bold text-foreground">{formatCopCents(tier.unitPriceCents)}</span>
        ),
        action: editLink,
      },
    };
  });

  const couponRows: AdminDataTableRow[] = (coupons?.items ?? []).map((coupon) => {
    const statusLabel =
      (productStatusLabels as Record<string, string | undefined>)[coupon.status] ?? coupon.status;
    const statusBadge = <AdminStatusBadge status={coupon.status} label={statusLabel} dot />;
    const benefitText =
      coupon.discountType === "PERCENTAGE"
        ? formatPercentageBps(BigInt(coupon.percentageBps ?? 0))
        : formatCopCents(coupon.amountCents ?? 0n);
    const editLink = (
      <Link
        href={`/admin/precios/cupones/${coupon.id}`}
        prefetch={false}
        className="text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        Ver y editar <span className="sr-only">cupón {coupon.code}</span>
      </Link>
    );

    return {
      id: coupon.id,
      sortValues: {
        coupon: coupon.code,
        discount:
          coupon.discountType === "PERCENTAGE"
            ? BigInt(coupon.percentageBps ?? 0)
            : (coupon.amountCents ?? 0n),
        status: statusLabel,
      },
      mobileTitle: <span className="font-mono break-all">{coupon.code}</span>,
      mobileSubtitle: `${coupon.name} · ${coupon._count.usages} usos históricos`,
      mobileBadge: statusBadge,
      mobileFooter: editLink,
      cells: {
        coupon: (
          <div className="space-y-0.5">
            <p className="font-mono font-semibold break-all text-foreground">{coupon.code}</p>
            <p className="text-xs text-muted-foreground">
              {coupon.name} · {coupon._count.usages} usos históricos
            </p>
          </div>
        ),
        discount: <span className="font-bold text-foreground">{benefitText}</span>,
        rules: (
          <div className="space-y-0.5 text-xs text-muted-foreground">
            <p>
              Mínimo {formatCopCents(coupon.minimumSubtotalCents)} ·{" "}
              {coupon.startsAt ? dateFormatter.format(coupon.startsAt) : "Inmediato"} →{" "}
              {coupon.endsAt ? dateFormatter.format(coupon.endsAt) : "Sin fin"}
            </p>
            <p>
              {coupon.products.length} prod. / {coupon.categories.length} cat. · límites{" "}
              {coupon.maximumUsages ?? "∞"} total / {coupon.perCustomerUsages ?? "∞"} cliente
            </p>
          </div>
        ),
        status: statusBadge,
        action: editLink,
      },
    };
  });

  const bundleRows: AdminDataTableRow[] = (bundles?.items ?? []).map((bundle) => {
    const components = bundle.items.reduce(
      (sum, item) => sum + item.variant.priceCents * BigInt(item.quantity),
      0n,
    );
    const base = bundle.priceCents ?? components;
    const invalidPrice = bundle.discountCents > base || base - bundle.discountCents > components;
    const effective = invalidPrice ? 0n : base - bundle.discountCents;
    const statusLabel =
      (productStatusLabels as Record<string, string | undefined>)[bundle.status] ?? bundle.status;
    const statusBadge = <AdminStatusBadge status={bundle.status} label={statusLabel} dot />;
    const editLink = (
      <Link
        href={`/admin/precios/bundles/${bundle.id}`}
        prefetch={false}
        className="text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        Ver y editar <span className="sr-only">paquete {bundle.name}</span>
      </Link>
    );

    return {
      id: bundle.id,
      sortValues: {
        bundle: bundle.name,
        status: statusLabel,
        price: invalidPrice ? -1n : effective,
      },
      mobileTitle: bundle.name,
      mobileSubtitle: <span className="font-mono">{bundle.slug}</span>,
      mobileBadge: statusBadge,
      mobileFooter: editLink,
      cells: {
        bundle: (
          <div className="space-y-0.5">
            <p className="font-semibold text-foreground">{bundle.name}</p>
            <p className="font-mono text-xs break-all text-muted-foreground">{bundle.slug}</p>
          </div>
        ),
        items: (
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {bundle.items.map((item) => (
              <li key={item.id}>
                {item.quantity} × <span className="font-mono">{item.variant.sku}</span> ·{" "}
                {item.variant.product.name}
              </li>
            ))}
          </ul>
        ),
        status: statusBadge,
        price: (
          <div className="space-y-1">
            {invalidPrice ? (
              <>
                <AdminStatusBadge label="Precio no vendible" tone="destructive" dot />
                <p role="alert" className="text-xs text-destructive">
                  Ajusta el precio base o el descuento: supera el total actual de componentes.
                </p>
              </>
            ) : (
              <span className="font-bold text-foreground">{formatCopCents(effective)}</span>
            )}
          </div>
        ),
        action: editLink,
      },
    };
  });

  const activeRows =
    view === "mayoristas" ? wholesaleRows : view === "cupones" ? couponRows : bundleRows;
  const activeColumns =
    view === "mayoristas" ? wholesaleColumns : view === "cupones" ? couponColumns : bundleColumns;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Comercial"
        title="Precios y promociones"
        description="Escalas por volumen, cupones vinculados a productos o categorías y paquetes protegidos para carritos activos."
        actions={
          canWrite ? (
            <Button asChild>
              <Link href={`/admin/precios/nuevo?tipo=${view}`}>
                Crear en {viewLabels[view].toLowerCase()}
              </Link>
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Vista activa"
          value={viewLabels[view]}
          hint="Reglas comerciales en COP"
          tone="primary"
        />
        <AdminKpiCard
          label="Total de registros"
          value={numberFormatter.format(result.total)}
          hint={hasFilters ? "Coincidencias filtradas" : "Registros vigentes"}
          tone="info"
        />
        <AdminKpiCard
          label="Activos en página"
          value={`${activeCountOnPage} / ${result.items.length}`}
          hint="Disponibles para evaluación"
          tone={activeCountOnPage > 0 ? "success" : "neutral"}
        />
      </div>

      {canWrite ? <CmsStepUp session={session} /> : null}

      {query.creado === "1" || query.archivado === "1" ? (
        <p
          role="status"
          className="rounded-2xl border border-success/40 bg-card p-4 text-sm font-medium text-foreground shadow-xs"
        >
          La operación se completó y quedó registrada en auditoría.
        </p>
      ) : null}

      <AdminLinkTabs
        ariaLabel="Tipos de precios"
        items={views.map((item) => ({
          href: viewHref(item, 1),
          label: viewLabels[item],
          active: view === item,
        }))}
      />

      <AdminFilterBar
        action="/admin/precios"
        formKey={`${view}|${q}|${estado}`}
        clearHref={hasFilters ? viewHref(view, 1) : undefined}
        clearLabel="Limpiar"
        summary={
          <>
            {numberFormatter.format(result.total)} {result.total === 1 ? "registro" : "registros"}
            {result.total > 0 ? ` · página ${result.page} de ${result.totalPages}` : ""}
          </>
        }
      >
        <input type="hidden" name="vista" value={view} />
        <div className="min-w-0 basis-full sm:min-w-60 sm:flex-1">
          <label htmlFor="pricing-search" className="sr-only">
            Buscar en {viewLabels[view].toLowerCase()}
          </label>
          <Input
            id="pricing-search"
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder={
              view === "mayoristas"
                ? "SKU, slug o nombre"
                : view === "cupones"
                  ? "Código o nombre interno"
                  : "Nombre, slug o SKU componente"
            }
          />
        </div>
        <Select
          name="estado"
          defaultValue={estado}
          aria-label="Filtrar por estado"
          fullWidth={false}
        >
          <option value="">Todos los estados</option>
          {view === "mayoristas" ? (
            <>
              <option value="ACTIVE">Activas</option>
              <option value="INACTIVE">Inactivas</option>
            </>
          ) : (
            <>
              <option value="ACTIVE">Activos</option>
              <option value="DRAFT">Borradores</option>
            </>
          )}
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      {result.total === 0 ? (
        <AdminEmptyState
          title={
            hasFilters ? "No hay registros con estos criterios" : "No hay registros en esta sección"
          }
          description={
            hasFilters
              ? "Ajusta la búsqueda o limpia los filtros para consultar todos los registros."
              : "Crea el primero con MFA reciente; las mutaciones quedan auditadas."
          }
          action={
            canWrite ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/admin/precios/nuevo?tipo=${view}`}>
                  Crear en {viewLabels[view].toLowerCase()}
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <AdminDataTable
          caption={viewLabels[view]}
          ariaLabel={viewLabels[view]}
          columns={activeColumns}
          rows={activeRows}
        />
      )}

      {result.total > 0 ? (
        <nav
          aria-label="Paginación de precios"
          className="flex items-center justify-between border-t border-border/80 pt-4"
        >
          <span className="text-sm text-muted-foreground">
            Página {result.page} de {result.totalPages}
          </span>
          <div className="flex gap-2">
            {result.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={viewHref(view, result.page - 1, q, estado)}>Anterior</Link>
              </Button>
            ) : null}
            {result.page < result.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={viewHref(view, result.page + 1, q, estado)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
