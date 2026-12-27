import { describe, expect, it } from "vitest";
import { TABLE, tableColumns } from "./tableGrid";
import { deviceTables, type TableView } from "./tables";

const mac = "00:50:79:66:68:01";
const widthWithMargins = (table: TableView) => {
  const cols = tableColumns(table, 1);
  return 2 * (TABLE.side + TABLE.inset) + TABLE.gap * (cols.length - 1) + cols.reduce((sum, c) => sum + c.width, 0);
};

describe("таблицы на телефоне", () => {
  it("обычная строка MAC видна целиком при ширине 320", () => {
    const table = deviceTables({ mac: [{ vlan: 1, mac, port: "Gi0/1" }] }, [])[0]!;
    expect(widthWithMargins(table)).toBeLessThanOrEqual(320);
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
      expect(widthWithMargins(table)).toBeGreaterThan(390);
      for (const scale of [1, 1.15, 1.5, 2, 3]) {
        const cols = tableColumns(table, scale);
        for (const row of table.rows) {
          row.cells.forEach((value, k) => {
            expect(cols[k]!.width).toBeGreaterThanOrEqual(value.length * 9.64 * scale);
          });
        }
      }
    }
  });
});
