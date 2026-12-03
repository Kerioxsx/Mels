import { useCallback, useEffect, useState } from "react";
import { coreInfo, enginePing, type CoreInfo, type PingResult } from "../lib/tauri";

type EngineState =
  | { kind: "checking" }
  | { kind: "ok"; ping: PingResult; ms: number }
  | { kind: "error"; message: string };

function StatusDot({ tone }: { tone: "ok" | "warn" | "bad" }) {
  const color = { ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)" }[tone];
  return <span aria-hidden className="inline-block size-2.5 rounded-full" style={{ background: color }} />;
}

export default function App() {
  const [engine, setEngine] = useState<EngineState>({ kind: "checking" });
  const [core, setCore] = useState<CoreInfo | null>(null);

  const ping = useCallback(async () => {
    setEngine({ kind: "checking" });
    const t0 = performance.now();
    try {
      const p = await enginePing();
      setEngine({ kind: "ok", ping: p, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      setEngine({ kind: "error", message: String(e instanceof Error ? e.message : e) });
    }
  }, []);

  useEffect(() => {
    void ping();
    coreInfo().then(setCore).catch(() => setCore(null));
  }, [ping]);

  const tone = engine.kind === "ok" ? "ok" : engine.kind === "checking" ? "warn" : "bad";

  return (
    <main className="mx-auto flex h-full max-w-3xl flex-col justify-center gap-6 px-6">
      <header className="fade-in">
        <h1
          className="bg-clip-text text-4xl font-semibold tracking-tight text-transparent"
          style={{ backgroundImage: "linear-gradient(90deg, var(--accent-a), var(--accent-b))" }}
        >
          Jeroo Studio
        </h1>
        <p className="mt-1" style={{ color: "var(--text-dim)" }}>
          Milestone 0: desktop shell, Rust core and Python engine talking to each other.
        </p>
      </header>

      <section className="glass fade-in p-6" aria-labelledby="engine-h">
        <div className="flex items-center justify-between gap-4">
          <h2 id="engine-h" className="flex items-center gap-2 text-lg font-medium">
            <StatusDot tone={tone} /> Analysis engine
          </h2>
          <button
            type="button"
            onClick={() => void ping()}
            className="rounded-xl px-4 py-2 text-sm font-medium text-white transition-transform active:scale-95"
            style={{ background: "linear-gradient(90deg, var(--accent-a), var(--accent-b))", transitionDuration: "var(--dur-fast)" }}
          >
            Ping again
          </button>
        </div>
        <div role="status" aria-live="polite" className="mt-4 text-sm" style={{ color: "var(--text-dim)" }}>
          {engine.kind === "checking" && <p>Contacting engine…</p>}
          {engine.kind === "ok" && (
            <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1">
              <dt>Status</dt>
              <dd style={{ color: "var(--ok)" }}>engine.ping answered in {engine.ms} ms</dd>
              <dt>Version</dt>
              <dd>{engine.ping.version}</dd>
              {engine.ping.python && (
                <>
                  <dt>Python</dt>
                  <dd>{engine.ping.python}</dd>
                </>
              )}
              <dt>Capabilities</dt>
              <dd>{engine.ping.capabilities.join(", ")}</dd>
            </dl>
          )}
          {engine.kind === "error" && <p style={{ color: "var(--bad)" }}>{engine.message}</p>}
        </div>
      </section>

      <section className="glass fade-in p-6 text-sm" aria-label="Simulator core">
        <h2 className="mb-2 text-lg font-medium">Simulator core</h2>
        <p style={{ color: "var(--text-dim)" }}>
          {core ? `jeroo-core ${core.version} loaded.` : "jeroo-core is available inside the desktop app."}
        </p>
      </section>
    </main>
  );
}
