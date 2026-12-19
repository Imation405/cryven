import { describe, expect, it } from "vitest";
import { BUNDLE_FORMAT, buildBundle, checkContent } from "../src/index";
import { readContent } from "./load";

const { files, media } = readContent();

function bundleOf(f: Record<string, string>) {
  const r = buildBundle(checkContent(f, media));
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return r.bundle;
}

describe("buildBundle", () => {
  it("собирает весь content/", () => {
    const b = bundleOf(files);
    expect(b.format).toBe(BUNDLE_FORMAT);
    expect(b.tracks.map((t) => t.id)).toEqual(["basics"]);
    expect(b.lessons.map((l) => l.id)).toEqual(["arp-basics", "ethernet-frame", "icmp-ping", "router-forwarding", "switch-learning"]);
    expect(b.questions.map((q) => q.id)).toEqual([...b.questions.map((q) => q.id)].sort());
    expect(b.questions).toHaveLength(21);
    expect(b.decks.map((d) => d.id)).toEqual(["basics-arp", "basics-ethernet", "basics-ip"]);
    expect(b.glossary.terms.length).toBeGreaterThan(0);
    expect(b.media).toEqual(["media/arp/request-reply.svg"]);
    expect(b.texts.ru?.["les.arp-basics.title"]).toBe("ARP: как узнать MAC-адрес по IP");
    expect(b.texts.uz).toBeUndefined();
  });

  it("сценарий — meta, топология и конфигурации, без трассы", () => {
    const [s] = bundleOf(files).scenarios;
    expect(Object.keys(s!)).toEqual(["meta", "topology", "scenario"]);
    expect(s!.meta.id).toBe("ping-via-router");
    expect(s!.topology).toEqual(JSON.parse(files["scenarios/ping-via-router/topology.json"]!));
  });

  it("результат не зависит от порядка файлов", () => {
    const reversed = Object.fromEntries(Object.entries(files).reverse());
    expect(JSON.stringify(bundleOf(reversed))).toBe(JSON.stringify(bundleOf(files)));
  });

  it("контент с ошибками не собирается", () => {
    const broken = { ...files, "lessons/arp-basics.json": files["lessons/arp-basics.json"]!.replace('"est_minutes": 8', '"est_minutes": "8"') };
    const r = buildBundle(checkContent(broken, media));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join("\n")).toMatch(/lessons\/arp-basics\.json/);
  });
});
