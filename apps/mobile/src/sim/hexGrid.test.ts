import { describe, expect, it } from "vitest";
import { byteUnderTap, hexGrid } from "./hexGrid";

describe("инспектор на узком экране", () => {
  it.each([320, 375, 390, 430])("HEX и все 74 байта доступны при ширине %i", (width) => {
    for (const scale of [1, 1.15, 1.25, 1.5, 2, 3]) {
      const available = width - 24;
      const grid = hexGrid(available, scale);
      expect(grid.offset + grid.cell * grid.cols).toBeLessThanOrEqual(available);
      if (scale === 1) expect(grid.cols).toBe(8);
      expect([1, 2, 4, 8]).toContain(grid.cols);
      expect(grid.cell).toBeGreaterThanOrEqual(30 * scale);
      expect(grid.height).toBeGreaterThanOrEqual(32 * scale);
      for (let i = 0; i < 74; i++) {
        const x = grid.offset + (i % grid.cols + 0.5) * grid.cell;
        const y = (Math.floor(i / grid.cols) + 0.5) * grid.height;
        expect(byteUnderTap(grid, 74, x, y)).toBe(i);
      }
    }
  });

  it("при переходе с 16 колонок на 8 нажатие по TTL выбирает тот же байт", () => {
    const wide = hexGrid(600, 1);
    const narrow = hexGrid(296, 1);
    expect(byteUnderTap(wide, 74, wide.offset + 6.5 * wide.cell, wide.height * 1.5)).toBe(22);
    expect(byteUnderTap(narrow, 74, narrow.offset + 6.5 * narrow.cell, narrow.height * 2.5)).toBe(22);
  });

  it("16 байт требуют места для всех 16 ячеек и смещения при текущем шрифте", () => {
    expect(hexGrid(525, 1).cols).toBe(8);
    expect(hexGrid(526, 1).cols).toBe(16);
    expect(hexGrid(526, 1.5).cols).toBe(8);
    expect(hexGrid(789, 1.5).cols).toBe(16);
  });

  it("отступ, смещение и пустой хвост не захватывают соседние байты", () => {
    const grid = hexGrid(296, 1);
    for (const [x, y] of [[0, 0], [grid.offset, -1], [grid.offset + 8 * grid.cell, 0], [grid.offset + 2 * grid.cell, grid.height * 9]] as const) {
      expect(byteUnderTap(grid, 74, x, y)).toBeNull();
    }
  });
});
