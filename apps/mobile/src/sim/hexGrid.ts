import { hexColumns } from "./inspector";

/** Все размеры в точках. Размеры шрифта в самой сетке масштабирует система. */
export function hexGrid(width: number, fontScale: number) {
  const scale = Math.max(1, fontScale);
  const offset = Math.ceil(38 * scale);
  const cols = hexColumns(width, 19 * scale, offset);
  const cell = Math.min(Math.floor((width - offset) / cols), Math.ceil(38 * scale));
  const height = Math.ceil((cols < 16 ? 28 : 24) * scale);
  return { cols, offset, cell: Math.max(1, cell), height };
}

/** Координаты относительно панели. Смещения слева и пустой хвост не выбирают байт. */
export function byteUnderTap(grid: ReturnType<typeof hexGrid>, length: number, x: number, y: number) {
  const col = Math.floor((x - grid.offset) / grid.cell);
  const index = Math.floor(y / grid.height) * grid.cols + col;
  return col >= 0 && col < grid.cols && index >= 0 && index < length ? index : null;
}
