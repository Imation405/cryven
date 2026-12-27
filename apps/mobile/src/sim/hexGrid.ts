import { hexColumns } from "./inspector";

/** Все размеры в точках. Размеры шрифта в самой сетке масштабирует система. */
export function hexGrid(width: number, fontScale: number) {
  const scale = Math.max(1, fontScale);
  // Между парами 16-пунктового Menlo оставляем примерно ширину одной цифры.
  const offset = Math.ceil(46 * scale);
  const fit = hexColumns(width, Math.ceil(30 * scale), offset);
  // При увеличении шрифта строки по 4 или 2 байта сохраняют привычные смещения.
  const cols = fit >= 8 ? fit : fit >= 4 ? 4 : fit >= 2 ? 2 : 1;
  const cell = Math.min(Math.floor((width - offset) / cols), Math.ceil(46 * scale));
  const height = Math.ceil(32 * scale);
  return { cols, offset, cell: Math.max(1, cell), height };
}

/** Координаты относительно панели. Смещения слева и пустой хвост не выбирают байт. */
export function byteUnderTap(grid: ReturnType<typeof hexGrid>, length: number, x: number, y: number) {
  const col = Math.floor((x - grid.offset) / grid.cell);
  const index = Math.floor(y / grid.height) * grid.cols + col;
  return col >= 0 && col < grid.cols && index >= 0 && index < length ? index : null;
}
