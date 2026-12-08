/**
 * Arrow-key moves between journal cells. Each focusable cell carries
 * `data-cell="row:column"`; a move skips cells that can't take focus
 * (read-only and empty) until it finds one or runs off the table.
 */
export type Direction = "up" | "down" | "left" | "right";

const STEP: Record<Direction, [number, number]> = {
  up: [-1, 0],
  down: [1, 0],
  left: [0, -1],
  right: [0, 1],
};

const MAX_SKIP = 200;

/** Focuses the next cell from `from` in `direction`. False when there is none. */
export function focusCell(from: HTMLElement, direction: Direction): boolean {
  const table = from.closest("table");
  const position = from.dataset["cell"];
  if (!table || !position) return false;
  const [row, column] = position.split(":").map(Number);
  if (row === undefined || column === undefined || Number.isNaN(row) || Number.isNaN(column)) {
    return false;
  }
  const [dr, dc] = STEP[direction];
  for (let step = 1; step <= MAX_SKIP; step += 1) {
    const r = row + dr * step;
    const c = column + dc * step;
    if (r < 0 || c < 0) return false;
    const next = table.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`);
    if (next) {
      next.focus();
      next.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      return true;
    }
  }
  return false;
}
