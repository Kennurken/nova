import type { ReactNode } from "react";
import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";
import {
  EmptyState,
  ErrorState,
  Skeleton,
  type EmptyStateProps,
  type ErrorStateProps,
} from "./States";

export interface Column<Row> {
  id: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  /** Numbers and times: right-aligned, tabular. */
  numeric?: boolean;
  /** Hidden below the `stack` breakpoint, for secondary columns. */
  secondary?: boolean;
}

export interface DataTableProps<Row> {
  /** Names the table for screen readers. */
  caption: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  loading?: boolean;
  error?: ErrorStateProps | null;
  empty: EmptyStateProps;
  className?: string;
}

const isBlank = (value: ReactNode) => value === null || value === undefined || value === "";

const SKELETON_ROWS = ["a", "b", "c", "d"];

/** Dense data table with loading, empty and error states built in. */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  loading = false,
  error = null,
  empty,
  className,
}: DataTableProps<Row>) {
  const t = useT();
  const cellClass = (column: Column<Row>) =>
    cx(
      "px-16 py-10 align-top",
      column.numeric ? "text-right tabular-nums whitespace-nowrap" : "text-left",
      column.secondary && "hidden stack:table-cell",
    );

  let body: ReactNode;
  if (loading) {
    body = SKELETON_ROWS.map((key) => (
      <tr key={key} className="border-b border-line last:border-0">
        {columns.map((column) => (
          <td key={column.id} className={cellClass(column)}>
            <Skeleton className={cx("h-16", column.numeric ? "ml-auto w-32" : "w-full")} />
          </td>
        ))}
      </tr>
    ));
  } else if (error) {
    body = (
      <tr>
        <td colSpan={columns.length}>
          <ErrorState {...error} />
        </td>
      </tr>
    );
  } else if (rows.length === 0) {
    body = (
      <tr>
        <td colSpan={columns.length}>
          <EmptyState {...empty} />
        </td>
      </tr>
    );
  } else {
    body = rows.map((row) => (
      <tr key={rowKey(row)} className="border-b border-line last:border-0">
        {columns.map((column) => {
          const value = column.cell(row);
          return (
            <td key={column.id} className={cellClass(column)}>
              {isBlank(value) ? <span className="text-sub">{t("state.noValue")}</span> : value}
            </td>
          );
        })}
      </tr>
    ));
  }

  return (
    <div
      // Scrolls sideways inside its panel on narrow screens; focusable so keyboards can scroll it.
      tabIndex={0}
      role="region"
      aria-label={caption}
      // `relative` keeps absolutely placed screen-reader text inside the scroll box.
      className={cx("relative overflow-x-auto rounded-lg", className)}
    >
      <table className="w-full border-collapse text-table" aria-busy={loading || undefined}>
        <caption className="sr-only">
          {caption}
          {loading ? `. ${t("state.loading")}` : ""}
        </caption>
        <thead>
          <tr className="border-b border-line">
            {columns.map((column) => (
              <th
                key={column.id}
                scope="col"
                className={cx(cellClass(column), "font-medium text-sub")}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
    </div>
  );
}
