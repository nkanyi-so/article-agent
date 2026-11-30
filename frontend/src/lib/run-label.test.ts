import { describe, expect, it } from "vitest";
import { rowOf, runLabel } from "./run-label";
import type { RunRow, SeedSummary } from "./types";

const SEEDS: SeedSummary[] = [
  { id: "korvath-greenhouses", title: "Korvath Greenhouses: interview on the irrigation project", note: null },
  { id: "sallowfield-dental", title: "Sallowfield Dental Group: monthly operations meeting", note: null },
  {
    id: "korvath-altered",
    title: "Korvath Greenhouses: the same interview, with the draft altered by hand",
    note: "Altered on purpose. We changed one figure in the model's draft (11 percent became 17) and removed one sentence's citation, to show the code removing both.",
  },
];

const row = (overrides: Partial<RunRow>): RunRow => ({
  id: "seed-korvath-greenhouses",
  title: "Korvath Greenhouses: interview on the irrigation project",
  created_at: "2026-11-19T06:00:00+00:00",
  status: "completed",
  source: "seed",
  mode: "demo",
  pinned: true,
  error: null,
  seed_id: null,
  parent_run_id: null,
  replay_from_stage: null,
  ...overrides,
});

const altered = { id: "seed-korvath-altered", seed_id: "korvath-altered", title: SEEDS[2]!.title };

describe("a run's two lines in the list", () => {
  it("gives a seeded run the rest of its title as the second line", () => {
    expect(runLabel(row({ seed_id: "korvath-greenhouses" }), SEEDS)).toEqual({
      name: "Korvath Greenhouses",
      note: "Interview on the irrigation project",
      warn: false,
    });
  });

  it("tells the two Korvath runs apart, and marks the altered one with the API's note", () => {
    const plain = runLabel(row({ seed_id: "korvath-greenhouses" }), SEEDS);
    const changed = runLabel(row(altered), SEEDS);
    expect(changed.name).toBe(plain.name);
    expect(changed.note).not.toBe(plain.note);
    expect(changed).toEqual({ name: "Korvath Greenhouses", note: "Altered on purpose", warn: true });
  });

  it("warns only when the API returns a note for the seed", () => {
    const silent = SEEDS.map((seed) => ({ ...seed, note: null }));
    expect(runLabel(row(altered), silent)).toMatchObject({ note: "The same interview, with the draft…", warn: false });
    expect(runLabel(row(altered), [])).toMatchObject({ warn: false });
  });

  it("keeps the re-run label and says which stage the re-run started from", () => {
    const stored = row({ id: "a1b2c3d4e5f6", pinned: false, source: "replay", seed_id: "sallowfield-dental", replay_from_stage: "draft", title: SEEDS[1]!.title });
    expect(runLabel(stored, SEEDS)).toEqual({ name: "Sallowfield Dental Group · re-run", note: "Re-run from the draft stage", warn: false });
  });

  it("reads the seed and the stage from the id of a run this browser remembered", () => {
    const mine = { pinned: false, seed_id: null, replay_from_stage: null };
    expect(
      runLabel(row({ ...mine, id: "seed-sallowfield-dental--r-ground--0a1b2c3d", source: "replay", title: SEEDS[1]!.title }), SEEDS)
    ).toEqual({ name: "Sallowfield Dental Group · re-run", note: "Re-run from the ground stage", warn: false });
    expect(
      runLabel(row({ ...mine, id: "s--korvath-altered--0a1b2c3d--r-draft--4e5f6a7b", source: "replay", title: SEEDS[2]!.title }), SEEDS)
    ).toEqual({ name: "Korvath Greenhouses · re-run", note: "Re-run from the draft stage · altered on purpose", warn: true });
    expect(runLabel(row({ ...mine, id: "s--korvath-altered--0a1b2c3d", title: SEEDS[2]!.title }), SEEDS)).toEqual({
      name: "Korvath Greenhouses · run",
      note: "Altered on purpose",
      warn: true,
    });
    // A re-run of a re-run: the stage is the last one, the seed is the first one.
    expect(
      runLabel(row({ ...mine, id: "seed-sallowfield-dental--r-draft--0a1b2c3d--r-evaluate--4e5f6a7b", source: "replay", title: SEEDS[1]!.title }), SEEDS).note
    ).toBe("Re-run from the evaluate stage");
  });

  it("never invents a stage or a second line it cannot read", () => {
    expect(runLabel(row({ id: "a1b2c3d4e5f6", pinned: false, source: "replay" }), SEEDS).note).toBe("Re-run of an earlier run");
    expect(runLabel(row({ id: "a1b2c3d4e5f6", pinned: false, source: "paste", title: "Harbour committee" }), SEEDS)).toEqual({
      name: "Harbour committee · run",
      note: null,
      warn: false,
    });
  });

  it("gives the runs this browser remembered the same two lines wherever they are listed", () => {
    const at = "2026-11-30T09:00:00.000Z";
    const first = rowOf({ id: "seed-sallowfield-dental--r-draft--0a1b2c3d", title: SEEDS[1]!.title, kind: "re-run", at });
    const second = rowOf({ id: "seed-sallowfield-dental--r-ground--4e5f6a7b", title: SEEDS[1]!.title, kind: "re-run", at });
    expect(first).toMatchObject({ source: "replay", pinned: false, status: "completed", created_at: at });
    expect(runLabel(first, SEEDS)).toEqual({ name: "Sallowfield Dental Group · re-run", note: "Re-run from the draft stage", warn: false });
    // Two re-runs of one transcript share a first line. The second line tells them apart.
    expect(runLabel(second, SEEDS).name).toBe(runLabel(first, SEEDS).name);
    expect(runLabel(second, SEEDS).note).toBe("Re-run from the ground stage");
    const run = rowOf({ id: "s--quillmoor-books--0a1b2c3d", title: "Quillmoor Books: interview with the founder", kind: "run", at });
    expect(runLabel(run, SEEDS)).toEqual({ name: "Quillmoor Books · run", note: "Interview with the founder", warn: false });
  });
});
