import { describe, expect, it } from "vitest";
import { pingPlan } from "./ping";
import { TABLE, tableGrid, tableThumb } from "./tableGrid";
import { deviceTables } from "./tables";

const mac = "00:50:79:66:68:01";
const totalWidth = (columns: { width: number }[]) =>
  2 * TABLE.inset + TABLE.gap * (columns.length - 1) + columns.reduce((sum, c) => sum + c.width, 0);

const run = pingPlan();
if (!run.ok) throw new Error(run.error);
const devices = run.value.stateAt(run.value.events.length - 1).devices;

describe("таблицы на телефоне", () => {
  it.each([320, 375, 390, 430])("таблицы сценария видны целиком при ширине %i", (width) => {
    const viewport = width - 2 * TABLE.side;
    for (const id of ["pc1", "pc2", "r1", "sw1"]) {
      const tables = deviceTables(devices[id], []);
      expect(tables.length).toBeGreaterThan(0);
      for (const table of tables) {
        const { columns, compact } = tableGrid(table, 1, viewport);
        expect(totalWidth(columns), id + " " + table.kind).toBeLessThanOrEqual(viewport);
        if (table.kind === "mac") expect(compact).toBe(false);
        if (table.kind === "route") expect(columns.map((c) => c.indices)).toEqual([[0], [1, 2], [3, 4]]);
        const indices = columns.flatMap((c) => c.indices).sort();
        expect(indices).toEqual(table.rows[0]!.cells.map((_, k) => k));
      }
    }
  });

  it("при повороте возвращает пять колонок, при крупном шрифте снова объединяет их", () => {
    const route = deviceTables(devices.pc1, []).find((t) => t.kind === "route")!;
    const viewport = 640;
    const standard = tableGrid(route, 1, viewport);
    const large = tableGrid(route, 1.5, viewport);
    expect(standard.columns).toHaveLength(5);
    expect(large.columns).toHaveLength(3);
    expect(totalWidth(large.columns)).toBeLessThanOrEqual(viewport);
    expect(totalWidth(large.fields)).toBeGreaterThan(viewport);
  });

  it("полные адреса, длинный интерфейс и метрика остаются в сетке при увеличении шрифта", () => {
    const tables = deviceTables({
      arp: [{ ip: "192.168.100.100", mac, iface: "eth0" }],
      routes: [
        { prefix: "0.0.0.0/0", source: "S", nextHop: "192.168.100.254", iface: "eth0", ad: 1, metric: 0 },
        { prefix: "192.168.100.128/25", source: "S", iface: "GigabitEthernet0/1", ad: 250, metric: 123456789 },
      ],
    }, []);
    for (const table of tables) {
      for (const scale of [1, 1.15, 1.5, 2, 3]) {
        const viewport = 320 - 2 * TABLE.side;
        const { columns } = tableGrid(table, scale, viewport);
        expect(totalWidth(columns)).toBeGreaterThan(viewport);
        for (const row of table.rows) {
          row.cells.forEach((value, k) => {
            const column = columns.find((c) => c.indices.includes(k))!;
            expect(column.width).toBeGreaterThanOrEqual(value.length * 9.64 * scale);
          });
        }
      }
    }
  });
});

describe("индикатор горизонтальной прокрутки", () => {
  it("скрыт до разметки и когда всё помещается, включая погрешность в полточки", () => {
    expect(tableThumb(0, 512, 0)).toBeNull();
    expect(tableThumb(390, 320, 0)).toBeNull();
    expect(tableThumb(320, 320.5, 0)).toBeNull();
  });

  it("показывает видимую долю, следует за прокруткой и остаётся внутри краёв", () => {
    expect(tableThumb(300, 500, -30)).toEqual({ x: 0, width: 180 });
    expect(tableThumb(300, 500, 100)).toEqual({ x: 60, width: 180 });
    expect(tableThumb(300, 500, 240)).toEqual({ x: 120, width: 180 });
    expect(tableThumb(300, 6000, 5700)).toEqual({ x: 276, width: 24 });
  });
});
