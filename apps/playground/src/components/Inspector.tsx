import { useMemo } from "react";
import { decodeFrame, NETSIM_I18N_RU, type FieldInfo, type Layer } from "@cryven/netsim";
import { LAYER_BG, LAYER_TITLE } from "../model/colors";

export interface FieldRef {
  layer: number;
  path: string;
}

interface Props {
  bytes: Uint8Array | undefined;
  title: string;
  selected: FieldRef | undefined;
  onSelect: (f: FieldRef | undefined) => void;
}

/** Байты, которые занимает поле: [first, last] включительно. */
function byteRange(l: Layer, f: FieldInfo): [number, number] {
  const start = l.offset * 8 + f.offsetBits;
  return [Math.floor(start / 8), Math.ceil((start + f.lengthBits) / 8) - 1];
}

export function Inspector({ bytes, title, selected, onSelect }: Props) {
  const decoded = useMemo(() => (bytes ? decodeFrame(bytes) : undefined), [bytes]);
  if (!bytes || !decoded) return <div className="inspector empty">Выберите кадр на лестнице или дойдите до шага с кадром.</div>;
  if (!decoded.ok) return <div className="inspector empty">Не удалось разобрать кадр: {decoded.error}</div>;
  const layers = decoded.value.layers;
  const sel = selected && layers[selected.layer]?.fields.find((f) => f.path === selected.path);
  const selLayer = selected && layers[selected.layer];
  const range = sel && selLayer ? byteRange(selLayer, sel) : undefined;

  const layerOfByte = (i: number) => layers.findIndex((l) => i >= l.offset && i < l.offset + l.length);

  /** Самое узкое поле, покрывающее байт. */
  function selectByte(i: number) {
    let best: FieldRef | undefined;
    let bestLen = Infinity;
    layers.forEach((l, li) => {
      for (const f of l.fields) {
        const [a, b] = byteRange(l, f);
        if (i >= a && i <= b && f.lengthBits < bestLen) {
          best = { layer: li, path: f.path };
          bestLen = f.lengthBits;
        }
      }
    });
    onSelect(best);
  }

  const rows: number[] = [];
  for (let i = 0; i < bytes.length; i += 16) rows.push(i);

  return (
    <div className="inspector">
      <div className="inspector-title">{title} · {bytes.length} байт</div>
      <div className="inspector-body">
        <div className="tree">
          {layers.map((l, li) => (
            <details key={li} open={l.protocol !== "data" && l.protocol !== "padding"} className="layer" style={{ borderLeftColor: LAYER_BG[l.protocol] }}>
              <summary style={{ background: LAYER_BG[l.protocol] }}>
                {l.embedded && <span className="badge">внутри ICMP</span>}
                <b>{LAYER_TITLE[l.protocol] ?? l.protocol}</b>
                <span className="muted"> · байты {l.offset}–{l.offset + l.length - 1}</span>
                {l.checksumOk === true && <span className="ok" title="Контрольная сумма верна"> ✓</span>}
                {l.checksumOk === false && <span className="bad" title="Контрольная сумма неверна"> ✗</span>}
              </summary>
              {l.error && <div className="layer-error">{l.error}</div>}
              <ul>
                {l.fields.map((f) => (
                  <li key={f.path}>
                    <button
                      className={selected?.layer === li && selected.path === f.path ? "field selected" : "field"}
                      onClick={() => onSelect({ layer: li, path: f.path })}
                    >
                      <span className="fpath">{f.path}</span>
                      <span className="fval">{f.display.length > 60 ? f.display.slice(0, 60) + "…" : f.display}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
        <div className="hex" role="grid" aria-label="Байты кадра">
          {rows.map((r) => (
            <div key={r} className="hex-row">
              <span className="hex-off">{r.toString(16).padStart(4, "0")}</span>
              {Array.from(bytes.subarray(r, r + 16)).map((b, k) => {
                const i = r + k;
                const li = layerOfByte(i);
                const hl = range && i >= range[0] && i <= range[1];
                return (
                  <span
                    key={i}
                    className={hl ? "hb hl" : "hb"}
                    style={{ background: hl ? undefined : LAYER_BG[layers[li]?.protocol ?? "data"] }}
                    onClick={() => selectByte(i)}
                  >
                    {b.toString(16).padStart(2, "0")}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {sel && range && (
        <div className="field-desc">
          <div>
            <b>{sel.path}</b> = {sel.display}
            <span className="muted"> · биты {sel.offsetBits}–{sel.offsetBits + sel.lengthBits - 1} заголовка {LAYER_TITLE[selLayer!.protocol]}, {range[0] === range[1] ? `байт кадра ${range[0]}` : `байты кадра ${range[0]}–${range[1]}`}</span>
          </div>
          <p>{NETSIM_I18N_RU[sel.descKey] ?? "Описания нет."}</p>
        </div>
      )}
    </div>
  );
}
