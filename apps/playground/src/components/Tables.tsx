import type { DeviceState, NetworkState, TableChange, Topology, TraceEvent } from "@cryven/netsim";

interface Props {
  topology: Topology;
  state: NetworkState;
  current: TraceEvent | undefined;
}

function changed(current: TraceEvent | undefined, device: string, table: TableChange["table"], match: (row: TableChange["row"]) => boolean) {
  return current?.device === device && (current.tableChanges ?? []).some((c) => c.table === table && match(c.row));
}

export function Tables({ topology, state, current }: Props) {
  return (
    <div className="tables">
      {topology.devices.map((d) => {
        const st: DeviceState = state.devices[d.id] ?? {};
        return (
          <section key={d.id} className={current?.device === d.id ? "dev-tables current" : "dev-tables"}>
            <h4>{d.name}</h4>
            {st.mac && (
              <table>
                <caption>MAC-таблица</caption>
                <thead><tr><th>VLAN</th><th>MAC</th><th>Порт</th></tr></thead>
                <tbody>
                  {st.mac.length === 0 && <tr><td colSpan={3} className="muted">пусто</td></tr>}
                  {st.mac.map((r) => (
                    <tr key={`${r.vlan}-${r.mac}`} className={changed(current, d.id, "mac", (x) => "vlan" in x && x.mac === r.mac && x.vlan === r.vlan) ? "flash" : ""}>
                      <td>{r.vlan}</td><td>{r.mac}</td><td>{r.port}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {st.arp && (
              <table>
                <caption>ARP-кеш</caption>
                <thead><tr><th>IP</th><th>MAC</th><th>Интерфейс</th></tr></thead>
                <tbody>
                  {st.arp.length === 0 && <tr><td colSpan={3} className="muted">пусто</td></tr>}
                  {st.arp.map((r) => (
                    <tr key={r.ip} className={changed(current, d.id, "arp", (x) => "ip" in x && x.ip === r.ip) ? "flash" : ""}>
                      <td>{r.ip}</td><td>{r.mac}</td><td>{r.iface}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {st.routes && st.routes.length > 0 && (
              <table>
                <caption>Маршруты</caption>
                <thead><tr><th>Тип</th><th>Сеть</th><th>Через</th><th>Интерфейс</th><th title="Административное расстояние / метрика">AD/м</th></tr></thead>
                <tbody>
                  {st.routes.map((r) => (
                    <tr key={`${r.source}-${r.prefix}`} className={changed(current, d.id, "route", (x) => "prefix" in x && x.prefix === r.prefix) ? "flash" : ""}>
                      <td>{r.source}</td><td>{r.prefix}</td><td>{r.nextHop ?? "—"}</td><td>{r.iface}</td><td>{r.ad}/{r.metric}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        );
      })}
    </div>
  );
}
