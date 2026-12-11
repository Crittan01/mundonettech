"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { selectStyles } from "../../ui/select-styles";

const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

function subscribeViewport(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getIsDesktopSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

function getIsDesktopServerSnapshot(): boolean {
  return true;
}

export interface AdminDataTableColumn {
  readonly key: string;
  readonly header: string;
  readonly align?: "left" | "right" | undefined;
  readonly sortable?: boolean | undefined;
  readonly mono?: boolean | undefined;
  readonly hideOnMobile?: boolean | undefined;
}

export interface AdminDataTableRow {
  readonly id: string;
  readonly cells: Readonly<Record<string, ReactNode>>;
  readonly sortValues?: Readonly<Record<string, string | number | bigint>> | undefined;
  readonly mobileTitle: ReactNode;
  readonly mobileSubtitle?: ReactNode | undefined;
  readonly mobileBadge?: ReactNode | undefined;
  readonly mobileFooter?: ReactNode | undefined;
  readonly testId?: string | undefined;
}

export type AdminTableSortDirection = "asc" | "desc";

export interface AdminTableSortState {
  readonly key: string;
  readonly direction: AdminTableSortDirection;
}

function isMissingSortValue(
  value: string | number | bigint | null | undefined,
): value is null | undefined {
  return (
    value === undefined || value === null || (typeof value === "number" && Number.isNaN(value))
  );
}

function compareNumberAndBigInt(num: number, big: bigint): number {
  if (!Number.isFinite(num)) {
    return num === Number.POSITIVE_INFINITY ? 1 : -1;
  }
  const truncated = Math.trunc(num);
  const truncatedBig = BigInt(truncated);
  if (truncatedBig < big) return -1;
  if (truncatedBig > big) return 1;
  const fraction = num - truncated;
  if (fraction > 0) return 1;
  if (fraction < 0) return -1;
  return 0;
}

function compareSortValues(
  left: string | number | bigint,
  right: string | number | bigint,
): number {
  if (typeof left === "number" && typeof right === "number") {
    if (left === right) return 0;
    return left < right ? -1 : 1;
  }
  if (typeof left === "bigint" && typeof right === "bigint") {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  if (typeof left === "number" && typeof right === "bigint") {
    return compareNumberAndBigInt(left, right);
  }
  if (typeof left === "bigint" && typeof right === "number") {
    return -compareNumberAndBigInt(right, left);
  }
  return String(left).localeCompare(String(right), "es-CO", {
    numeric: true,
    sensitivity: "base",
  });
}

export function sortAdminTableRows(
  rows: readonly AdminDataTableRow[],
  sort: AdminTableSortState | null,
): readonly AdminDataTableRow[] {
  if (!sort) return rows;
  const factor = sort.direction === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const leftValue = left.row.sortValues?.[sort.key];
      const rightValue = right.row.sortValues?.[sort.key];
      if (isMissingSortValue(leftValue) && isMissingSortValue(rightValue)) {
        return left.index - right.index;
      }
      if (isMissingSortValue(leftValue)) return 1;
      if (isMissingSortValue(rightValue)) return -1;
      const diff = compareSortValues(leftValue, rightValue);
      if (diff !== 0) return diff * factor;
      return left.index - right.index;
    })
    .map((entry) => entry.row);
}

export function AdminDataTable({
  caption,
  ariaLabel,
  columns,
  rows,
  toolbar,
  minWidthClass = "min-w-[780px]",
  defaultSort = null,
}: {
  readonly caption: string;
  readonly ariaLabel: string;
  readonly columns: readonly AdminDataTableColumn[];
  readonly rows: readonly AdminDataTableRow[];
  readonly toolbar?: ReactNode;
  readonly minWidthClass?: string | undefined;
  readonly defaultSort?: AdminTableSortState | null | undefined;
}) {
  const sortSelectId = useId();
  const [sort, setSort] = useState<AdminTableSortState | null>(defaultSort);
  const isDesktop = useSyncExternalStore(
    subscribeViewport,
    getIsDesktopSnapshot,
    getIsDesktopServerSnapshot,
  );

  const sortedRows = useMemo(() => sortAdminTableRows(rows, sort), [rows, sort]);
  const mobileColumns = useMemo(() => columns.filter((column) => !column.hideOnMobile), [columns]);
  const sortableColumns = useMemo(() => columns.filter((column) => column.sortable), [columns]);

  function toggleSort(columnKey: string) {
    setSort((current) => {
      if (!current || current.key !== columnKey) {
        return { key: columnKey, direction: "asc" };
      }
      if (current.direction === "asc") {
        return { key: columnKey, direction: "desc" };
      }
      return null;
    });
  }

  return (
    <div className="min-w-0 space-y-3">
      {isDesktop ? (
        <div className="mnt-admin-surface hidden overflow-hidden rounded-xl border border-border/80 bg-card lg:block">
          {toolbar ? (
            <div className="border-b border-border/75 bg-secondary/35 px-4 py-3">{toolbar}</div>
          ) : null}
          <div className="relative">
            <div
              role="region"
              aria-label={ariaLabel}
              tabIndex={0}
              className="overflow-x-auto outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <table className={`w-full ${minWidthClass} text-left text-sm`}>
                <caption className="sr-only">{caption}</caption>
                <thead className="border-b border-border/80 bg-secondary/60 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  <tr>
                    {columns.map((column) => {
                      const isSorted = sort?.key === column.key;
                      const ariaSort = column.sortable
                        ? isSorted
                          ? sort.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                        : undefined;
                      return (
                        <th
                          key={column.key}
                          scope="col"
                          aria-sort={ariaSort}
                          className={`px-3 py-3 xl:px-4 ${column.align === "right" ? "text-right" : "text-left"}`}
                        >
                          {column.sortable ? (
                            <button
                              type="button"
                              onClick={() => toggleSort(column.key)}
                              className={`-mx-2 inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring hover-fine:bg-card hover-fine:text-primary ${
                                column.align === "right" ? "flex-row-reverse" : ""
                              }`}
                            >
                              <span>{column.header}</span>
                              {isSorted ? (
                                sort.direction === "asc" ? (
                                  <ArrowUp
                                    className="size-3.5 shrink-0 text-primary"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ArrowDown
                                    className="size-3.5 shrink-0 text-primary"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                )
                              ) : (
                                <ArrowUpDown
                                  className="size-3.5 shrink-0 text-muted-foreground"
                                  strokeWidth={2}
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          ) : (
                            column.header
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/65">
                  {sortedRows.map((row) => (
                    <tr
                      key={row.id}
                      data-testid={row.testId}
                      className="align-top transition-colors duration-150 hover-fine:bg-accent/35"
                    >
                      {columns.map((column, index) => {
                        const content = row.cells[column.key] ?? "—";
                        const cellClass = `px-3 py-3 xl:px-4 ${
                          column.align === "right" ? "text-right" : "text-left"
                        } ${column.mono ? "font-mono tabular-nums" : ""}`.trim();
                        if (index === 0) {
                          return (
                            <th key={column.key} scope="row" className={`${cellClass} font-medium`}>
                              {content}
                            </th>
                          );
                        }
                        return (
                          <td key={column.key} className={cellClass}>
                            {content}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-card/90 to-transparent xl:hidden"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {toolbar ? (
            <div className="rounded-xl border border-border/80 bg-card p-3.5 shadow-2xs">
              {toolbar}
            </div>
          ) : null}
          {sortableColumns.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-card p-3 text-xs shadow-2xs">
              <label htmlFor={sortSelectId} className="font-medium text-muted-foreground">
                Ordenar por
              </label>
              <select
                id={sortSelectId}
                aria-label={`Ordenar ${ariaLabel}`}
                value={sort?.key ?? ""}
                onChange={(event) => {
                  const key = event.target.value;
                  setSort(key ? { key, direction: sort?.direction ?? "asc" } : null);
                }}
                className={selectStyles({
                  compact: true,
                  fullWidth: false,
                  className: "min-w-0 flex-1",
                })}
              >
                <option value="">Orden predeterminado</option>
                {sortableColumns.map((column) => (
                  <option key={column.key} value={column.key}>
                    {column.header}
                  </option>
                ))}
              </select>
              {sort ? (
                <button
                  type="button"
                  onClick={() =>
                    setSort((current) =>
                      current
                        ? {
                            key: current.key,
                            direction: current.direction === "asc" ? "desc" : "asc",
                          }
                        : null,
                    )
                  }
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-secondary px-3 text-xs font-semibold text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring hover-fine:border-primary/40 hover-fine:bg-accent hover-fine:text-accent-foreground"
                >
                  {sort.direction === "asc" ? (
                    <>
                      <ArrowUp className="size-3.5 text-primary" aria-hidden="true" />
                      <span>Ascendente</span>
                      <span className="sr-only"> (cambiar a descendente)</span>
                    </>
                  ) : (
                    <>
                      <ArrowDown className="size-3.5 text-primary" aria-hidden="true" />
                      <span>Descendente</span>
                      <span className="sr-only"> (cambiar a ascendente)</span>
                    </>
                  )}
                </button>
              ) : null}
            </div>
          ) : null}
          <div className={sortedRows.length === 1 ? "grid gap-3" : "grid gap-3 md:grid-cols-2"}>
            {sortedRows.map((row) => (
              <article
                key={row.id}
                data-testid={row.testId ? `${row.testId}-card` : undefined}
                className="mnt-admin-surface flex min-w-0 flex-col justify-between rounded-xl border border-border/80 bg-card p-4 text-sm"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-semibold wrap-anywhere text-foreground">
                        {row.mobileTitle}
                      </div>
                      {row.mobileSubtitle ? (
                        <div className="text-xs wrap-anywhere text-muted-foreground">
                          {row.mobileSubtitle}
                        </div>
                      ) : null}
                    </div>
                    {row.mobileBadge ? <div className="shrink-0">{row.mobileBadge}</div> : null}
                  </div>
                  {mobileColumns.length > 0 ? (
                    <dl className="divide-y divide-border/55 border-t border-border/70 text-xs">
                      {mobileColumns.map((column) => (
                        <div
                          key={column.key}
                          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
                        >
                          <dt className="shrink-0 font-medium text-muted-foreground">
                            {column.header}
                          </dt>
                          <dd
                            className={`min-w-0 text-right font-medium wrap-anywhere text-foreground ${
                              column.mono ? "font-mono tabular-nums" : ""
                            }`}
                          >
                            {row.cells[column.key] ?? "—"}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </div>
                {row.mobileFooter ? (
                  <div className="mt-2 min-w-0 border-t border-border/70 pt-3">
                    {row.mobileFooter}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
