import { describe, expect, it } from "vitest";

import {
  buildOrderNumberPreview,
  buildUvtYearOptions,
  calculateAnnualRevenueEquivalence,
  hasUnsafeHtmlTag,
  isSafeStorefrontHref,
  normalizeOrderNumberPrefix,
} from "../../apps/web/components/admin/store-settings-utils";

const MAX_INT8 = 9_223_372_036_854_775_807n;

describe("store settings order number helpers", () => {
  it.each([
    [" mnt-2026 ", "MNT-2026"],
    ["ｍｎｔ１２", "MNT12"],
    ["pedido ágil", "PEDIDOGIL"],
    ["ABCDEFGHIJKLMN", "ABCDEFGHIJKL"],
  ])("normalizes %s without changing the backend alphabet", (input, expected) => {
    expect(normalizeOrderNumberPrefix(input)).toBe(expected);
  });

  it.each([
    ["MNT", "2026", "4", "MNT-2026-0001"],
    ["mnt", "2026", "1", "MNT-2026-1"],
    ["MNT-BOG", "2030", "12", "MNT-BOG-2030-000000000001"],
    ["ｍｎｔ", "2026", "4", "MNT-2026-0001"],
  ])("builds a live preview from valid values", (prefix, year, padding, expected) => {
    expect(buildOrderNumberPreview(prefix, year, padding)).toBe(expected);
  });

  it.each([
    ["", "2026", "4"],
    ["1MNT", "2026", "4"],
    ["-MNT", "2026", "4"],
    ["MNT", "26", "4"],
    ["MNT", "1999", "4"],
    ["MNT", "10000", "4"],
    ["MNT", "20a6", "4"],
    ["MNT", "2026", "0"],
    ["MNT", "2026", "13"],
    ["MNT", "2026", "01"],
    ["MNT", "2026", "1.5"],
    ["MNT", "2026", ""],
  ])("rejects invalid preview input instead of manufacturing an order code", (...args) => {
    const [prefix, year, padding] = args;
    expect(buildOrderNumberPreview(prefix, year, padding)).toBeNull();
  });
});

describe("annual revenue COP equivalence", () => {
  it("multiplies threshold and UVT using exact integer arithmetic", () => {
    expect(calculateAnnualRevenueEquivalence("3500", "5237400")).toEqual({
      totalCents: 18_330_900_000n,
      formattedCop: "$ 183.309.000 COP",
    });
    expect(calculateAnnualRevenueEquivalence("1", "1")).toEqual({
      totalCents: 1n,
      formattedCop: "$ 0,01 COP",
    });
  });

  it("supports the complete positive INT8 boundary", () => {
    expect(calculateAnnualRevenueEquivalence("1", MAX_INT8.toString())).toEqual({
      totalCents: MAX_INT8,
      formattedCop: "$ 92.233.720.368.547.758,07 COP",
    });
  });

  it("rejects values and products outside the financial INT8 range", () => {
    expect(calculateAnnualRevenueEquivalence("1", (MAX_INT8 + 1n).toString())).toBeNull();
    expect(calculateAnnualRevenueEquivalence("2", MAX_INT8.toString())).toBeNull();
  });

  it.each([
    ["", "5237400"],
    ["0", "5237400"],
    ["-1", "5237400"],
    ["1.5", "5237400"],
    ["1e3", "5237400"],
    ["abc", "5237400"],
    ["2147483648", "5237400"],
    ["3500", ""],
    ["3500", "0"],
    ["3500", "-1"],
    ["3500", "1.5"],
    ["3500", "abc"],
  ])("rejects malformed or out-of-domain operands", (threshold, uvtValue) => {
    expect(calculateAnnualRevenueEquivalence(threshold, uvtValue)).toBeNull();
  });
});

describe("UVT year options", () => {
  it("offers a compact list around the current year", () => {
    expect(buildUvtYearOptions(2026, 2026)).toEqual([2024, 2025, 2026, 2027, 2028]);
  });

  it("always retains a valid configured year and keeps options ordered", () => {
    expect(buildUvtYearOptions(2035, 2026)).toEqual([2024, 2025, 2026, 2027, 2028, 2035]);
    expect(buildUvtYearOptions(2020, 2026)).toEqual([2020, 2024, 2025, 2026, 2027, 2028]);
  });

  it("respects the four-digit backend boundaries", () => {
    expect(buildUvtYearOptions(9999, 2000)).toEqual([2000, 2001, 2002, 9999]);
    expect(() => buildUvtYearOptions(2026, 1999)).toThrow(RangeError);
    expect(() => buildUvtYearOptions(2026, 2026.5)).toThrow(RangeError);
  });
});

describe("store settings inline safety helpers", () => {
  it("detects unsafe HTML tags while allowing ordinary text and comparisons", () => {
    expect(hasUnsafeHtmlTag("Envío gratis > $150.000")).toBe(false);
    expect(hasUnsafeHtmlTag("Descuento < 10%")).toBe(false);
    expect(hasUnsafeHtmlTag("<b>Promo</b>")).toBe(true);
    expect(hasUnsafeHtmlTag("<!-- comentario -->")).toBe(true);
    expect(hasUnsafeHtmlTag("</script>")).toBe(true);
  });

  it.each(["", "/productos", "/categoria/audio?orden=precio", "https://mundonettech.co/guia"])(
    "accepts safe storefront href %s",
    (href) => {
      expect(isSafeStorefrontHref(href)).toBe(true);
    },
  );

  it.each([
    "productos",
    "//evil.test/productos",
    "http://mundonettech.co/productos",
    "javascript:alert(1)",
    "https://user:pass@mundonettech.co",
    "/productos con espacios",
    "/productos\\admin",
  ])("rejects unsafe storefront href %s", (href) => {
    expect(isSafeStorefrontHref(href)).toBe(false);
  });
});
