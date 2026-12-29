import { expect, it } from "vitest";
import { reading } from "./reading";

it("сохраняет подписи терминов и уроков внутри выделенного текста и списков", () => {
  expect(reading("# Кадр\n1. **[EtherType](term:ethertype)**\n   в кадре\n- [про ARP](lesson:arp-basics)\n\n## Итог")).toEqual([
    { kind: "title", text: "Кадр" },
    { kind: "paragraph", marker: "1.", text: "**EtherType** в кадре" },
    { kind: "paragraph", marker: "•", text: "про ARP" },
    { kind: "section", text: "Итог" },
  ]);
});

it("переносит подписи столбцов к значениям каждой строки узкой таблицы", () => {
  expect(reading("| Узел | Порт |\r\n| :--- | ---: |\r\n| A | 1 |\r\n| B | 2 |\r\n\r\nТекст")).toEqual([
    { kind: "row", text: "Узел: A\nПорт: 1" },
    { kind: "row", text: "Узел: B\nПорт: 2" },
    { kind: "paragraph", text: "Текст" },
  ]);
});
