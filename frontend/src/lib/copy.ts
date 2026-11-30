/** The two sentences the screen must get exactly right, word for word as in
 * docs/decisions/0015. Kept in one place. */

export const CLAIM =
  "Every sentence of the article points at the transcript lines behind it. Code removes any sentence in which a number, date, name or quotation it can read is not in those lines or their speaker labels. A judge model then reads each sentence that is left against its lines and flags the ones it finds unsupported, and every flag is shown to the reader.";

/**
 * Whether an address may start a run by itself (`?start=`, `?rerun=`). Only on a server
 * that replays recordings: a link must never be able to start a paid run. The server's
 * mode decides, not the stored run, because a seeded run is built from recordings even
 * on a live server.
 */
export function linkMayStartRuns(config: { mode: string } | null | undefined): boolean {
  return config?.mode === "demo";
}

export const DEMO_LINE =
  "This demo replays recordings of real model calls. Nothing is generated while you watch, and nothing is spent.";

/** One plain line under each of the four tiles. A count of none gets a line that is true of none. */
export const TILE_NOTES = {
  kept: "In the article below.",
  // Code removes a sentence for seven reasons, not only a missing name, number or date:
  // see REASONS in article.ts. The line has to be true of all of them.
  removed: (count: number): string =>
    count === 0
      ? "Every drafted sentence passed the fixed checks."
      : "They failed a fixed check, such as a number not in the cited lines.",
  flagged: (count: number): string =>
    count === 0 ? "A second model read them and doubts none." : "A second model doubts them. Still in the article.",
  supported: "Share the second model found backed by its lines.",
} as const;

/** Under "Flagged · still in the article", when the list is not empty. */
export function flaggedExplainer(flags: readonly { by: "judge" | "code" }[]): string {
  // A kept sentence can also be marked by a code check that runs after grounding. That
  // is not an opinion, so the line about opinions is only shown when the judge marked all.
  return flags.some((flag) => flag.by === "code")
    ? "These stay in the article, marked. A second model read each sentence against its lines and doubts some of them. The others failed a code check that runs after grounding."
    : "A second model read each sentence against its lines and doubts these. That is an opinion, so they stay in the article, marked.";
}

/** Under "Removed by code · not in the article", when the list is not empty. */
export const REMOVED_EXPLAINER =
  "Code checks each sentence against the lines it cites. These failed a check, so they were taken out. Each check is a fixed rule, not an opinion.";

/**
 * What "Re-run from here" does, which depends on the server. In demo mode every model
 * call is replayed from a recording. In live mode the stages are run with new model calls,
 * which cost money. Before the server has said which it is, nothing is said about cost.
 *
 * The list of runs is the sidebar on a wide screen. A narrow screen has no sidebar: there
 * the runs this browser started are listed on the first page.
 */
export function rerunExplainer(mode: "demo" | "live" | null, screen: "wide" | "narrow"): string {
  const list = screen === "wide" ? "the list on the left" : "the list on the first page";
  if (mode === "demo") {
    return `Re-run from here replays that stage and every stage after it from the recordings. It costs nothing and adds a new run to ${list}.`;
  }
  if (mode === "live") {
    return `Re-run from here runs that stage and every stage after it again, with new model calls. That costs a few cents. It adds a new run to ${list}.`;
  }
  return `Re-run from here runs that stage and every stage after it again. It adds a new run to ${list}.`;
}

/** Said below the trace while a re-run is going. */
export function rerunStatus(from: string): string {
  return `Re-running from the ${from} stage. The other re-run buttons are off until it finishes.`;
}
