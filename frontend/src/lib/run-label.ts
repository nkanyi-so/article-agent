/**
 * The two lines a run gets in the list of runs. The first is the organisation, as before.
 * The second is what tells two runs of one organisation apart: the rest of the title, the
 * note the API returns for a seed that was altered, or the stage a re-run started from.
 */

import type { MyRun } from "./my-runs";
import { STAGES, type RunRow, type SeedSummary, type StageName } from "./types";

export type RunLabel = {
  name: string;
  /** The second line, or null when there is nothing true to add. */
  note: string | null;
  /** Shown in the warning colour: the run comes from a seed the API gives a note for. */
  warn: boolean;
};

const MOST_WORDS = 6;

/** A few words, starting with a capital. Cut at a word, and shown as cut. */
function shortened(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const kept = words.slice(0, MOST_WORDS).join(" ").replace(/[,;:.]$/, "");
  const short = words.length > MOST_WORDS ? `${kept}…` : kept;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

/** The first sentence of a note, without its full stop. */
function firstSentence(note: string): string {
  const text = note.trim();
  const end = text.indexOf(". ");
  return (end === -1 ? text : text.slice(0, end)).replace(/\.$/, "");
}

/**
 * The seed a run was made from. The API says so for a stored run. A run this browser
 * remembered carries only its id, and in demo mode the id says how the run was made:
 * "seed-<seed>", "s--<seed>--<hex>", or either of those followed by "--r-<stage>--<hex>".
 */
function seedOf(run: RunRow, seeds: readonly SeedSummary[]): SeedSummary | null {
  const root = run.id.split("--r-")[0] ?? "";
  const fromId = root.startsWith("seed-") ? root.slice(5) : root.startsWith("s--") ? root.split("--")[1] : null;
  const id = run.seed_id ?? fromId;
  return seeds.find((seed) => seed.id === id) ?? null;
}

/** The stage a re-run started from: from the API, or read from a demo run's id. */
function stageOf(run: RunRow): StageName | null {
  if (run.replay_from_stage) return run.replay_from_stage;
  const parts = run.id.split("--");
  const step = parts[parts.length - 2] ?? "";
  const stage = step.startsWith("r-") ? step.slice(2) : "";
  return STAGES.find((name) => name === stage) ?? null;
}

/**
 * A run this browser remembered, as a row of the list. The browser keeps only the id, the
 * title, the kind and the time: the rest is what is true of every run it remembers.
 */
export function rowOf(run: MyRun): RunRow {
  return {
    id: run.id,
    title: run.title,
    created_at: run.at,
    status: "completed",
    source: run.kind === "re-run" ? "replay" : "seed",
    mode: "demo",
    pinned: false,
    error: null,
    seed_id: null,
    parent_run_id: null,
    replay_from_stage: null,
  };
}

export function runLabel(run: RunRow, seeds: readonly SeedSummary[]): RunLabel {
  const colon = run.title.indexOf(":");
  const organisation = colon === -1 ? run.title : run.title.slice(0, colon);
  const rest = colon === -1 ? "" : run.title.slice(colon + 1);
  const name = `${organisation}${run.pinned ? "" : run.source === "replay" ? " · re-run" : " · run"}`;
  const seedNote = seedOf(run, seeds)?.note;
  const altered = seedNote ? firstSentence(seedNote) : "";

  if (run.source === "replay") {
    const stage = stageOf(run);
    const from = stage ? `Re-run from the ${stage} stage` : "Re-run of an earlier run";
    return altered
      ? { name, note: `${from} · ${altered.charAt(0).toLowerCase()}${altered.slice(1)}`, warn: true }
      : { name, note: from, warn: false };
  }
  if (altered) return { name, note: altered, warn: true };
  return { name, note: shortened(rest) || null, warn: false };
}
