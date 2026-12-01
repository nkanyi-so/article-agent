"""The three seeded transcripts run end to end from recordings: no key, no network."""

from pathlib import Path
from typing import Literal

import pytest

from app.evals import thresholds
from app.evals.cases import EVALS_DIR, recordings_dir
from app.evals.harness import run_set
from app.evals.schemas import EvalSetResult
from app.model.fixture import RECORDINGS_DIR, FixtureModelClient
from app.model.payload import request_key
from app.model.types import ModelClient, ModelRequest, ModelResponse
from app.pipeline.runner import RunState, run_pipeline
from app.seeds import SEEDS, Seed

SEED_IDS = [seed.id for seed in SEEDS]


async def run_seed_with(seed: Seed, client: ModelClient) -> RunState:
    state = RunState(run_id=f"test-{seed.id}")
    async for _ in run_pipeline(seed.text(), seed.title, client, state):
        pass
    return state


async def run_seed(seed: Seed) -> RunState:
    return await run_seed_with(seed, FixtureModelClient())


async def test_the_altered_seed_shows_the_ground_check_removing_what_was_changed() -> None:
    from app.seeds import ALTERED_SEED, seed

    altered = seed(ALTERED_SEED)
    state = await run_seed(altered)

    assert state.result is not None and altered.note is not None
    assert "Altered on purpose" in altered.note
    assert [(u.reason, u.detail) for u in state.result.removed] == [
        ("unsupported_number", ["17"]),
        ("no_citation", []),
    ]
    assert "17 percent" in state.result.removed[0].text
    assert not [c for c in state.result.claims if "17 percent" in c.text or "310,000" in c.text]


@pytest.mark.parametrize("seed", SEEDS, ids=SEED_IDS)
async def test_a_seed_runs_end_to_end_from_its_recordings(seed: Seed) -> None:
    state = await run_seed(seed)

    assert (state.status, state.error) == ("completed", None)
    assert [(call.stage, call.source) for call in state.model_calls] == [
        ("extract", "fixture"),
        ("draft", "fixture"),
        ("evaluate", "fixture"),
    ]
    assert state.result is not None
    assert len(state.result.claims) >= 3


# The hand-altered seed is left out: losing a sentence is what it is for.
AS_RECORDED = [seed for seed in SEEDS if seed.note is None]


@pytest.mark.parametrize("seed", AS_RECORDED, ids=[seed.id for seed in AS_RECORDED])
async def test_a_seeds_article_keeps_its_lead_and_its_own_headline(seed: Seed) -> None:
    # What the draft prompt change (docs/decisions/0013) was for: on the recorded runs the
    # first sentence of the body survives the ground check and the model's headline is accepted.
    state = await run_seed(seed)
    assert state.result is not None
    result = state.result

    assert result.headline.source == "model"
    assert result.headline.supporting_claims
    lead = result.claims[0]
    assert lead.paragraph == 0
    assert not [unit for unit in result.removed if unit.paragraph == 0]
    company = seed.title.split(":")[0].split()[0]
    assert company in lead.text


# What each recording shows: sentences kept and removed. A snapshot of fixed files, not a
# threshold for the model. Each seed was recorded once and the run was not chosen; when a
# prompt change forces a new recording these numbers are replaced with what it shows.
RECORDED = {
    "korvath-greenhouses": (19, 0),
    "sallowfield-dental": (17, 1),
    "quillmoor-books": (16, 0),
    # The draft altered by hand: the wrong figure and the uncited sentence are removed.
    "korvath-altered": (17, 2),
}


@pytest.mark.parametrize("seed", SEEDS, ids=SEED_IDS)
async def test_a_seeds_recording_keeps_and_removes_what_it_did_when_recorded(seed: Seed) -> None:
    state = await run_seed(seed)
    assert state.result is not None

    assert (len(state.result.claims), len(state.result.removed)) == RECORDED[seed.id]


class Noting:
    """The fixture client, noting the key of every request it is asked for."""

    source: Literal["fixture"] = "fixture"

    def __init__(self, folder: Path) -> None:
        self.asked: set[str] = set()
        self.inner = FixtureModelClient(folder)

    async def complete(self, request: ModelRequest) -> ModelResponse:
        self.asked.add(request_key(request))
        return await self.inner.complete(request)


# The result file that holds the figures the README and docs/EVALS.md publish: the output
# of replaying the committed recordings (`tools.run_evals --out`). The three older files
# beside it are live runs as they came out and say something slightly different.
PUBLISHED_RESULT = EVALS_DIR / "results" / "2026-12-01-replay.json"
DOCS = Path(__file__).resolve().parents[2]


def replayed_file_still_matches(result: EvalSetResult) -> None:
    """A replay today gives exactly what the committed file says, the time and note aside.

    If a recording, a prompt or a check changes the numbers, this fails until the file is
    written again, so the published figures always have a file behind them.
    """
    committed = EvalSetResult.model_validate_json(PUBLISHED_RESULT.read_text())
    aside = {"ran_at", "note"}
    assert result.model_dump(exclude=aside) == committed.model_dump(exclude=aside)


def test_the_published_figures_are_the_ones_in_the_replay_file() -> None:
    committed = EvalSetResult.model_validate_json(PUBLISHED_RESULT.read_text())
    values = {total.id: total.value for total in committed.aggregates}
    readme = (DOCS / "README.md").read_text()
    evals = (DOCS / "docs" / "EVALS.md").read_text()

    assert committed.mode == "fixture"
    assert "mean of case means 0.959; lowest case mean 0.906" in values["J1"]
    assert "mean of case means 0.904; lowest case mean 0.730" in values["J1-alone"]
    assert values["E9"] == "14 of 468 (3.0%)"
    assert values["J2"].startswith("agrees on 100% of 87 answers")
    for page in (readme, evals):
        assert "0.959" in page and "0.904" in page and "14 of 468" in page
        assert "0.906" in page and "0.730" in page
        assert PUBLISHED_RESULT.name in page


async def test_every_recording_is_one_the_eval_set_asks_for() -> None:
    # A recording nothing asks for is dead weight, and usually a prompt that was edited
    # without re-recording. The eval set includes the three seeds, and its first pass
    # replays the folder that demo mode and the tests replay.
    clients: dict[int, Noting] = {}

    def client_for(repeat: int) -> Noting:
        return clients.setdefault(repeat, Noting(recordings_dir(repeat)))

    result = await run_set(client_for, repeats=thresholds.REPEATS)
    replayed_file_still_matches(result)
    # The seeds that are not eval cases (the hand-altered one) replay the first folder too.
    for seed in SEEDS:
        await run_seed_with(seed, client_for(1))

    assert sorted(clients) == [1, 2, 3]
    assert recordings_dir(1) == RECORDINGS_DIR
    for repeat, client in clients.items():
        assert {path.stem for path in recordings_dir(repeat).glob("*.json")} == client.asked


def test_no_recording_contains_a_key_or_an_authorisation_header() -> None:
    folders = [RECORDINGS_DIR, EVALS_DIR / "recordings"]
    for path in (p for folder in folders for p in folder.rglob("*.json")):
        text = path.read_text().lower()
        assert "sk-ant" not in text
        assert "x-api-key" not in text
        assert "authorization" not in text
