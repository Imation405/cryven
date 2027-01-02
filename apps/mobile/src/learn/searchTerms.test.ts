import { describe, expect, it } from "vitest";
import glossary from "../../../../content/glossary.json";
import { searchTerms } from "./searchTerms";

const ids = (q: string) => searchTerms(q).map(t => t.id);

describe("Офлайн-справочник", () => {
  it("находит статьи по частям русских и английских названий, учитывая дефисы", () => {
    expect(ids("  ШЛЮЗ  по умол ")).toEqual(["default-gateway"]);
    expect(ids("Gateway default")).toEqual(["default-gateway"]);
    expect(ids("MAC‑адрес")).toEqual(["mac-address"]);
    expect(ids("address resolution")).toEqual(["arp"]);
  });

  it("фильтрует по теме и не показывает посторонних статей", () => {
    const ipv4 = ids("IPv4");
    expect(ipv4).toContain("default-gateway");
    expect(ipv4).toEqual(glossary.terms.filter(term => term.tags.includes("ipv4")).map(term => term.id));
    expect(ids("l2 IPv4")).toEqual(["arp"]);
    expect(ids("Маршрутизация")).toEqual(ids("routing"));
    expect(ids("нет такого термина")).toEqual([]);
  });

  it("пустой поиск возвращает все статьи со ссылками только из контента", () => {
    const all = searchTerms("  ");
    expect(all.map(term => term.id)).toEqual(glossary.terms.map(term => term.id));
    expect(all.every(term => term.title && term.definition && term.english)).toBe(true);
    expect(all.filter(t => t.hasLesson).map(t => t.id)).toEqual(["arp", "mac-address", "default-gateway"]);
  });
});
