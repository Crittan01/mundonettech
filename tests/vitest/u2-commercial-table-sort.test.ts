import { describe, expect, it } from "vitest";

import {
  sortAdminTableRows,
  type AdminDataTableRow,
} from "../../apps/web/components/admin/ui/admin-data-table";

describe("U2 exact BigInt commercial table sorting", () => {
  it("orders monetary values beyond the JavaScript safe integer without conversion to Number", () => {
    const rows: readonly AdminDataTableRow[] = [
      {
        id: "upper",
        mobileTitle: "Upper",
        cells: { price: "$ 90.071.992.547.409,95" },
        sortValues: { price: 9_007_199_254_740_995n },
      },
      {
        id: "lower",
        mobileTitle: "Lower",
        cells: { price: "$ 90.071.992.547.409,93" },
        sortValues: { price: 9_007_199_254_740_993n },
      },
      {
        id: "zero",
        mobileTitle: "Zero",
        cells: { price: "$ 0" },
        sortValues: { price: 0n },
      },
    ];

    expect(
      sortAdminTableRows(rows, { key: "price", direction: "asc" }).map((row) => row.id),
    ).toEqual(["zero", "lower", "upper"]);
    expect(
      sortAdminTableRows(rows, { key: "price", direction: "desc" }).map((row) => row.id),
    ).toEqual(["upper", "lower", "zero"]);
  });

  it("keeps negative values and stable ordering exact", () => {
    const rows: readonly AdminDataTableRow[] = [
      { id: "positive", mobileTitle: "Positive", cells: {}, sortValues: { price: 1n } },
      { id: "negative", mobileTitle: "Negative", cells: {}, sortValues: { price: -1n } },
      { id: "same-a", mobileTitle: "Same A", cells: {}, sortValues: { price: 0n } },
      { id: "same-b", mobileTitle: "Same B", cells: {}, sortValues: { price: 0n } },
    ];

    expect(
      sortAdminTableRows(rows, { key: "price", direction: "asc" }).map((row) => row.id),
    ).toEqual(["negative", "same-a", "same-b", "positive"]);
  });

  it("keeps missing/NaN values last in both directions, orders below MIN_SAFE_INTEGER and handles mixed bigint/number", () => {
    const missingRows: readonly AdminDataTableRow[] = [
      { id: "missing", mobileTitle: "Missing", cells: {}, sortValues: {} },
      { id: "nan", mobileTitle: "NaN", cells: {}, sortValues: { price: Number.NaN } },
      { id: "low", mobileTitle: "Low", cells: {}, sortValues: { price: -9_007_199_254_740_995n } },
      { id: "mid", mobileTitle: "Mid", cells: {}, sortValues: { price: -9_007_199_254_740_993n } },
      { id: "high", mobileTitle: "High", cells: {}, sortValues: { price: 100n } },
    ];
    expect(
      sortAdminTableRows(missingRows, { key: "price", direction: "asc" }).map((row) => row.id),
    ).toEqual(["low", "mid", "high", "missing", "nan"]);
    expect(
      sortAdminTableRows(missingRows, { key: "price", direction: "desc" }).map((row) => row.id),
    ).toEqual(["high", "mid", "low", "missing", "nan"]);

    const mixedRows: readonly AdminDataTableRow[] = [
      { id: "neg-two", mobileTitle: "-2", cells: {}, sortValues: { price: -2 } },
      { id: "neg-ten", mobileTitle: "-10n", cells: {}, sortValues: { price: -10n } },
      { id: "zero", mobileTitle: "0n", cells: {}, sortValues: { price: 0n } },
      { id: "pos-five", mobileTitle: "5", cells: {}, sortValues: { price: 5 } },
    ];
    expect(
      sortAdminTableRows(mixedRows, { key: "price", direction: "asc" }).map((row) => row.id),
    ).toEqual(["neg-ten", "neg-two", "zero", "pos-five"]);
  });
});
