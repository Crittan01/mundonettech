import { parseStrictInteger } from "../../forms/numeric-utils";

export const MAX_STOCK_QUANTITY = 1_000_000;

export interface StockAdjustmentDraft {
  readonly onHand: number;
  readonly safetyStock: number;
  readonly available: number;
}

export function parseStockAdjustmentDraft(
  onHandValue: string,
  safetyStockValue: string,
  committed: number,
): StockAdjustmentDraft | null {
  if (!Number.isInteger(committed) || committed < 0 || committed > MAX_STOCK_QUANTITY) {
    return null;
  }
  const onHand = parseStrictInteger(onHandValue, {
    min: committed,
    max: MAX_STOCK_QUANTITY,
  });
  const safetyStock = parseStrictInteger(safetyStockValue, {
    min: 0,
    max: MAX_STOCK_QUANTITY,
  });
  if (!onHand.ok || !safetyStock.ok || onHand.integer === null || safetyStock.integer === null) {
    return null;
  }
  return {
    onHand: onHand.integer,
    safetyStock: safetyStock.integer,
    available: Math.max(0, onHand.integer - committed - safetyStock.integer),
  };
}
