import { readFileSync } from "node:fs";
import path from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { getAdminModuleIcon } from "../../apps/web/components/admin/admin-nav-icons";
import { CatalogViewSwitcher } from "../../apps/web/components/admin/catalog-view-switcher";
import { AreaTrendChart } from "../../apps/web/components/admin/charts/area-trend-chart";
import { ConversionFunnelChart } from "../../apps/web/components/admin/charts/conversion-funnel-chart";
import { SegmentBarChart } from "../../apps/web/components/admin/charts/segment-bar-chart";
import { Sparkline } from "../../apps/web/components/admin/charts/sparkline";
import { UvtThresholdMeter } from "../../apps/web/components/admin/charts/uvt-threshold-meter";
import { AdminKpiCard } from "../../apps/web/components/admin/ui/admin-kpi-card";
import { AdminOpsCard } from "../../apps/web/components/admin/ui/admin-ops-card";
import { AdminPageHeader } from "../../apps/web/components/admin/ui/admin-page-header";
import { AdminPageLoading } from "../../apps/web/components/admin/ui/admin-page-loading";
import { AdminQuickLink } from "../../apps/web/components/admin/ui/admin-quick-link";
import { adminNavigation } from "../../packages/core/dist/index.js";

const root = path.resolve(process.cwd());

describe("Obsidian Floating Studio — /admin UX/UI 10/10 contracts", () => {
  it("maps a distinct Lucide icon to every single one of the 39 admin modules", () => {
    const allModules = adminNavigation("SUPERADMIN");
    expect(allModules).toHaveLength(39);

    const icons = new Set<unknown>();
    for (const mod of allModules) {
      const Icon = getAdminModuleIcon(mod.href);
      expect(Icon, `module ${mod.href} must resolve an icon`).toBeDefined();
      icons.add(Icon);
    }
    expect(icons.size).toBe(39);
  });

  it("renders semicircular radial 3.500 UVT gauge with accessible progressbar semantics and clamped bounds", () => {
    const safeHtml = renderToStaticMarkup(
      createElement(UvtThresholdMeter, {
        progressBps: 6420,
        status: "WITHIN_LIMIT",
        thresholdUvt: 3500,
        accumulatedUvt: 2247,
        remainingFormatted: "$ 62.410.000",
      }),
    );
    expect(safeHtml).toContain('role="progressbar"');
    expect(safeHtml).toContain('aria-valuenow="64.2"');
    expect(safeHtml).toContain("64,2 %");
    expect(safeHtml).toContain("2.247 / 3.500 UVT");
    expect(safeHtml).toContain("mnt-gauge-draw");
    expect(safeHtml).toContain("$ 62.410.000");

    const overflowHtml = renderToStaticMarkup(
      createElement(UvtThresholdMeter, {
        progressBps: 14_500,
        status: "THRESHOLD_REACHED",
        thresholdUvt: 3500,
      }),
    );
    expect(overflowHtml).toContain('aria-valuenow="100"');
    expect(overflowHtml).toContain("145,0 %");
  });

  it("renders Obsidian Hero KPI card with animated Sparkline and compact editorial AdminPageHeader", () => {
    const heroHtml = renderToStaticMarkup(
      createElement(AdminKpiCard, {
        variant: "hero",
        label: "Ingresos netos (30 d)",
        value: "$ 124.850.000",
        sparkline: createElement(Sparkline, {
          values: [10, 24, 18, 32, 45],
          tone: "cyan",
          size: "lg",
          onDark: true,
          label: "Tendencia de ingresos",
        }),
        footer: createElement("span", null, "42 pedidos cobrados"),
      }),
    );
    expect(heroHtml).toContain("mnt-obsidian-hero-card");
    expect(heroHtml).toContain("mnt-stroke-draw");
    expect(heroHtml).toContain("$ 124.850.000");
    expect(heroHtml).toContain("42 pedidos cobrados");

    const headerHtml = renderToStaticMarkup(
      createElement(AdminPageHeader, {
        eyebrow: "Panel ejecutivo",
        title: "Dashboard",
        description: "Rendimiento en tiempo real.",
      }),
    );
    expect(headerHtml).toContain("<h1");
    expect(headerHtml).not.toContain("mnt-admin-hero");
  });

  it("renders staggered ConversionFunnelChart bars and Bento shimmer AdminPageLoading", () => {
    const funnelHtml = renderToStaticMarkup(
      createElement(ConversionFunnelChart, {
        steps: [
          { label: "Vistas de producto", count: 200 },
          { label: "Pedidos pagados", count: 24, conversionLabel: "12 %" },
        ],
      }),
    );
    expect(funnelHtml).toContain("mnt-bar-grow");
    expect(funnelHtml).toContain("12 %");

    const loadingHtml = renderToStaticMarkup(createElement(AdminPageLoading));
    expect(loadingHtml).toContain("mnt-shimmer");
    expect(loadingHtml).toContain("mnt-obsidian-hero-card");
    expect(loadingHtml).toContain('role="status"');
  });

  it("enforces Lucams-inspired full-bleed studio shell, UserFooter, AdminHubNav, 1024px table cards and reduced-motion guards", () => {
    const navSource = readFileSync(
      path.join(root, "apps/web/components/admin/admin-nav.tsx"),
      "utf8",
    );
    expect(navSource).toContain("bg-studio-frame");
    expect(navSource).toContain("bg-studio-canvas");
    expect(navSource).toContain("mnt-accordion-grid");
    expect(navSource).toContain("admin-sidebar-collapse-toggle");
    expect(navSource).toContain("admin-user-menu-trigger");
    expect(navSource).toContain("admin-hub-nav");
    expect(navSource).toContain("max-w-[1600px]");
    expect(navSource).toContain("mnt-admin-studio");
    expect(navSource).not.toContain("lg:rounded-[26px]");

    const tableSource = readFileSync(
      path.join(root, "apps/web/components/admin/ui/admin-data-table.tsx"),
      "utf8",
    );
    expect(tableSource).toContain('"(min-width: 1024px)"');

    const tabsSource = readFileSync(
      path.join(root, "apps/web/components/admin/ui/admin-tabs.tsx"),
      "utf8",
    );
    expect(tabsSource).toContain("overflow-x-auto");
    expect(tabsSource).toContain("lg:sticky");

    const opsHtml = renderToStaticMarkup(
      createElement(AdminOpsCard, {
        href: "/admin/pedidos",
        label: "Pedidos por alistar",
        value: "12",
        description: "Pagados esperando despacho",
        tone: "warning",
        urgent: true,
        icon: createElement("span", null, "!"),
      }),
    );
    expect(opsHtml).toContain("Pedidos por alistar");
    expect(opsHtml).toContain("motion-safe:animate-pulse");

    const quickHtml = renderToStaticMarkup(
      createElement(AdminQuickLink, {
        href: "/admin/catalogo",
        label: "Catálogo",
        description: "Productos y variantes.",
        icon: createElement("span", null, "C"),
      }),
    );
    expect(quickHtml).toContain("Catálogo");
    expect(quickHtml).toContain('href="/admin/catalogo"');

    const cssSource = readFileSync(path.join(root, "apps/web/app/globals.css"), "utf8");
    expect(cssSource).toContain("@media (prefers-reduced-motion: reduce)");
    expect(cssSource).toContain("@keyframes mnt-stroke-draw");
    expect(cssSource).toContain("@keyframes mnt-gauge-draw");
    expect(cssSource).toContain("@keyframes mnt-bar-grow");
    expect(cssSource).toContain("@keyframes mnt-shimmer");
    expect(cssSource).toContain("@keyframes mnt-slide-in-right");
    expect(cssSource).toContain(".mnt-tabs-scroll");
  });

  it("handles empty, zero, negative and NaN edge cases cleanly across charts and CatalogViewSwitcher SSR", () => {
    const emptySpark = renderToStaticMarkup(
      createElement(Sparkline, { values: [], label: "Vacío" }),
    );
    expect(emptySpark).toContain('role="img"');

    const zeroSpark = renderToStaticMarkup(
      createElement(Sparkline, { values: [0], label: "Cero" }),
    );
    expect(zeroSpark).toContain("mnt-stroke-draw");

    const emptyTrend = renderToStaticMarkup(
      createElement(AreaTrendChart, {
        title: "Sin datos",
        subtitle: "Vacío",
        labels: [],
        series: [],
      }),
    );
    expect(emptyTrend).toContain("Todavía no hay suficientes datos");

    const partialEmptyTrend = renderToStaticMarkup(
      createElement(AreaTrendChart, {
        title: "Parcial",
        subtitle: "Serie vacía y NaN",
        labels: ["01 dic", "02 dic"],
        series: [
          {
            key: "a",
            label: "Activa",
            tone: "primary",
            values: [10, Number.NaN],
            formattedValues: ["10", "0"],
          },
          {
            key: "b",
            label: "Vacía",
            tone: "cyan",
            values: [],
            formattedValues: [],
          },
        ],
      }),
    );
    expect(partialEmptyTrend).toContain('aria-live="polite"');
    expect(partialEmptyTrend).toContain("mnt-stroke-draw");

    const emptySegment = renderToStaticMarkup(createElement(SegmentBarChart, { rows: [] }));
    expect(emptySegment).toContain("Comparativa por segmento RFM");

    const negativeUvt = renderToStaticMarkup(
      createElement(UvtThresholdMeter, {
        progressBps: -500,
        status: "WITHIN_LIMIT",
        thresholdUvt: 3500,
      }),
    );
    expect(negativeUvt).toContain('aria-valuenow="0"');

    const nanUvt = renderToStaticMarkup(
      createElement(UvtThresholdMeter, {
        progressBps: Number.NaN,
        status: "WITHIN_LIMIT",
        thresholdUvt: 3500,
      }),
    );
    expect(nanUvt).toContain('aria-valuenow="0"');

    const catalogListHtml = renderToStaticMarkup(
      createElement(CatalogViewSwitcher, {
        products: [
          {
            id: "prod-1",
            slug: "audio-pro",
            name: "Audio Pro ANC",
            brand: "Sony",
            category: "Audio",
            taxLabel: "IVA general 19 %",
            visibilityState: "LIVE",
            trackSerial: true,
            variantCount: 2,
            activeVariantCount: 2,
            totalAvailableStock: 12,
            defaultSku: "SNY-ANC-1",
            defaultLocationName: "Bodega Principal",
            defaultSafetyStock: 2,
            defaultCommitted: 1,
            updatedAtMs: Date.now(),
            updatedLabel: "hoy",
          },
        ],
      }),
    );
    expect(catalogListHtml).toContain('data-testid="catalog-view-list"');
    expect(catalogListHtml).toContain('aria-pressed="true"');
    expect(catalogListHtml).toContain('role="progressbar"');

    // Sparkline size="lg" must not distort circle endpoints with preserveAspectRatio="none"
    const largeSpark = renderToStaticMarkup(
      createElement(Sparkline, { values: [1, 4, 3, 9], size: "lg", label: "Tendencia grande" }),
    );
    expect(largeSpark).not.toContain('preserveAspectRatio="none"');

    // AreaTrendChart must reserve adequate left padding for COP ticks and avoid justify-between dead void
    const copTrend = renderToStaticMarkup(
      createElement(AreaTrendChart, {
        title: "Ingresos COP",
        subtitle: "Serie COP",
        labels: ["01 dic", "02 dic"],
        currencyCop: true,
        series: [
          {
            key: "rev",
            label: "Ingresos",
            tone: "primary",
            values: [120_000_000, 183_300_000],
            formattedValues: ["$ 120.000.000", "$ 183.300.000"],
          },
        ],
      }),
    );
    expect(copTrend).toContain('x="64"');
    expect(copTrend).toContain("overflow-visible");
    expect(copTrend).not.toContain("flex-col justify-between");
  });
});
