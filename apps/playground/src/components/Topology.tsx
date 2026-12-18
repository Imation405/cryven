import { useEffect, useRef, type ReactNode } from "react";
import type { Topology as Topo, TraceEvent } from "@cryven/netsim";
import type { IfaceAddresses } from "../model/addresses";
import { PROTOCOL_COLOR } from "../model/colors";
import type { Transmission } from "../model/transmissions";

interface Props {
  topology: Topo;
  addresses: IfaceAddresses;
  current: TraceEvent | undefined;
  tx: Transmission | undefined; // передача, к которой относится текущее событие
  speed: number;
}

type Pt = [number, number];
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * Пакет летит по линку. animateMotion, вставленный после загрузки страницы, по умолчанию
 * отсчитывает время от начала документа и сразу оказывается в конце, поэтому
 * begin="indefinite" и явный beginElement() при появлении.
 */
function MovingPacket({ from, to, color, seconds }: { from: Pt; to: Pt; color: string; seconds: number }) {
  const anim = useRef<SVGAnimateMotionElement>(null);
  useEffect(() => {
    anim.current?.beginElement();
  }, []);
  return (
    <circle r={9} fill={color} className="packet" cx={0} cy={0} transform={`translate(${from[0]},${from[1]})`}>
      <animateMotion ref={anim} begin="indefinite" dur={`${seconds}s`} fill="freeze" path={`M0,0 L${to[0] - from[0]},${to[1] - from[1]}`} />
    </circle>
  );
}

function DeviceIcon({ type }: { type: string }) {
  switch (type) {
    case "router":
      return (
        <g>
          <circle r={24} className="dev-body" />
          <path d="M-12 0h24M0 -12v24M-12 0l5 -4M-12 0l5 4M12 0l-5 -4M12 0l-5 4M0 -12l-4 5M0 -12l4 5M0 12l-4 -5M0 12l4 -5" className="dev-glyph" />
        </g>
      );
    case "switch_l2":
    case "switch_l3":
      return (
        <g>
          <rect x={-30} y={-16} width={60} height={32} rx={5} className="dev-body" />
          <path d="M-18 -5h30l-5 -4M18 5h-30l5 4" className="dev-glyph" />
        </g>
      );
    default:
      return (
        <g>
          <rect x={-22} y={-18} width={44} height={30} rx={3} className="dev-body" />
          <rect x={-16} y={-13} width={32} height={20} rx={1} className="dev-screen" />
          <path d="M-10 17h20M0 12v5" className="dev-glyph" />
        </g>
      );
  }
}

export function Topology({ topology, addresses, current, tx, speed }: Props) {
  const pos = new Map(topology.devices.map((d) => [d.id, d.pos as Pt]));
  const xs = topology.devices.map((d) => d.pos[0]);
  const ys = topology.devices.map((d) => d.pos[1]);
  const pad = 90;
  const box = [Math.min(...xs) - pad, Math.min(...ys) - pad - 20, Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...ys) - Math.min(...ys) + pad * 2 + 40];

  let packet: ReactNode = null;
  if (current?.kind === "frame" && tx) {
    const a = pos.get(tx.from.device)!;
    const b = pos.get(tx.to.device)!;
    const color = PROTOCOL_COLOR[tx.protocol];
    if (current.dir === "in" || current.dir === "drop") {
      packet = (
        <MovingPacket key={`pk-${current.seq}`} from={lerp(a, b, 0.15)} to={lerp(a, b, 0.85)} color={color} seconds={0.65 / speed} />
      );
    } else if (current.dir === "out") {
      const p = lerp(a, b, 0.15);
      packet = <circle key={`pk-${current.seq}`} r={9} cx={p[0]} cy={p[1]} fill={color} className="packet pulse" />;
    }
  }
  const dropAt = current?.dir === "drop" ? pos.get(current.device) : undefined;

  return (
    <svg className="topology" viewBox={box.join(" ")} role="img" aria-label="Схема сети">
      {topology.links.map((l, i) => {
        const a = pos.get(l.a[0])!;
        const b = pos.get(l.b[0])!;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        // Подписи у каждого конца: сторона A — над линией, B — под ней, текст тянется к середине линка.
        const la = lerp(a, b, 34 / len);
        const lb = lerp(a, b, 1 - 34 / len);
        const addrA = addresses[l.a[0]]?.[l.a[1]];
        const addrB = addresses[l.b[0]]?.[l.b[1]];
        const active = tx && ((tx.from.device === l.a[0] && tx.to.device === l.b[0]) || (tx.from.device === l.b[0] && tx.to.device === l.a[0]));
        const leftToRight = b[0] >= a[0];
        return (
          <g key={i}>
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className={active ? "link active" : "link"} />
            <g textAnchor={leftToRight ? "start" : "end"}>
              <text x={la[0]} y={la[1] - 22} className="iface">{l.a[1]}</text>
              {addrA && <text x={la[0]} y={la[1] - 8} className="addr">{addrA}</text>}
            </g>
            <g textAnchor={leftToRight ? "end" : "start"}>
              <text x={lb[0]} y={lb[1] + 18} className="iface">{l.b[1]}</text>
              {addrB && <text x={lb[0]} y={lb[1] + 32} className="addr">{addrB}</text>}
            </g>
          </g>
        );
      })}
      {topology.devices.map((d) => (
        <g key={d.id} transform={`translate(${d.pos[0]},${d.pos[1]})`} className={current?.device === d.id ? "device current" : "device"}>
          {current?.device === d.id && <circle r={38} className="halo" />}
          <DeviceIcon type={d.type} />
          <text y={48} className="dev-name">{d.name}</text>
        </g>
      ))}
      {packet}
      {dropAt && (
        <g transform={`translate(${dropAt[0] + 26},${dropAt[1] - 26})`} className="drop">
          <path d="M-9 -9L9 9M9 -9L-9 9" />
        </g>
      )}
    </svg>
  );
}
