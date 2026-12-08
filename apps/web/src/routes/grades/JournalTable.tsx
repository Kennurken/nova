import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "../../lib/cx";
import { useT } from "../../lib/i18n";
import { Skeleton } from "../../ui/States";
import { LOW_POINTS } from "./GradeCell";

export interface JournalColumn {
  id: string;
  header: ReactNode;
  /** Lecture: a narrower column. */
  narrow?: boolean;
  /** First column of the РК1 / РК2 / exam group: a divider on its left. */
  groupStart?: boolean;
  milestone?: boolean;
}

export interface JournalRow {
  id: string;
  /** "Фамилия И." */
  name: string;
  /** Shown on hover (`title`) and to screen readers. */
  fullName: string;
}

export interface JournalTableProps {
  caption: string;
  columns: readonly JournalColumn[];
  rows: readonly JournalRow[];
  loading: boolean;
  cell: (
    row: JournalRow,
    rowIndex: number,
    column: JournalColumn,
    columnIndex: number,
  ) => ReactNode;
}

const SKELETON_ROWS = ["a", "b", "c", "d", "e"];

/**
 * The grade grid (FE5): students pinned on the left, dates pinned on top, so a long
 * term keeps its context. Only this box scrolls sideways; a soft shadow at an edge
 * says there is more past it. Scroll state goes straight to data attributes, so
 * scrolling never re-renders the cells.
 */
export function JournalTable({ caption, columns, rows, loading, cell }: JournalTableProps) {
  const t = useT();
  const frame = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const box = scroller.current;
    const outer = frame.current;
    if (!box || !outer) return;
    const update = () => {
      const left = box.scrollLeft > 1;
      const right = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
      if (outer.dataset["left"] !== String(left)) outer.dataset["left"] = String(left);
      if (outer.dataset["right"] !== String(right)) outer.dataset["right"] = String(right);
    };
    update();
    box.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    observer?.observe(box);
    const table = box.firstElementChild;
    if (table) observer?.observe(table);
    return () => {
      box.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, []);

  const columnClass = (column: JournalColumn) =>
    cx(
      "border-b border-line",
      column.narrow ? "w-[48px] min-w-[48px]" : column.milestone ? "min-w-[76px]" : "min-w-[64px]",
      column.groupStart && "border-l-2 border-l-line",
      column.milestone && "bg-paper",
    );

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-10">
      <div
        ref={frame}
        className="group/journal relative min-w-0"
        data-left="false"
        data-right="false"
      >
        <div
          ref={scroller}
          // Focusable so a keyboard can scroll it; named for screen readers.
          tabIndex={0}
          role="region"
          aria-label={caption}
          className="max-h-[min(720px,calc(100dvh-260px))] min-h-[200px] overflow-auto overscroll-x-contain rounded-lg focus-visible:outline-2 focus-visible:outline-signal"
        >
          <table
            className="border-separate border-spacing-0 text-table"
            aria-busy={loading || undefined}
          >
            <caption className="sr-only">
              {caption}
              {loading ? `. ${t("state.loading")}` : ""}
            </caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky top-0 left-0 z-30 border-b border-line bg-surface px-12 py-8 text-left align-bottom text-small font-medium text-sub"
                >
                  {t("grades.studentColumn")}
                </th>
                {columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    className={cx(
                      "sticky top-0 z-20 px-6 py-8 text-right align-bottom font-normal",
                      columnClass(column),
                      !column.milestone && "bg-surface",
                    )}
                  >
                    {column.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading
                ? SKELETON_ROWS.map((key) => (
                    <tr key={key}>
                      <td className="sticky left-0 z-10 border-b border-line bg-surface px-12 py-10">
                        <Skeleton className="h-16 w-[120px]" />
                      </td>
                      {columns.map((column) => (
                        <td key={column.id} className={cx("px-10 py-10", columnClass(column))}>
                          <Skeleton className="ml-auto h-16 w-[24px]" />
                        </td>
                      ))}
                    </tr>
                  ))
                : rows.length === 0
                  ? [
                      <tr key="empty">
                        <td
                          colSpan={columns.length + 1}
                          className="sticky left-0 px-12 py-20 text-left text-small text-sub"
                        >
                          {t("grades.noStudents")}
                        </td>
                      </tr>,
                    ]
                  : rows.map((row, rowIndex) => (
                      <tr key={row.id} className="group/row">
                        <th
                          scope="row"
                          title={row.fullName}
                          className={cx(
                            "sticky left-0 z-10 max-w-[200px] truncate border-b border-line bg-surface px-12 py-6 text-left font-medium whitespace-nowrap text-ink",
                            // Shadow on the pinned column once the dates slide under it.
                            "transition-[box-shadow] duration-state group-data-[left=true]/journal:shadow-[6px_0_8px_-6px_rgb(16_24_40/0.18)]",
                          )}
                        >
                          <span aria-hidden>{row.name}</span>
                          <span className="sr-only">{row.fullName}</span>
                        </th>
                        {columns.map((column, columnIndex) => (
                          <td
                            key={column.id}
                            className={cx("p-0 align-middle", columnClass(column))}
                          >
                            {cell(row, rowIndex, column, columnIndex)}
                          </td>
                        ))}
                      </tr>
                    ))}
            </tbody>
          </table>
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-[24px] rounded-r-lg bg-linear-to-l from-ink/10 to-transparent opacity-0 transition-opacity duration-state group-data-[right=true]/journal:opacity-100"
        />
      </div>

      <dl className="flex flex-wrap gap-x-20 gap-y-6 px-4 text-small text-sub">
        <dt className="sr-only">{t("grades.legend.title")}</dt>
        <dd className="flex items-center gap-8">
          <span aria-hidden className="font-semibold text-busy tabular-nums">
            {LOW_POINTS - 8}
          </span>
          {t("grades.legend.low")}
        </dd>
        <dd className="flex items-center gap-8">
          <span
            aria-hidden
            className="relative inline-block py-4 pr-10 pl-4 font-medium text-ink tabular-nums"
          >
            68
            <span className="absolute top-0 right-0 size-6 bg-sub/60 [clip-path:polygon(0_0,100%_0,100%_100%)]" />
          </span>
          {t("grades.legend.history")}
        </dd>
      </dl>
    </div>
  );
}
