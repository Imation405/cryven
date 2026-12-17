import type { Topology } from "@cryven/netsim";
import { PROTOCOL_COLOR } from "../model/colors";
import type { Transmission } from "../model/transmissions";

interface Props {
  topology: Topology;
  transmissions: Transmission[];
  cursor: number;
  selectedTx: number | undefined;
  onSelect: (t: Transmission) => void;
}

const COL = 150;
const ROW = 34;
const HEAD = 40;

export function Ladder({ topology, transmissions, cursor, selectedTx, onSelect }: Props) {
  const devices = [...topology.devices].sort((a, b) => a.pos[0] - b.pos[0]);
  const col = new Map(devices.map((d, i) => [d.id, COL / 2 + i * COL]));
  const width = devices.length * COL;
  const height = HEAD + transmissions.length * ROW + 16;
  return (
    <div className="ladder-wrap">
      <svg className="ladder" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label="Диаграмма обмена">
        <defs>
          {Object.entries(PROTOCOL_COLOR).map(([p, c]) => (
            <marker key={p} id={`arrow-${p}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" fill={c} />
            </marker>
          ))}
        </defs>
        {devices.map((d) => (
          <g key={d.id}>
            <text x={col.get(d.id)} y={20} className="lane-name">{d.name}</text>
            <line x1={col.get(d.id)} y1={HEAD - 10} x2={col.get(d.id)} y2={height} className="lane" />
          </g>
        ))}
        {transmissions.map((t, i) => {
          const y = HEAD + i * ROW + ROW / 2;
          const x1 = col.get(t.from.device)!;
          const x2 = col.get(t.to.device)!;
          const state = cursor >= t.inSeq ? "past" : cursor >= t.outSeq ? "now" : "future";
          const color = PROTOCOL_COLOR[t.protocol];
          return (
            <g
              key={t.txId}
              className={`msg ${state}${selectedTx === t.txId ? " selected" : ""}`}
              onClick={() => onSelect(t)}
              role="button"
              tabIndex={0}
              aria-label={`${t.label}: ${t.from.device} → ${t.to.device}`}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelect(t)}
            >
              <rect x={0} y={y - ROW / 2} width={width} height={ROW} className="msg-hit" />
              <line
                x1={x1} y1={y + 6} x2={x2 + (x2 > x1 ? -4 : 4)} y2={y + 6} stroke={color} strokeWidth={2}
                strokeDasharray={t.dropped ? "5 4" : undefined} markerEnd={t.dropped ? undefined : `url(#arrow-${t.protocol})`}
              />
              {t.dropped && <path d={`M${x2 - 5} ${y + 1}l10 10m0 -10l-10 10`} className="msg-drop" />}
              <text x={(x1 + x2) / 2} y={y} className="msg-label">{t.dropped ? `✕ ${t.label}` : t.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
