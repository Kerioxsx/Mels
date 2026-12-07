// Drag-and-drop blocks for the program. Blocks write the code (native .jsc
// layout); code written elsewhere (typed, planned, fixed) is shown as blocks.
import { useEffect, useRef, useState } from "react";
import * as Blockly from "blockly/core";
import * as En from "blockly/msg/en";
import { fixWho, fromAst, generate, setup, TOOLBOX, type Program } from "./jerooBlocks";
import { parseJsc } from "../lib/api";
import { useStore } from "../state/store";


function theme(dark: boolean) {
  return Blockly.Theme.defineTheme(dark ? "jeroo-dark" : "jeroo-light", {
    name: dark ? "jeroo-dark" : "jeroo-light",
    base: Blockly.Themes.Classic,
    fontStyle: { family: "Inter Variable, Inter, system-ui, sans-serif", size: 12, weight: "500" },
    componentStyles: dark
      ? {
          workspaceBackgroundColour: "#141a2e",
          toolboxBackgroundColour: "#1b2238",
          toolboxForegroundColour: "#e8eaf6",
          flyoutBackgroundColour: "#222a44",
          flyoutForegroundColour: "#e8eaf6",
          flyoutOpacity: 1,
          scrollbarColour: "#4b5375",
          insertionMarkerColour: "#ffffff",
          insertionMarkerOpacity: 0.3,
          cursorColour: "#d0d0d0",
        }
      : { workspaceBackgroundColour: "#f7f8fc", toolboxBackgroundColour: "#eef0f8", flyoutBackgroundColour: "#e4e7f3", flyoutOpacity: 1 },
  });
}

const prefersDark = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;

export default function BlockEditor({ playLine }: { playLine: number | null }) {
  const host = useRef<HTMLDivElement>(null);
  const ws = useRef<Blockly.WorkspaceSvg | null>(null);
  const lastCode = useRef<string | null>(null); // code the blocks last wrote
  const blockAt = useRef<(string | null)[]>([]);
  const loading = useRef(false);
  const source = useStore((s) => s.source);
  const setSource = useStore((s) => s.setSource);
  const motion = useStore((s) => s.motion);
  const [problem, setProblem] = useState<string | null>(null);
  const [comments, setComments] = useState(false);

  // Create the workspace once.
  useEffect(() => {
    setup();
    Blockly.setLocale(En as unknown as Record<string, string>);
    const w = Blockly.inject(host.current!, {
      toolbox: TOOLBOX,
      theme: theme(prefersDark()),
      trashcan: true,
      sounds: false,
      renderer: "zelos",
      zoom: { controls: true, wheel: true, startScale: 0.75, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
      move: { scrollbars: true, drag: true, wheel: false },
      grid: { spacing: 24, length: 2, colour: "rgba(127,127,127,0.25)", snap: true },
    });
    ws.current = w;
    // For the UI tests: read the workspace (block count, generated code).
    (window as unknown as { __blocks?: unknown }).__blocks = { ws: w, Blockly };
    // Blocks not under "Main method" or a Jeroo method do nothing: grey them.
    w.addChangeListener(Blockly.Events.disableOrphans);
    let timer = 0;
    w.addChangeListener((e) => {
      if (loading.current || e.isUiEvent) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (fixWho(w)) return; // the field change comes back here as a new event
        const g = generate(w);
        blockAt.current = g.blockAt;
        lastCode.current = g.code;
        if (g.code !== useStore.getState().source) setSource(g.code);
      }, 120);
    });
    const ro = new ResizeObserver(() => Blockly.svgResize(w));
    ro.observe(host.current!);
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onScheme = () => w.setTheme(theme(!!mq?.matches));
    mq?.addEventListener?.("change", onScheme);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
      mq?.removeEventListener?.("change", onScheme);
      w.dispose();
      ws.current = null;
    };
  }, [setSource]);

  // Show code from elsewhere as blocks.
  useEffect(() => {
    const w = ws.current;
    if (!w || source === lastCode.current) return;
    let stale = false;
    void parseJsc(source).then((p) => {
      if (stale || !ws.current) return;
      const ast = (p as unknown as { ast?: Program }).ast;
      if (!p.ok || !ast) {
        setProblem(p.error ? `Line ${p.error.span.line}: ${p.error.message}` : "The code cannot be shown as blocks.");
        return;
      }
      setProblem(null);
      setComments(p.comment_lines.length > 0);
      loading.current = true;
      try {
        Blockly.Events.disable();
        w.clear();
        Blockly.serialization.workspaces.load(fromAst(ast), w);
        // Main method first, then each Jeroo method, in one column.
        w.cleanUp();
      } finally {
        Blockly.Events.enable();
        loading.current = false;
      }
      const g = generate(w);
      blockAt.current = g.blockAt;
      // The code is left as it is until a block changes.
      lastCode.current = source;
      w.scroll(0, 0);
    });
    return () => {
      stale = true;
    };
  }, [source]);

  // Highlight the block being played back.
  useEffect(() => {
    const w = ws.current;
    if (!w) return;
    let id: string | null = null;
    if (playLine != null) {
      // Code the blocks wrote maps line -> block; loaded code uses L<line> ids.
      id = source === lastCode.current && blockAt.current.length ? blockAt.current[playLine] ?? null : null;
      if (!id || !w.getBlockById(id)) id = w.getBlockById(`L${playLine}`) ? `L${playLine}` : null;
    }
    w.highlightBlock(id);
    if (id && motion !== "off") {
      const b = w.getBlockById(id);
      if (b) w.scrollBoundsIntoView(b.getBoundingRectangle());
    }
  }, [playLine, source, motion]);

  return (
    <div className="block-pane">
      {problem && (
        <p className="block-note block-note-bad" role="alert">
          Fix this in the code first, then come back to blocks. {problem}
        </p>
      )}
      {comments && !problem && <p className="block-note">Comments are not shown as blocks, and are removed once you change a block.</p>}
      <div ref={host} className="block-host" aria-label="Program blocks" data-testid="block-host" />
    </div>
  );
}
