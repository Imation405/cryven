const SPEEDS = [0.25, 0.5, 1, 2, 4];

// Иконки SVG, а не символы Юникода: ⏮ ⏭ ⏸ есть не во всех шрифтах.
const ICONS = {
  start: "M5 4h2v16H5zM20 4v16L9 12z",
  back: "M18 4v16L6 12z",
  play: "M7 4v16l13-8z",
  pause: "M6 4h4v16H6zM14 4h4v16h-4z",
  forward: "M6 4v16l12-8z",
  end: "M4 4v16l11-8zM17 4h2v16h-2z",
} as const;

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d={ICONS[name]} fill="currentColor" />
    </svg>
  );
}

interface Props {
  cursor: number;
  total: number;
  timeUs: number | undefined;
  playing: boolean;
  speed: number;
  onCursor: (seq: number) => void;
  onPlaying: (p: boolean) => void;
  onSpeed: (s: number) => void;
}

export function Controls({ cursor, total, timeUs, playing, speed, onCursor, onPlaying, onSpeed }: Props) {
  const last = total - 1;
  return (
    <div className="controls" role="toolbar" aria-label="Управление временем">
      <button onClick={() => onCursor(-1)} disabled={cursor < 0} aria-label="В начало" title="В начало (Home)">
        <Icon name="start" />
      </button>
      <button onClick={() => onCursor(cursor - 1)} disabled={cursor < 0} aria-label="Шаг назад" title="Шаг назад (←)">
        <Icon name="back" />
      </button>
      <button className="play" onClick={() => onPlaying(!playing)} aria-label={playing ? "Пауза" : "Пуск"} title="Пуск / пауза (пробел)">
        <Icon name={playing ? "pause" : "play"} />
      </button>
      <button onClick={() => onCursor(cursor + 1)} disabled={cursor >= last} aria-label="Шаг вперёд" title="Шаг вперёд (→)">
        <Icon name="forward" />
      </button>
      <button onClick={() => onCursor(last)} disabled={cursor >= last} aria-label="В конец" title="В конец (End)">
        <Icon name="end" />
      </button>
      <input
        type="range" min={-1} max={last} value={cursor} aria-label="Перемотка"
        onChange={(e) => onCursor(Number(e.target.value))}
      />
      <span className="step">
        шаг {cursor + 1} из {total}
        {timeUs !== undefined && <> · t = {timeUs} мкс</>}
      </span>
      <label className="speed">
        скорость
        <select value={speed} onChange={(e) => onSpeed(Number(e.target.value))}>
          {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
      </label>
    </div>
  );
}
