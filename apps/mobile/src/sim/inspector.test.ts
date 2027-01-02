import { decodeFrame, fixtures, NETSIM_I18N_RU } from "@cryven/netsim";
import { describe, expect, it } from "vitest";
import { hasText } from "../i18n";
import {
  byteRange, diffBytes, diffFields, fieldAtByte, fieldBits, hexColumns, inspectorRows, inspectorScroll, routerPair, txAt, type InspectorRow,
} from "./inspector";
import { buildPlan, type Plan } from "./plan";

describe("показ выбранного поля после раскрытия", () => {
  const view = { viewport: { top: 100, height: 500 }, offset: 300, contentHeight: 1400, stickyHeight: 0 };

  it.each([0, 260])("поднимает раскрывшуюся внизу строку только на недостающие 120 точек (HEX: %i)", (stickyHeight) => {
    const field = { top: 560, height: 160 };
    expect(inspectorScroll({ ...view, stickyHeight, field })).toBe(420);
    expect(inspectorScroll({ ...view, stickyHeight, field: { ...field, top: 440 } })).toBeNull();
  });

  it("возвращает строку из-под закреплённой панели после сворачивания предыдущей", () => {
    const field = { top: 230, height: 100 };
    expect(inspectorScroll({ ...view, field, stickyHeight: 200 })).toBe(230);
    expect(inspectorScroll({ ...view, field })).toBeNull();
  });

  it("при крупном шрифте показывает расшифровку, даже если биты и заголовок заняли весь экран", () => {
    const field = { top: 460, height: 740 };
    const description = { top: 990, height: 200 };
    expect(inspectorScroll({ ...view, field, description })).toBe(890);
  });

  it("если сам текст выше свободного места, начинает с его первой строки под HEX", () => {
    const field = { top: 485, height: 470 };
    const description = { top: 560, height: 380 };
    expect(inspectorScroll({ ...view, field, description, stickyHeight: 280 })).toBe(480);
  });

  it("не выходит за края списка и не сбрасывает позицию в скрытой вкладке", () => {
    const field = { top: 570, height: 140 };
    expect(inspectorScroll({ ...view, field, contentHeight: 900 })).toBe(400);
    expect(inspectorScroll({ ...view, field, viewport: { top: 0, height: 0 } })).toBeNull();
    expect(inspectorScroll({ ...view, field: { top: 0, height: 0 } })).toBeNull();
  });
});

function fixturePlan(): Plan {
  const fx = fixtures.pingViaRouter();
  if (!fx.ok) throw new Error(fx.error);
  return buildPlan(fx.value.simulation);
}

const plan = fixturePlan();
const name = (id: string) => plan.devices.find((d) => d.id === id)!.name;
/** Передача по маршруту и виду кадра. */
function txOf(from: string, to: string, kind: string, type?: number) {
  const tx = plan.txs.find((t) => name(t.from) === from && name(t.to) === to && t.summary.kind === kind
    && (type === undefined || (t.summary.kind === "icmp" && t.summary.type === type)));
  if (!tx) throw new Error(`нет передачи ${from} → ${to}`);
  return tx;
}
function rowsOf(txId: number): InspectorRow[] {
  const d = decodeFrame(plan.frames.get(txId)!);
  if (!d.ok) throw new Error(d.error);
  return inspectorRows(d.value);
}
const at = (rows: InspectorRow[], path: string) => rows.findIndex((r) => r.path === path && !r.embedded);

const echoIn = txOf("SW1", "R1", "icmp", 8);
const echoOut = txOf("R1", "PC2", "icmp", 8);
const rows = rowsOf(echoIn.txId);
const bytes = plan.frames.get(echoIn.txId)!;

/** Биты кадра start…start+len как число. */
function readBits(b: Uint8Array, start: number, len: number): number {
  let v = 0;
  for (let k = start; k < start + len; k++) v = v * 2 + ((b[k >> 3]! >> (7 - (k & 7))) & 1);
  return v;
}

describe("inspectorRows — дерево слоёв и полей", () => {
  it("слои по порядку, у каждого его поля; биты — от начала кадра", () => {
    expect(rows.filter((r) => r.kind === "layer").map((r) => r.protocol)).toEqual(["ethernet", "ipv4", "icmp", "data"]);
    expect(rows[0]).toMatchObject({ kind: "layer", startBit: 0, lengthBits: 14 * 8, depth: 0 });
    expect(rows[at(rows, "eth.dst")]).toMatchObject({ startBit: 0, lengthBits: 48, depth: 1 });
    expect(rows[at(rows, "ipv4.ttl")]).toMatchObject({ startBit: (14 + 8) * 8, lengthBits: 8, value: 64 });
    expect(rows[at(rows, "ipv4.flags")]!.depth).toBe(1);
    expect(rows[at(rows, "ipv4.flags.df")]!.depth).toBe(2);
  });

  it("подсветка точная: биты каждого поля каждого кадра фикстуры дают его значение", () => {
    let checked = 0;
    for (const [txId, frame] of plan.frames) {
      for (const r of rowsOf(txId)) {
        if (r.kind !== "field") continue;
        const range = byteRange(r)!;
        const slice = frame.subarray(range[0], range[1] + 1);
        if (typeof r.value === "number" && r.lengthBits <= 32) {
          expect(readBits(frame, r.startBit, r.lengthBits), `${txId} ${r.path}`).toBe(r.value);
        } else if (typeof r.value === "boolean") {
          expect(readBits(frame, r.startBit, r.lengthBits), `${txId} ${r.path}`).toBe(Number(r.value));
        } else if (/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(String(r.value))) {
          expect([...slice].map((x) => x.toString(16).padStart(2, "0")).join(":"), `${txId} ${r.path}`).toBe(r.value);
        } else if (/^\d+\.\d+\.\d+\.\d+$/.test(String(r.value))) {
          expect(slice.join("."), `${txId} ${r.path}`).toBe(r.value);
        } else continue;
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it("вложенность — только по пути с точкой: x.a.b внутри x.a, а x.ab — нет", () => {
    const field = (path: string) => ({ path, offsetBits: 0, lengthBits: 1, value: 0, display: "0", descKey: "" });
    const r = inspectorRows({ layers: [{ protocol: "data", offset: 0, length: 1, fields: [field("x.a"), field("x.ab"), field("x.a.b")] }] });
    expect(r.filter((x) => x.kind === "field").map((x) => [x.path, x.depth])).toEqual([["x.a", 1], ["x.ab", 1], ["x.a.b", 2]]);
  });

  it("у каждого поля, которое описывает ядро, есть название в словаре приложения", () => {
    const paths = Object.keys(NETSIM_I18N_RU).filter((k) => k.startsWith("field.")).map((k) => k.slice("field.".length));
    expect(paths.length).toBeGreaterThan(30);
    for (const p of paths) expect(hasText(`fieldName.${p}`), p).toBe(true);
    for (const r of rows) if (r.kind === "layer") expect(hasText(`layer.${r.protocol}`), r.protocol).toBe(true);
  });
});

describe("byteRange и fieldBits", () => {
  it("байты поля: целые и части байта; пустое — null", () => {
    expect(byteRange({ startBit: 176, lengthBits: 8 })).toEqual([22, 22]);
    expect(byteRange({ startBit: 0, lengthBits: 48 })).toEqual([0, 5]);
    expect(byteRange({ startBit: 113, lengthBits: 3 })).toEqual([14, 14]);
    expect(byteRange({ startBit: 166, lengthBits: 13 })).toEqual([20, 22]);
    expect(byteRange({ startBit: 8, lengthBits: 0 })).toBeNull();
  });

  it("биты TTL — весь байт; бит DF — один в своём байте", () => {
    const ttl = fieldBits(bytes, rows[at(rows, "ipv4.ttl")]!)!;
    expect(ttl.map((b) => b.map((c) => c.bit).join(""))).toEqual(["01000000"]);
    expect(ttl[0]!.every((c) => c.inField)).toBe(true);
    const df = fieldBits(bytes, rows[at(rows, "ipv4.flags.df")]!)!;
    expect(df).toHaveLength(1);
    expect(df[0]!.map((c) => c.inField)).toEqual([false, true, false, false, false, false, false, false]);
  });

  it("длиннее maxBytes, за пределами кадра или пустое — null", () => {
    expect(fieldBits(bytes, rows[at(rows, "eth.dst")]!)).toBeNull();
    expect(fieldBits(bytes, rows[at(rows, "eth.dst")]!, 6)).toHaveLength(6);
    expect(fieldBits(bytes, { startBit: bytes.length * 8, lengthBits: 8 })).toBeNull();
    expect(fieldBits(bytes, { startBit: 0, lengthBits: 0 })).toBeNull();
  });
});

describe("fieldAtByte — поле под байтом", () => {
  it("байт одного поля — оно; повторное нажатие оставляет его же", () => {
    const ttl = at(rows, "ipv4.ttl");
    expect(fieldAtByte(rows, 22, -1)).toBe(ttl);
    expect(fieldAtByte(rows, 22, ttl)).toBe(ttl);
  });

  it("общий байт — поля по кругу: версия → длина заголовка → версия", () => {
    const v = at(rows, "ipv4.version");
    const ihl = at(rows, "ipv4.ihl");
    expect(fieldAtByte(rows, 14, -1)).toBe(v);
    expect(fieldAtByte(rows, 14, v)).toBe(ihl);
    expect(fieldAtByte(rows, 14, ihl)).toBe(v);
    // Флаги и смещение: флаги, три бита флагов, смещение.
    const seq = [at(rows, "ipv4.flags")];
    for (let i = 0; i < 4; i++) seq.push(fieldAtByte(rows, 20, seq.at(-1)!));
    expect(seq.map((k) => rows[k]!.path)).toEqual(["ipv4.flags", "ipv4.flags.rb", "ipv4.flags.df", "ipv4.flags.mf", "ipv4.frag_offset"]);
  });

  it("байт вне кадра — -1; слой целиком не выбирается", () => {
    expect(fieldAtByte(rows, bytes.length + 5, -1)).toBe(-1);
    expect(rows[fieldAtByte(rows, 0, 0)]!.kind).toBe("field");
  });
});

describe("hexColumns и txAt", () => {
  it("16 байт в строке, если помещаются, иначе 8; на крошечном экране — сколько влезет", () => {
    expect(hexColumns(358, 20, 36)).toBe(16);
    expect(hexColumns(356, 20, 36)).toBe(16);
    expect(hexColumns(355, 20, 36)).toBe(8);
    expect(hexColumns(196, 20, 36)).toBe(8);
    expect(hexColumns(120, 20, 36)).toBe(4);
    expect(hexColumns(10, 20, 36)).toBe(1);
  });

  it("шаг назад до первой отправки скрывает кадр даже при одинаковом времени", () => {
    const first = plan.txs[0]!;
    expect(plan.events[first.outSeq - 1]!.ms).toBe(first.startMs);
    expect(txAt(plan.txs, first.outSeq)).toBe(0);
    expect(txAt(plan.txs, first.outSeq - 1)).toBe(-1);
    expect(txAt(plan.txs, -1)).toBe(-1);
    expect(txAt(plan.txs, plan.txs[3]!.outSeq - 1)).toBe(2);
    expect(txAt(plan.txs, plan.events.length - 1)).toBe(plan.txs.length - 1);
  });

  it("выбирает последний шаг отправки при одновременных кадрах в порядке txId", () => {
    const tx = plan.txs[0]!;
    const txs = [{ ...tx, txId: 1, outSeq: 4 }, { ...tx, txId: 2, outSeq: 3 }];
    expect(txAt(txs, 3)).toBe(1);
    expect(txAt(txs, 4)).toBe(0);
  });
});

describe("routerPair и разница «до и после маршрутизатора»", () => {
  it("эхо-запрос через R1: пара находится с любой стороны", () => {
    const pair = { before: echoIn.txId, after: echoOut.txId, device: echoIn.to };
    expect(routerPair(plan, echoIn.txId)).toEqual(pair);
    expect(routerPair(plan, echoOut.txId)).toEqual(pair);
    const replyIn = txOf("PC2", "R1", "icmp", 0);
    const replyOut = txOf("R1", "SW1", "icmp", 0);
    expect(routerPair(plan, replyOut.txId)).toEqual({ before: replyIn.txId, after: replyOut.txId, device: replyIn.to });
  });

  it("коммутатор TTL не меняет — не пара; ARP и неизвестная передача — нет пары", () => {
    expect(routerPair(plan, txOf("PC1", "SW1", "icmp", 8).txId)).toBeNull();
    expect(routerPair(plan, txOf("PC1", "SW1", "arp").txId)).toBeNull();
    expect(routerPair(plan, 9999)).toBeNull();
  });

  it("другие данные при том же TTL−1 — не тот же пакет; кадр пришёл на другое устройство — не пара", () => {
    const changed = new Uint8Array(plan.frames.get(echoOut.txId)!);
    changed[changed.length - 1] = changed.at(-1)! ^ 0xff;
    const frames = new Map(plan.frames).set(echoOut.txId, changed);
    expect(routerPair({ txs: plan.txs, frames }, echoIn.txId)).toBeNull();
    const txs = plan.txs.map((x) => (x.txId === echoIn.txId ? { ...x, to: "pc2" } : x));
    expect(routerPair({ txs, frames: plan.frames }, echoOut.txId)).toBeNull();
  });

  it("изменились ровно MAC-адреса, TTL и контрольная сумма IP — и именно эти байты", () => {
    const before = rowsOf(echoIn.txId);
    const after = rowsOf(echoOut.txId);
    const { changed, unchanged } = diffFields(before, after);
    expect(changed.map((c) => c.path)).toEqual(["eth.dst", "eth.src", "ipv4.ttl", "ipv4.checksum"]);
    expect(changed.find((c) => c.path === "ipv4.ttl")).toMatchObject({ before: "64", after: "63" });
    expect(unchanged).toBe(after.filter((r) => r.kind === "field").length - 4);
    const diff = diffBytes(plan.frames.get(echoIn.txId)!, plan.frames.get(echoOut.txId)!);
    const changedRows = after.filter((r) => changed.some((c) => c.path === r.path));
    for (const i of diff) expect(changedRows.some((r) => byteRange(r)![0] <= i && i <= byteRange(r)![1]), `байт ${i}`).toBe(true);
    for (const r of changedRows) expect([...diff].some((i) => byteRange(r)![0] <= i && i <= byteRange(r)![1]), r.path).toBe(true);
  });

  it("diffFields: поле, которого не было, — изменение с пустым «до»; diffBytes учитывает длину", () => {
    const extra: InspectorRow = { ...rows[at(rows, "ipv4.ttl")]!, path: "ipv4.options", display: "x" };
    expect(diffFields(rows, [extra]).changed).toEqual([{ protocol: "ipv4", path: "ipv4.options", before: "", after: "x" }]);
    expect([...diffBytes(new Uint8Array([1, 2]), new Uint8Array([1, 3, 4]))]).toEqual([1, 2]);
  });
});
