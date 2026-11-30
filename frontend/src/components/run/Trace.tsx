"use client";

import { useState } from "react";
import { Button } from "@/components/primitives/Button";
import { CodeWell } from "@/components/primitives/CodeWell";
import { stageSummary } from "@/lib/article";
import { rerunExplainer, rerunStatus } from "@/lib/copy";
import { formatDuration } from "@/lib/format";
import type { RunDetail, StageName } from "@/lib/types";
import { STAGE_WORDS } from "./LiveStages";

const STATUS_COLOR: Record<string, string> = {
  completed: "var(--pass)",
  failed: "var(--fail)",
  running: "var(--run)",
};

/** Each stage's record: what it was given, what it produced, what it cost. */
export function Trace({
  run,
  openStage,
  busyFrom,
  mode,
  onReplay,
}: {
  run: RunDetail;
  openStage: StageName | null;
  /** The stage a re-run in progress started from, or null when none is going. */
  busyFrom: StageName | null;
  /** What the server does on a re-run: replay recordings, or call the models. Null until it has said. */
  mode: "demo" | "live" | null;
  onReplay: (from: StageName) => void;
}) {
  const [open, setOpen] = useState<StageName | null>(openStage);
  return (
    <section className="panel">
      <h2 className="micro" style={{ margin: "0 0 10px" }}>
        The trace · every stage, with what went in and what came out
      </h2>
      {/* The same sentence twice, because it names the list of runs, and that list is in
          a different place on a narrow screen. Only one of the two is ever shown or read out. */}
      <p className="list-note">
        <span className="wide-only">{rerunExplainer(mode, "wide")}</span>
        <span className="narrow-only">{rerunExplainer(mode, "narrow")}</span>
      </p>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
        {run.stages.map((stage, position) => {
          const call = run.model_calls.find((c) => c.stage === stage.name);
          const expanded = open === stage.name;
          const summary = stageSummary(stage);
          const rerunning = busyFrom === stage.name;
          return (
            <li key={stage.name} style={{ border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface2)" }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "10px 12px" }}>
                <span className="micro" style={{ width: 14 }}>{position + 1}</span>
                <span style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <span style={{ fontWeight: 600 }}>{stage.name}</span>
                  <span style={{ color: "var(--text2)", marginLeft: 8, fontSize: 13 }}>{STAGE_WORDS[stage.name]}</span>
                </span>
                <span style={{ fontFamily: "var(--font-mono), monospace", fontSize: 12, color: STATUS_COLOR[stage.status] ?? "var(--text2)" }}>
                  {stage.status}
                  {stage.error ? ` (${stage.error})` : ""}
                  {/* A replayed model stage takes a millisecond. The time worth showing is how
                      long the call took when it was recorded, and it is labelled as that. */}
                  {call?.source === "fixture" && call.latency_ms != null
                    ? ` · ${formatDuration(call.latency_ms)} when recorded`
                    : stage.duration_ms != null
                      ? ` · ${formatDuration(stage.duration_ms)}`
                      : ""}
                </span>
                <Button variant="ghost" onClick={() => setOpen(expanded ? null : stage.name)} aria-expanded={expanded}>
                  {expanded ? "Hide" : "Show"} the raw record
                </Button>
                {/* While a re-run is going, the button that started it says so and keeps the
                    keyboard's place (it is marked disabled, not removed from the tab order).
                    The others are disabled and dimmed. At any other time all of them work. */}
                <Button
                  variant="secondary"
                  className="tap-44"
                  disabled={busyFrom !== null && !rerunning}
                  aria-disabled={rerunning || undefined}
                  aria-busy={rerunning || undefined}
                  style={rerunning ? { cursor: "progress" } : undefined}
                  onClick={() => {
                    if (busyFrom === null) onReplay(stage.name);
                  }}
                >
                  {rerunning ? "Re-running…" : "Re-run from here"}
                </Button>
              </div>
              {(stage.copied_from_run_id || call || summary) && (
                <div style={{ padding: "0 12px 10px 36px", fontSize: 12.5, color: "var(--text3)", lineHeight: 1.6 }}>
                  {summary && <div style={{ color: "var(--text2)" }}>{summary}</div>}
                  {stage.copied_from_run_id && <div>Copied from run {stage.copied_from_run_id}; not run again.</div>}
                  {call && (
                    <div>
                      Model {call.model_requested}
                      {call.input_tokens != null ? ` · ${call.input_tokens} tokens in, ${call.output_tokens} out` : ""}
                      {` · $${call.cost_usd.toFixed(4)}`}
                      {call.source === "fixture" ? " when recorded; replayed now at no cost" : ""}
                      {call.error ? ` · failed: ${call.error}` : ""}
                    </div>
                  )}
                </div>
              )}
              {expanded && (
                <div style={{ padding: "0 12px 12px", display: "grid", gap: 10 }}>
                  <CodeWell label="Input" value={stage.input} maxHeight={260} />
                  <CodeWell label="Output" value={stage.output} maxHeight={320} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {/* Always in the page, so that a screen reader announces the line when it arrives. */}
      <p role="status" className="rerun-status">
        {busyFrom ? rerunStatus(busyFrom) : ""}
      </p>
    </section>
  );
}
