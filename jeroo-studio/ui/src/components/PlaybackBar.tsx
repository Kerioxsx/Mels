import { ChevronFirst, ChevronLast, Pause, Play, Repeat, SkipBack, SkipForward, TriangleAlert } from "lucide-react";
import { SPEEDS, useStore } from "../state/store";

const MARK_CLASS = { crash: "tick-crash", warn: "tick-warn", flower: "tick-flower", net: "tick-net" } as const;

export default function PlaybackBar() {
  const s = useStore();
  const t = s.timeline;
  const len = t?.length ?? 0;
  const disabled = !t || !len;
  const crash = t?.crashIndex() ?? null;
  // Show at most ~400 ticks so long runs stay readable and fast.
  const marks = t ? thin(t.marks, 400) : [];

  return (
    <div className="glass playback" role="group" aria-label="Playback">
      <div className="flex items-center gap-1">
        <IconBtn label="Back to start (Home)" onClick={() => s.seek(0)} disabled={disabled}>
          <ChevronFirst size={18} />
        </IconBtn>
        <IconBtn label="Step back (Left arrow)" onClick={() => s.stepBy(-1)} disabled={disabled}>
          <SkipBack size={18} />
        </IconBtn>
        <button
          type="button"
          className="play-btn"
          aria-label={s.playing ? "Pause (Space)" : "Play (Space)"}
          title={s.playing ? "Pause (Space)" : "Play (Space)"}
          onClick={s.toggle}
          disabled={disabled}
        >
          {s.playing ? <Pause size={20} /> : <Play size={20} />}
        </button>
        <IconBtn label="Step forward (Right arrow)" onClick={() => s.stepBy(1)} disabled={disabled}>
          <SkipForward size={18} />
        </IconBtn>
        <IconBtn label="Jump to end (End)" onClick={() => s.seek(len)} disabled={disabled}>
          <ChevronLast size={18} />
        </IconBtn>
      </div>

      <div className="timeline">
        <div className="ticks" aria-hidden>
          {marks.map((m) => (
            <span key={m.index} className={`tick ${MARK_CLASS[m.kind]}`} style={{ left: `${((m.index + 0.5) / Math.max(1, len)) * 100}%` }} />
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={len}
          value={s.pos}
          disabled={disabled}
          aria-label="Timeline"
          aria-valuetext={`step ${s.pos} of ${len}`}
          onChange={(e) => {
            s.pause();
            s.seek(Number(e.target.value));
          }}
        />
      </div>
      <span className="counter" aria-hidden>
        {s.pos}/{len}
      </span>

      <div className="flex items-center gap-1">
        {crash != null && (
          <IconBtn label="Jump to crash" onClick={s.jumpToCrash} tone="bad">
            <TriangleAlert size={18} />
          </IconBtn>
        )}
        <IconBtn label={s.loop ? "Loop is on" : "Loop is off"} onClick={() => s.setLoop(!s.loop)} pressed={s.loop}>
          <Repeat size={18} />
        </IconBtn>
        <label className="speed">
          <span className="sr-only">Speed</span>
          <select value={s.speedIdx} onChange={(e) => s.setSpeed(Number(e.target.value))} aria-label="Speed ([ and ] change it)">
            {SPEEDS.map((v, i) => (
              <option key={v} value={i}>
                {v}×
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

function thin<T extends { index: number; kind: string }>(marks: T[], max: number): T[] {
  if (marks.length <= max) return marks;
  const keep = marks.filter((m) => m.kind === "crash");
  const stride = marks.length / max;
  for (let i = 0; i < marks.length; i += stride) keep.push(marks[Math.floor(i)]);
  return keep;
}

export function IconBtn(props: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  tone?: "bad";
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`icon-btn ${props.tone === "bad" ? "icon-bad" : ""}`}
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.pressed}
      onClick={props.onClick}
      disabled={props.disabled}
    >
      {props.children}
    </button>
  );
}
