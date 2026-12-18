import { useCallback, useEffect, useMemo, useState } from "react";
import { NETSIM_I18N_RU } from "@cryven/netsim";
import { addressesFromScenario } from "./model/addresses";
import { loadScenario, SCENARIOS } from "./model/scenarios";
import { formatReason } from "./model/reason";
import { lastFrameSeq, transmissionsOf, type Transmission } from "./model/transmissions";
import { Controls } from "./components/Controls";
import { Topology } from "./components/Topology";
import { Ladder } from "./components/Ladder";
import { Inspector, type FieldRef } from "./components/Inspector";
import { Tables } from "./components/Tables";
import { EventLog } from "./components/EventLog";

const DIR_TEXT: Record<string, string> = { in: "принимает кадр", out: "отправляет кадр", drop: "отбрасывает кадр", internal: "решает" };

export function App() {
  const [scenarioId, setScenarioId] = useState(SCENARIOS[0]!.id);
  const loaded = useMemo(() => loadScenario(SCENARIOS.find((s) => s.id === scenarioId)!), [scenarioId]);
  const [cursor, setCursorRaw] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [pickedTx, setPickedTx] = useState<Transmission | undefined>();
  const [field, setField] = useState<FieldRef | undefined>();

  const data = loaded.ok ? loaded.value : undefined;
  const events = data?.simulation.events ?? [];
  const last = events.length - 1;

  const setCursor = useCallback(
    (seq: number) => {
      setCursorRaw(Math.max(-1, Math.min(last, seq)));
      setPickedTx(undefined);
    },
    [last],
  );

  // Воспроизведение: одно событие за 1 с / скорость.
  useEffect(() => {
    if (!playing) return;
    if (cursor >= last) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setCursorRaw((c) => Math.min(last, c + 1)), 1000 / speed);
    return () => clearTimeout(t);
  }, [playing, cursor, last, speed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === " ") { e.preventDefault(); setPlaying((p) => !p); }
      else if (e.key === "ArrowRight") { setPlaying(false); setCursor(cursor + 1); }
      else if (e.key === "ArrowLeft") { setPlaying(false); setCursor(cursor - 1); }
      else if (e.key === "Home") setCursor(-1);
      else if (e.key === "End") setCursor(last);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cursor, last, setCursor]);

  const transmissions = useMemo(() => transmissionsOf(events), [events]);
  const addresses = useMemo(
    () => (data ? addressesFromScenario(data.scenario, (d) => data.topology.devices.find((x) => x.id === d)?.ifaces[0]?.id) : {}),
    [data],
  );

  const chooseScenario = (id: string) => {
    setPlaying(false);
    setCursorRaw(-1);
    setPickedTx(undefined);
    setField(undefined);
    setScenarioId(id);
  };
  const picker = (
    <select className="scenario" value={scenarioId} onChange={(e) => chooseScenario(e.target.value)} aria-label="Сценарий">
      {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
    </select>
  );

  if (!data) return <div className="fatal">{picker} Не удалось построить сценарий: {!loaded.ok && loaded.error}</div>;

  const current = cursor >= 0 ? events[cursor] : undefined;
  const currentTx = current?.txId !== undefined ? transmissions.find((t) => t.txId === current.txId) : undefined;
  const state = data.simulation.stateAt(cursor);
  const deviceName = (id: string) => data.topology.devices.find((d) => d.id === id)?.name ?? id;

  const inspectSeq = pickedTx ? pickedTx.inSeq : lastFrameSeq(events, cursor);
  const inspectEvent = inspectSeq !== undefined ? events[inspectSeq] : undefined;
  const inspectTx = inspectEvent?.txId !== undefined ? transmissions.find((t) => t.txId === inspectEvent.txId) : undefined;

  return (
    <div className="app">
      <header>
        <h1>Cryven <span className="muted">· песочница ядра netsim</span></h1>
        {picker}
        <span className="muted sim-info">трасса: simulate() · событий {events.length}</span>
      </header>

      <Controls
        cursor={cursor} total={events.length} timeUs={current?.tUs} playing={playing} speed={speed}
        onCursor={(s) => { setPlaying(false); setCursor(s); }} onPlaying={setPlaying} onSpeed={setSpeed}
      />

      <div className="explain" aria-live="polite">
        {current ? (
          <>
            <span className={`dir dir-${current.kind === "action" ? "action" : current.dir}`}>
              {deviceName(current.device)}{current.iface ? ` · ${current.iface}` : ""} {current.kind === "action" ? "выполняет действие" : DIR_TEXT[current.dir]}
            </span>
            <span className="reason">{formatReason(current.reason, NETSIM_I18N_RU)}</span>
          </>
        ) : (
          <span className="reason">Нажмите ▶ или → , чтобы пройти сценарий по шагам. ← — шаг назад.</span>
        )}
      </div>

      <main>
        <section className="panel topo-panel">
          <h3>Схема сети</h3>
          <Topology topology={data.topology} addresses={addresses} current={current} tx={currentTx} speed={speed} />
          <div className="legend">
            <span><i style={{ background: "#d97706" }} /> ARP</span>
            <span><i style={{ background: "#2563eb" }} /> ICMP</span>
          </div>
        </section>
        <section className="panel ladder-panel">
          <h3>Диаграмма обмена <span className="muted">· нажмите на стрелку</span></h3>
          <Ladder
            topology={data.topology} transmissions={transmissions} cursor={cursor} selectedTx={inspectTx?.txId}
            onSelect={(t) => { setPlaying(false); setCursorRaw(t.inSeq); setPickedTx(t); setField(undefined); }}
          />
        </section>
        <section className="panel inspector-panel">
          <h3>Инспектор пакета</h3>
          <Inspector
            bytes={inspectEvent?.bytes}
            title={inspectEvent ? `Шаг ${inspectEvent.seq + 1}: ${inspectTx?.label ?? "кадр"}` : ""}
            selected={field}
            onSelect={setField}
          />
        </section>
        <section className="panel tables-panel">
          <h3>Таблицы устройств <span className="muted">· изменения на шаге подсвечены</span></h3>
          <Tables topology={data.topology} state={state} current={current} />
        </section>
        <section className="panel log-panel">
          <h3>Журнал событий</h3>
          <EventLog topology={data.topology} events={events} cursor={cursor} onCursor={(s) => { setPlaying(false); setCursor(s); }} />
        </section>
      </main>
    </div>
  );
}
