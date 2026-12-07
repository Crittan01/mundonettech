import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import { PricingService, type Prisma } from "@mundonettech/db";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { formatPercentageBps } from "@/components/forms/numeric-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { productStatusLabels, wholesaleScopeLabels } from "@/lib/admin-presenters";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export type PricingResource = "cupones" | "mayorista" | "paquetes";

interface PricingResourceMeta {
  readonly basePath: `/admin/${PricingResource}`;
  readonly title: string;
  readonly singular: string;
  readonly description: string;
  readonly searchPlaceholder: string;
  readonly createLabel: string;
  readonly paginationLabel: string;
}

const resourceMeta: Record<PricingResource, PricingResourceMeta> = {
  cupones: {
    basePath: "/admin/cupones",
    title: "Cupones",
    singular: "cupón",
    description:
      "Cupones promocionales vinculados a productos o categorías, con vigencias, topes y evaluación segura en carrito.",
    searchPlaceholder: "Código o nombre interno",
    createLabel: "Crear cupón",
    paginationLabel: "Paginación de cupones",
  },
  mayorista: {
    basePath: "/admin/mayorista",
    title: "Escalas mayoristas",
    singular: "escala mayorista",
    description:
      "Escalas de precio por volumen en COP con precedencia variante, producto, categoría o catálogo global.",
    searchPlaceholder: "SKU, slug o nombre",
    createLabel: "Crear escala mayorista",
    paginationLabel: "Paginación de escalas mayoristas",
  },
  paquetes: {
    basePath: "/admin/paquetes",
    title: "Paquetes y bundles",
    singular: "paquete",
    description:
      "Combos promocionales con precio base y descuento verificados contra los componentes vigentes.",
    searchPlaceholder: "Nombre, slug o SKU componente",
    createLabel: "Crear paquete",
    paginationLabel: "Paginación de paquetes",
  },
};

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

function listHref(
  basePath: PricingResourceMeta["basePath"],
  page: number,
  q = "",
  estado = "",
): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (estado) params.set("estado", estado);
  if (page > 1) params.set("pagina", String(page));
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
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

export async function PricingListView({
  resource,
  searchParams,
}: {
  readonly resource: PricingResource;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdminPage("pricing:read");
  const meta = resourceMeta[resource];
  const query = await searchParams;
  const q =
    typeof query.q === "string"
      ? query.q
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 100)
      : "";
  const allowedStates = resource === "mayorista" ? ["ACTIVE", "INACTIVE"] : ["ACTIVE", "DRAFT"];
  const estado = allowedStates.includes(String(query.estado)) ? String(query.estado) : "";
  const rawPage = typeof query.pagina === "string" ? query.pagina.trim() : "";
  const requestedPage = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;
  const page = Math.max(1, Math.min(10_000, requestedPage));
  const pageSize = 20;
  const db = getDatabase();
  const service = new PricingService(db);

  const hasFilters = Boolean(q || estado);
  let wholesale: Awaited<ReturnType<PricingService["listWholesaleTiers"]>> | null = null;
  let coupons: Awaited<ReturnType<PricingService["listCoupons"]>> | null = null;
  let bundles: Awaited<ReturnType<PricingService["listBundles"]>> | null = null;

  if (resource === "mayorista") {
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
  } else if (resource === "cupones") {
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
        href={`/admin/mayorista/${tier.id}`}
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
        href={`/admin/cupones/${coupon.id}`}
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
            <p className="tabular-nums">
              Mínimo{" "}
              <span className="whitespace-nowrap">
                {formatCopCents(coupon.minimumSubtotalCents)}
              </span>{" "}
              ·{" "}
              <span className="whitespace-nowrap">
                {coupon.startsAt ? dateFormatter.format(coupon.startsAt) : "Inmediato"}
              </span>{" "}
              →{" "}
              <span className="whitespace-nowrap">
                {coupon.endsAt ? dateFormatter.format(coupon.endsAt) : "Sin fin"}
              </span>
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
        href={`/admin/paquetes/${bundle.id}`}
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
    resource === "mayorista" ? wholesaleRows : resource === "cupones" ? couponRows : bundleRows;
  const activeColumns =
    resource === "mayorista"
      ? wholesaleColumns
      : resource === "cupones"
        ? couponColumns
        : bundleColumns;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Promociones"
        title={meta.title}
        description={meta.description}
        links={
          <>
            {resource !== "cupones" ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/cupones">Cupones</Link>
              </Button>
            ) : null}
            {resource !== "mayorista" ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/mayorista">Escalas mayoristas</Link>
              </Button>
            ) : null}
            {resource !== "paquetes" ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/paquetes">Paquetes y bundles</Link>
              </Button>
            ) : null}
          </>
        }
        actions={
          canWrite ? (
            <Button asChild>
              <Link href={`${meta.basePath}/nuevo`}>{meta.createLabel}</Link>
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Módulo activo"
          value={meta.title}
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

      <AdminFilterBar
        action={meta.basePath}
        formKey={`${resource}|${q}|${estado}`}
        clearHref={hasFilters ? meta.basePath : undefined}
        clearLabel="Limpiar"
        summary={
          <>
            {numberFormatter.format(result.total)} {result.total === 1 ? "registro" : "registros"}
            {result.total > 0 ? ` · página ${result.page} de ${result.totalPages}` : ""}
          </>
        }
      >
        <div className="min-w-0 basis-full sm:min-w-60 sm:flex-1">
          <label htmlFor="pricing-search" className="sr-only">
            Buscar en {meta.title.toLowerCase()}
          </label>
          <Input
            id="pricing-search"
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder={meta.searchPlaceholder}
          />
        </div>
        <Select
          name="estado"
          defaultValue={estado}
          aria-label="Filtrar por estado"
          fullWidth={false}
        >
          <option value="">Todos los estados</option>
          {resource === "mayorista" ? (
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
                <Link href={`${meta.basePath}/nuevo`}>{meta.createLabel}</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <AdminDataTable
          caption={meta.title}
          ariaLabel={meta.title}
          columns={activeColumns}
          rows={activeRows}
        />
      )}

      {result.total > 0 ? (
        <nav
          aria-label={meta.paginationLabel}
          className="flex items-center justify-between border-t border-border/80 pt-4"
        >
          <span className="text-sm text-muted-foreground">
            Página {result.page} de {result.totalPages}
          </span>
          <div className="flex gap-2">
            {result.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={listHref(meta.basePath, result.page - 1, q, estado)}>Anterior</Link>
              </Button>
            ) : null}
            {result.page < result.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={listHref(meta.basePath, result.page + 1, q, estado)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
