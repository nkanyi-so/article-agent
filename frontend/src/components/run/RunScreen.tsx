"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, ApiError, messageFor } from "@/lib/api";
import { openingSentence, replayedFromRecordings } from "@/lib/article";
import { DEMO_LINE, linkMayStartRuns } from "@/lib/copy";
import { formatDate } from "@/lib/format";
import { applyEvent, startLiveRun, type LiveRun } from "@/lib/live";
import { rememberRun } from "@/lib/my-runs";
import { STAGES, type ConfigResponse, type RunDetail, type StageName } from "@/lib/types";
import { ArticlePanel, EvidencePanel, FlagList, RemovedList, ScoreCards, type Selection } from "./ArticleParts";
import { LiveStages } from "./LiveStages";
import { Trace } from "./Trace";

/** What the address asks to be shown: `?claim=3`, `?claim=headline`, `?stage=draft`. */
function fromAddress(): { selected: Selection; stage: StageName | null; rerun: StageName | null } {
  if (typeof window === "undefined") return { selected: null, stage: null, rerun: null };
  const query = new URLSearchParams(window.location.search);
  const claim = query.get("claim");
  const stage = query.get("stage");
  const selected: Selection =
    claim === "headline" ? "headline" : claim !== null && /^\d+$/.test(claim) ? Number(claim) : null;
  const named = (value: string | null): StageName | null =>
    STAGES.includes(value as StageName) ? (value as StageName) : null;
  return { selected, stage: named(stage), rerun: named(query.get("rerun")) };
}

export function RunScreen({ run }: { run: RunDetail }) {
  const router = useRouter();
  const [initial] = useState(fromAddress);
  // What is shown, and whether the visitor chose it (here, or through the address). A
  // completed run opens on its first sentence, so the lines behind it are already there.
  // That one is not the visitor's choice: it is not written to the address, and on a
  // phone its lines stay in the page and do not come up over the article.
  const [choice, setChoice] = useState<{ selected: Selection; chosen: boolean }>(() => {
    const asked =
      typeof initial.selected === "number" && initial.selected >= (run.article?.claims.length ?? 0)
        ? null
        : initial.selected;
    return asked !== null ? { selected: asked, chosen: true } : { selected: openingSentence(run), chosen: false };
  });
  const { selected } = choice;
  const select = useCallback((next: Selection) => setChoice({ selected: next, chosen: true }), []);
  // Choosing the chosen sentence again lets go of it. The sentence the run opened on has
  // not been chosen yet, so the first press on it keeps it.
  const toggle = useCallback(
    (next: Selection) =>
      setChoice((now) => ({ selected: now.chosen && now.selected === next ? null : next, chosen: true })),
    []
  );
  const [replay, setReplay] = useState<{ from: StageName; live: LiveRun } | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [mode, setMode] = useState<ConfigResponse["mode"] | null>(null);

  // The address follows the chosen sentence, so a view of one sentence can be shared.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (choice.selected === null || !choice.chosen) query.delete("claim");
    else query.set("claim", String(choice.selected));
    const text = query.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${text ? `?${text}` : ""}`);
  }, [choice]);

  const startReplay = useCallback(
    (from: StageName) => {
      let live = startLiveRun();
      setReplayError(null);
      setReplay({ from, live });
      api
        .replay(run.run.id, from, (event) => {
          live = applyEvent(live, event);
          setReplay({ from, live });
          // The new run exists and has ended, whichever way: go and look at it.
          if (live.ended && live.runId) {
            if (live.ended.ok) {
              rememberRun({ id: live.runId, title: run.run.title, kind: "re-run", at: new Date().toISOString() });
            }
            router.push(`/runs/${live.runId}`);
          }
          else if (live.ended && !live.ended.ok) setReplayError(messageFor(live.ended.error));
        })
        .catch((error: unknown) => {
          setReplay(null);
          setReplayError(messageFor(error instanceof ApiError ? error.code : null));
        });
    },
    [router, run.run.id, run.run.title]
  );

  // The server says whether a re-run replays recordings or calls the models: the trace
  // says what a re-run costs from that. `?rerun=draft` starts a re-run on arrival, but
  // only when the server replays recordings: a link must never be able to start a paid run.
  useEffect(() => {
    const from = initial.rerun;
    let stale = false;
    api
      .config()
      .then((config) => {
        if (stale) return;
        setMode(config.mode);
        if (from && linkMayStartRuns(config)) startReplay(from);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [initial.rerun, startReplay]);

  const { article } = run;
  const replayed = replayedFromRecordings(run);
  // A re-run is in progress until this page is left for the new run's. Once the run has
  // ended there is a short wait for that page: the buttons stay off through it, or a
  // second press in that moment would start a second re-run. A re-run that ends with no
  // run to open (it was refused, or the stream broke first) gives the buttons back.
  const busyFrom = replay !== null && (replay.live.ended === null || replay.live.runId !== null) ? replay.from : null;

  return (
    <div className="page" style={{ display: "grid", gap: 20 }}>
      <header>
        <div className="micro" style={{ color: "var(--accent)", marginBottom: 8 }}>
          Run {run.run.id} · {run.run.status}
          {run.run.created_at ? ` · ${formatDate(run.run.created_at)}` : ""}
        </div>
        <div style={{ fontSize: 13, color: "var(--text2)", lineHeight: 1.6 }}>
          From the transcript “{run.run.title}”.{" "}
          {run.run.parent_run_id && (
            <>
              Re-run of{" "}
              <Link className="link" href={`/runs/${run.run.parent_run_id}`}>
                {run.run.parent_run_id}
              </Link>{" "}
              from the {run.run.replay_from_stage} stage.{" "}
            </>
          )}
        </div>
        {run.note && (
          <p className="note-flag" style={{ margin: "12px 0 0", lineHeight: 1.55 }}>
            {run.note}
          </p>
        )}
        {replayed && (
          <p className="demo-line" style={{ margin: "12px 0 0" }}>
            {DEMO_LINE} The recorded calls for this run cost ${run.cost_usd.toFixed(4)}.
          </p>
        )}
      </header>

      {replay && (
        <section className="panel" aria-label="Re-run in progress">
          <h2 className="micro" style={{ margin: "0 0 10px" }}>
            Re-running from the {replay.from} stage · earlier stages are copied, the rest run again
          </h2>
          <LiveStages stages={replay.live.stages} />
        </section>
      )}
      {replayError && (
        <div className="note-removed" role="alert">
          {replayError}
        </div>
      )}

      {run.run.status === "failed" && (
        <div className="note-removed" role="alert">
          <div className="micro" style={{ color: "var(--fail)", marginBottom: 4 }}>This run failed</div>
          {messageFor(run.run.error)}
          {article ? " What the draft contained before it was refused is shown below." : ""}
        </div>
      )}

      {article && (
        <>
          <ScoreCards run={run} />
          <div className="run-grid">
            <ArticlePanel run={run} selected={selected} onSelect={toggle} />
            <EvidencePanel run={run} selected={selected} sheet={choice.chosen} onClose={() => select(null)} />
          </div>
          <FlagList run={run} onSelect={select} />
          <RemovedList run={run} />
        </>
      )}

      <Trace run={run} openStage={initial.stage} busyFrom={busyFrom} mode={mode} onReplay={startReplay} />
    </div>
  );
}
