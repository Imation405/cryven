import { useEffect, useRef } from "react";
import { NETSIM_I18N_RU, type Topology, type TraceEvent } from "@cryven/netsim";
import { formatReason } from "../model/reason";

const DIR: Record<string, string> = { in: "← принят", out: "→ отправлен", drop: "✕ отброшен", internal: "• решение" };

interface Props {
  topology: Topology;
  events: readonly TraceEvent[];
  cursor: number;
  onCursor: (seq: number) => void;
}

export function EventLog({ topology, events, cursor, onCursor }: Props) {
  const ref = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    // Без return: в новых Chromium scrollIntoView возвращает Promise, React принял бы его за cleanup.
    ref.current?.scrollIntoView({ block: "nearest" });
  }, [cursor]);
  const name = (id: string) => topology.devices.find((d) => d.id === id)?.name ?? id;
  return (
    <div className="log">
      <table>
        <thead><tr><th>#</th><th>t, мкс</th><th>Устройство</th><th>Что</th><th>Причина</th></tr></thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.seq} ref={e.seq === cursor ? ref : undefined} className={e.seq === cursor ? "current" : e.seq > cursor ? "future" : ""} onClick={() => onCursor(e.seq)}>
              <td>{e.seq + 1}</td>
              <td>{e.tUs}</td>
              <td>{name(e.device)}{e.iface ? ` ${e.iface}` : ""}</td>
              <td>{e.kind === "action" ? "▶ действие" : DIR[e.dir]}</td>
              <td>{formatReason(e.reason, NETSIM_I18N_RU)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
