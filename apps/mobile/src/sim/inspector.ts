// B0.5: инспектор пакета — чистые функции поверх разбора ядра (decodeFrame): строки дерева,
// какие байты и биты занимает поле, какое поле под байтом, пара кадров «до и после маршрутизатора».
import { decodeFrame, type DecodedFrame, type LayerProtocol } from "@cryven/netsim";
import type { Plan, PlanTx } from "./plan";

type VerticalBox = { top: number; height: number };

/** После раскрытия смещаем список ровно настолько, чтобы поле поместилось под закреплённым HEX.
 * Если из-за крупного шрифта вся строка не помещается, приоритет у начала расшифровки. */
export function inspectorScroll({ viewport, field, description, stickyHeight, offset, contentHeight }: {
  viewport: VerticalBox;
  field: VerticalBox;
  description?: VerticalBox;
  stickyHeight: number;
  offset: number;
  contentHeight: number;
}): number | null {
  const space = viewport.height - stickyHeight;
  if (space <= 0 || field.height <= 0) return null;
  const target = field.height > space && description ? description : field;
  const top = target.top - viewport.top - stickyHeight;
  const overflow = top + Math.min(target.height, space) - space;
  const delta = top < 0 ? top : Math.max(0, overflow);
  const y = Math.max(0, Math.min(offset + delta, contentHeight - viewport.height));
  return Math.abs(y - offset) < 1 ? null : y;
}

/** Строка дерева: слой или поле. Биты — от начала кадра. */
export interface InspectorRow {
  kind: "layer" | "field";
  /** Номер слоя в разборе. */
  layer: number;
  protocol: LayerProtocol;
  /** Путь поля ("ipv4.ttl"); у слоя — протокол. */
  path: string;
  display: string;
  value: string | number | boolean;
  descKey: string;
  startBit: number;
  lengthBits: number;
  /** 0 — слой, 1 — поле, 2 — часть поля (флаг внутри «Флагов»). */
  depth: number;
  /** Слой — копия исходного пакета внутри ICMP-ошибки. */
  embedded: boolean;
}

/** Строки дерева по разбору: слой, затем его поля по порядку. */
export function inspectorRows(decoded: DecodedFrame): InspectorRow[] {
  const rows: InspectorRow[] = [];
  decoded.layers.forEach((l, i) => {
    const embedded = l.embedded === true;
    rows.push({
      kind: "layer", layer: i, protocol: l.protocol, path: l.protocol, display: "", value: "", descKey: "",
      startBit: l.offset * 8, lengthBits: l.length * 8, depth: 0, embedded,
    });
    const paths = l.fields.map((f) => f.path);
    for (const f of l.fields) {
      const nested = paths.some((p) => p !== f.path && f.path.startsWith(`${p}.`));
      rows.push({
        kind: "field", layer: i, protocol: l.protocol, path: f.path, display: f.display, value: f.value, descKey: f.descKey,
        startBit: l.offset * 8 + f.offsetBits, lengthBits: f.lengthBits, depth: nested ? 2 : 1, embedded,
      });
    }
  });
  return rows;
}

/** Первый и последний байт, которые задевает строка (включительно); пустая — null. */
export function byteRange(row: Pick<InspectorRow, "startBit" | "lengthBits">): [number, number] | null {
  if (row.lengthBits <= 0) return null;
  return [Math.floor(row.startBit / 8), Math.floor((row.startBit + row.lengthBits - 1) / 8)];
}

/** Строка задевает байт i. */
export function coversByte(row: Pick<InspectorRow, "startBit" | "lengthBits">, i: number): boolean {
  const r = byteRange(row);
  return r !== null && i >= r[0] && i <= r[1];
}

/**
 * Поле под байтом i. Если байт делят несколько полей (версия и длина заголовка, флаги и смещение),
 * повторное нажатие переходит к следующему из них по кругу. -1 — байт ничей.
 */
export function fieldAtByte(rows: readonly InspectorRow[], i: number, current: number): number {
  const candidates: number[] = [];
  rows.forEach((r, k) => {
    if (r.kind === "field" && coversByte(r, i)) candidates.push(k);
  });
  if (candidates.length === 0) return -1;
  const at = candidates.indexOf(current);
  return at < 0 ? candidates[0]! : candidates[(at + 1) % candidates.length]!;
}

export interface BitCell {
  bit: 0 | 1;
  /** Бит принадлежит выбранному полю. */
  inField: boolean;
}

/** Биты байтов, которые задевает поле, с отметкой битов самого поля; не больше maxBytes байт. */
export function fieldBits(bytes: Uint8Array, row: Pick<InspectorRow, "startBit" | "lengthBits">, maxBytes = 4): BitCell[][] | null {
  const r = byteRange(row);
  if (!r || r[1] - r[0] + 1 > maxBytes || r[1] >= bytes.length) return null;
  const out: BitCell[][] = [];
  for (let b = r[0]; b <= r[1]; b++) {
    const cells: BitCell[] = [];
    for (let k = 0; k < 8; k++) {
      const abs = b * 8 + k;
      cells.push({ bit: ((bytes[b]! >> (7 - k)) & 1) as 0 | 1, inField: abs >= row.startBit && abs < row.startBit + row.lengthBits });
    }
    out.push(cells);
  }
  return out;
}

/** Сколько байт в строке hex-панели: 16, если помещаются, иначе 8 (или меньше на очень узком экране). */
export function hexColumns(width: number, cellW: number, offsetW: number): number {
  const fit = Math.floor((width - offsetW) / cellW);
  if (fit >= 16) return 16;
  if (fit >= 8) return 8;
  return Math.max(1, fit);
}

/** В один момент бывает несколько событий. Не показываем отправку до её шага. */
export function txAt(txs: readonly PlanTx[], cursor: number): number {
  let found = -1;
  for (const [i, tx] of txs.entries()) {
    if (tx.outSeq <= cursor && (found < 0 || tx.outSeq > txs[found]!.outSeq)) found = i;
  }
  return found;
}

interface Ipv4Key {
  src: string;
  dst: string;
  id: number;
  proto: number;
  ttl: number;
  /** Всё после заголовка IPv4. */
  payload: Uint8Array;
}

function ipv4Key(bytes: Uint8Array | undefined): Ipv4Key | null {
  if (!bytes) return null;
  const decoded = decodeFrame(bytes);
  if (!decoded.ok) return null;
  const layer = decoded.value.layers.find((l) => l.protocol === "ipv4" && !l.embedded);
  if (!layer) return null;
  const v = (path: string) => layer.fields.find((f) => f.path === path)?.value;
  return {
    src: String(v("ipv4.src")), dst: String(v("ipv4.dst")), id: Number(v("ipv4.id")), proto: Number(v("ipv4.proto")),
    ttl: Number(v("ipv4.ttl")), payload: bytes.subarray(layer.offset + layer.length),
  };
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Тот же IPv4-пакет после одной пересылки: адреса, id, протокол и данные те же, TTL на 1 меньше. */
function forwarded(before: Ipv4Key, after: Ipv4Key): boolean {
  return before.src === after.src && before.dst === after.dst && before.id === after.id && before.proto === after.proto
    && after.ttl === before.ttl - 1 && sameBytes(before.payload, after.payload);
}

export interface RouterPair {
  before: number;
  after: number;
  /** Кто переслал (id устройства). */
  device: string;
}

/**
 * Пара «до и после маршрутизатора» для передачи txId: кадр, пришедший на устройство, и кадр, которым
 * оно переслало тот же пакет дальше. Выбранный кадр может быть любым из двух; нет пары — null.
 */
export function routerPair(plan: Pick<Plan, "txs" | "frames">, txId: number): RouterPair | null {
  const tx = plan.txs.find((x) => x.txId === txId);
  const key = ipv4Key(plan.frames.get(txId));
  if (!tx || !key) return null;
  // Выбранный — «после»: ищем ближайший по времени кадр, пришедший на отправителя.
  const before = plan.txs
    .filter((p) => p.to === tx.from && p.endMs <= tx.startMs && p.txId !== txId)
    .reverse()
    .find((p) => {
      const k = ipv4Key(plan.frames.get(p.txId));
      return k !== null && forwarded(k, key);
    });
  if (before) return { before: before.txId, after: txId, device: tx.from };
  // Выбранный — «до»: ближайший кадр, которым получатель переслал пакет дальше.
  const after = plan.txs.find((n) => {
    if (n.from !== tx.to || n.startMs < tx.endMs || n.txId === txId) return false;
    const k = ipv4Key(plan.frames.get(n.txId));
    return k !== null && forwarded(key, k);
  });
  return after ? { before: txId, after: after.txId, device: tx.to } : null;
}

export interface FieldDiff {
  protocol: LayerProtocol;
  path: string;
  before: string;
  after: string;
}

/** Поля, у которых изменилось значение (по пути, в слоях верхнего уровня), и сколько осталось прежними. */
export function diffFields(before: readonly InspectorRow[], after: readonly InspectorRow[]): { changed: FieldDiff[]; unchanged: number } {
  const old = new Map<string, InspectorRow>();
  for (const r of before) if (r.kind === "field" && !r.embedded && !old.has(r.path)) old.set(r.path, r);
  const changed: FieldDiff[] = [];
  let unchanged = 0;
  for (const r of after) {
    if (r.kind !== "field" || r.embedded) continue;
    const was = old.get(r.path);
    if (was && was.display === r.display) unchanged++;
    else changed.push({ protocol: r.protocol, path: r.path, before: was?.display ?? "", after: r.display });
  }
  return { changed, unchanged };
}

/** Номера байтов, которые отличаются (в том числе лишние байты более длинного кадра). */
export function diffBytes(a: Uint8Array, b: Uint8Array): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) out.add(i);
  return out;
}
