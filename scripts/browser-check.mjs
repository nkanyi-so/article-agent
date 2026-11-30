// Drives a real Chrome through what a stranger does, at desktop and phone width, and
// prints a table. No key, nothing installed but Chrome and Node 22 or later.
//
//   node scripts/browser-check.mjs                          # the public address
//   BASE=http://localhost:3000 node scripts/browser-check.mjs
//   SHOTS=/tmp/shots node scripts/browser-check.mjs         # also save screenshots
//
// It clicks with real mouse events at the element's position, through the DevTools
// protocol. It starts two runs per width (one run, one re-run) and reads everything else.
// Twenty steps: ten at each width.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = (process.env.BASE ?? "https://article-agent-web.vercel.app").replace(/\/+$/, "");
const SHOTS = process.env.SHOTS;
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The script talks to Chrome over the WebSocket that Node itself provides, from Node 22 on.
// Without it the connection fails in a way that reads as "Chrome did not start".
if (typeof globalThis.WebSocket !== "function") {
  console.error(`browser-check needs Node 22 or later (it uses Node's own WebSocket). This is Node ${process.versions.node}. The project's version is in frontend/.nvmrc.`);
  process.exit(2);
}

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "browser-check-"))}`, "about:blank",
], { stdio: "ignore" });
// The Chrome started here never outlives the script: not when a step throws, not when
// Chrome cannot be reached, not when the script is interrupted.
const stopChrome = () => { if (chrome.exitCode === null && !chrome.killed) chrome.kill(); };
process.on("exit", stopChrome);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(1));
process.on("uncaughtException", (error) => { console.error(error); process.exit(1); });
process.on("unhandledRejection", (error) => { console.error(error); process.exit(1); });
chrome.on("error", (error) => { console.error(`Chrome could not be started (${CHROME}): ${error.message}`); process.exit(1); });

async function connect() {
  // Up to 30 seconds: a cold Chrome on a CI runner takes about 6 to answer, sometimes more.
  for (let attempt = 0; attempt < 150; attempt++) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = pages.find((p) => p.type === "page");
      if (page) return new WebSocket(page.webSocketDebuggerUrl);
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}

const socket = await connect();
await new Promise((resolve) => socket.addEventListener("open", resolve));
let nextId = 0;
const waiting = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && waiting.has(message.id)) {
    waiting.get(message.id)(message);
    waiting.delete(message.id);
  }
});
function send(method, params = {}) {
  const id = ++nextId;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) =>
    waiting.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)))
  );
}
async function js(expression) {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}
// The body is briefly absent while a page is being replaced.
const text = () => js(`document.body ? document.body.innerText : ""`);
async function until(what, test, timeout = 30000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await test();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await sleep(150);
  }
}
/** Clicks the first element matching `find` (a JS expression) with real mouse events. */
async function click(what, find) {
  const box = await js(`(() => { const el = ${find}; if (!el) return null;
    el.scrollIntoView({ block: "center" });
    // The first line box: a sentence wraps, and the middle of its bounding box can be
    // another sentence's text.
    const r = [...el.getClientRects()].find((box) => box.width > 0 && box.height > 0);
    if (!r) return null;
    return { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 }; })()`);
  if (!box) throw new Error(`nothing to click: ${what}`);
  await sleep(150);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
  }
}
const byText = (selector, needle) =>
  `[...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.innerText.includes(${JSON.stringify(needle)}))`;
async function shot(width, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(SHOTS, `${name}-${width}.png`), Buffer.from(data, "base64"));
}

/** On a phone the lines come up as a sheet over the article: close it before the next choice. */
async function closeSheet() {
  const open = await js(`(() => { const b = document.querySelector(".evidence-close");
    return !!b && getComputedStyle(b).display !== "none"; })()`);
  if (open) await click("close", `document.querySelector(".evidence-close")`);
  await sleep(150);
}

const rows = [];
async function step(width, name, action) {
  const started = Date.now();
  try {
    const detail = await action();
    rows.push([width, name, "pass", detail ?? "", Date.now() - started]);
  } catch (error) {
    rows.push([width, name, "FAIL", String(error.message).slice(0, 420), Date.now() - started]);
  }
}

async function journey(width, metrics) {
  await send("Emulation.setDeviceMetricsOverride", metrics);
  await send("Page.navigate", { url: `${BASE}/` });

  await step(width, "the first page loads with no key", async () => {
    await until("the transcripts", async () => (await text()).includes("Read the checked article"));
    const page = await text();
    if (!page.includes("replays recordings")) throw new Error("no line about recordings");
    await shot(width, "1-entry");
    return `${(page.match(/Read the checked article/g) ?? []).length} transcripts offered`;
  });

  await step(width, "open a checked article", async () => {
    await click("the Sallowfield article", `(${byText(".panel", "Sallowfield Dental Group")})?.querySelector("a button")`);
    await until("the article", async () => (await text()).includes("SENTENCES KEPT") || (await text()).includes("Sentences kept"));
    await until("its sentences", () => js(`document.querySelectorAll("article .sentence").length > 5`));
    // A completed run opens on its first sentence: the lines behind it are there before
    // anything is chosen. On a phone they are in the page, not a sheet over the article.
    const opened = await js(`(() => { const panel = document.querySelector(".evidence");
      const first = document.querySelector("article p .sentence");
      const close = document.querySelector(".evidence-close");
      return { lines: panel.querySelectorAll(".line").length, cited: panel.innerText.toLowerCase().includes("cited by the model"),
        pressed: first.getAttribute("aria-pressed"), sheet: getComputedStyle(close).display !== "none", query: location.search }; })()`);
    if (!opened.cited || opened.lines < 1) throw new Error("the lines behind the first sentence are not shown on arrival");
    if (opened.pressed !== "true") throw new Error("the first sentence is not marked as the one shown");
    if (opened.sheet) throw new Error("the lines came up as a sheet before anything was chosen");
    if (opened.query.includes("claim=")) throw new Error("the address names a sentence nobody chose");
    const tiles = await js(`[...document.querySelectorAll(".score-row .stat-note")].map((el) => el.innerText)`);
    if (tiles.length !== 4 || tiles[0] !== "In the article below.") throw new Error(`expected a line under each of four tiles, got ${JSON.stringify(tiles)}`);
    return `${await js(`location.pathname`)}; opens on its first sentence with ${opened.lines} cited line(s) shown`;
  });

  await step(width, "how the score is counted opens in place", async () => {
    const toggle = `document.querySelector(".score-foot button")`;
    const before = await js(`({ expanded: ${toggle}?.getAttribute("aria-expanded"), label: ${toggle}?.innerText, height: ${toggle}?.getBoundingClientRect().height })`);
    if (before.expanded !== "false" || before.label !== "How this is scored") throw new Error(`the control starts as ${JSON.stringify(before)}`);
    if (before.height < 44) throw new Error(`the control is ${before.height}px tall: too small for a finger`);
    const page = await text();
    if (!page.includes("Code checks on this run: all passed.")) throw new Error("the code checks line is not in view");
    if (page.includes("Judged supported counts")) throw new Error("the fine print is in view before it is asked for");
    await click("How this is scored", toggle);
    await until("the fine print", async () => (await text()).includes("Judged supported counts each sentence and the headline"));
    if (!(await text()).includes("With the cited lines entirely alone it is")) throw new Error("the stricter figure is missing");
    const after = await js(`({ expanded: ${toggle}.getAttribute("aria-expanded"), label: ${toggle}.innerText, controls: !!document.getElementById(${toggle}.getAttribute("aria-controls")) })`);
    if (after.expanded !== "true" || after.label !== "Hide how this is scored" || !after.controls) throw new Error(`after opening, the control is ${JSON.stringify(after)}`);
    await shot(width, "1b-scoring");
    return "closed on arrival; opens below the tiles and says so with aria-expanded";
  });

  await step(width, "choose a normal sentence: its cited line and the code-added question", async () => {
    await click("a sentence", byText("article p .sentence", "before the switch, 14 percent"));
    await until("the cited line", async () => (await text()).includes("Before the switch, 14 percent of appointments were missed"));
    const page = (await text()).toLowerCase();
    if (!page.includes("cited by the model")) throw new Error("no 'cited by the model'");
    if (!page.includes("added by code, not cited by the model")) throw new Error("question not marked as added by code");
    if (!page.includes("what has that done to missed appointments?")) throw new Error("the question is missing");
    await shot(width, "2-sentence");
    return "line 14 cited; line 13 shown as added by code";
  });

  await step(width, "choose a flagged sentence: the judge's reason", async () => {
    await closeSheet();
    await click("the flagged sentence", `document.querySelector("article p .sentence.flagged")`);
    await until("the flag", async () => (await text()).toLowerCase().includes("flagged by the judge model"));
    await shot(width, "3-flagged");
    return await js(`document.querySelector(".evidence .note-flag")?.innerText.split("\\n").pop()`);
  });

  await step(width, "choose the headline", async () => {
    await closeSheet();
    await click("the headline", `document.querySelector("article h1 .sentence")`);
    await until("the headline note", async () => (await text()).includes("A headline cites no lines of its own"));
    await shot(width, "4-headline");
    return "explains that a headline cites no lines, with the judge's verdict";
  });

  await step(width, "the removed sentence, with its reason", async () => {
    const page = await text();
    if (!page.toLowerCase().includes("removed by code")) throw new Error("no removed list");
    const reason = await js(`document.querySelector(".note-removed")?.innerText`);
    if (!reason || !reason.includes("Code:")) throw new Error("no reason shown");
    // Each list says what it is: one is an opinion, the other a fixed rule.
    if (!page.includes("Each check is a fixed rule, not an opinion.")) throw new Error("the removed list does not say it is a rule");
    if (!page.includes("That is an opinion, so they stay in the article, marked.")) throw new Error("the flagged list does not say it is an opinion");
    return reason.split("\n").pop();
  });

  let runPath = null;
  await step(width, "start a run and watch it finish", async () => {
    await send("Page.navigate", { url: `${BASE}/` });
    await until("the transcripts", async () => (await text()).includes("Run it now"));
    await click("Run it now", `(${byText(".panel", "Quillmoor Books")})?.querySelector("button:not([tabindex='-1'])")`);
    const seen = [];
    const started = Date.now();
    await until("the stages to appear", async () => (await text()).includes("The stages arrive over a live stream"), 10000);
    await until("the run to finish and its page to open", async () => {
      const state = await js(`[...document.querySelectorAll("ol[aria-live] li")].map((li) => li.innerText.split("\\n").pop().trim().split(" ")[0]).join(",")`);
      if (state && seen.at(-1) !== state) {
        seen.push(state);
        if (seen.length === 3) await shot(width, "5-running");
      }
      const path = await js(`location.pathname`);
      return path.startsWith("/runs/") && !path.includes("seed-") && (await text()).toLowerCase().includes("sentences kept");
    }, 60000).catch(async (error) => {
      // Say what the page was showing, so a failure here can be told apart from a slow run.
      const page = (await text()).replace(/\s+/g, " ");
      throw new Error(`${error.message}; stages seen: ${seen.join(" | ") || "none"}; at ${await js("location.pathname")}; page: ${page.slice(-160)}`);
    });
    runPath = await js(`location.pathname`);
    await shot(width, "6-finished");
    return `${seen.length} distinct stage states seen over ${((Date.now() - started) / 1000).toFixed(1)}s; opened ${runPath}`;
  });

  await step(width, "re-run from the draft stage", async () => {
    if (!runPath) throw new Error("no run to re-run");
    const reruns = `[...document.querySelectorAll("ol:not([aria-live]) > li")].map((li) => [...li.querySelectorAll("button")].at(-1))`;
    const idle = await js(`${reruns}.map((b) => [b.innerText, b.disabled])`);
    if (idle.length !== 5 || idle.some(([label, disabled]) => label !== "Re-run from here" || disabled)) {
      throw new Error(`before a re-run every stage offers one: ${JSON.stringify(idle)}`);
    }
    // What a re-run costs depends on the server, so the line arrives once the server has said it replays recordings.
    await until("the trace to say what a re-run does here", async () =>
      (await text()).includes("Re-run from here replays that stage and every stage after it from the recordings. It costs nothing"), 15000);
    // On the host a replay can be over in a moment, so the request is held back for a
    // second and a half in the page before it is sent. The server gets the same request.
    // And from the press until the page has moved on, every state the buttons pass
    // through is written down, so nothing that shows only for a moment is missed.
    await js(`(() => {
      const send = window.fetch.bind(window);
      window.__replays = 0;
      window.fetch = (input, init) => {
        const url = typeof input === "string" ? input : input.url ?? String(input);
        if (!url.includes("/replay/stream")) return send(input, init);
        window.__replays += 1;
        return new Promise((resolve) => setTimeout(resolve, 1500)).then(() => send(input, init));
      };
      window.__rerunStates = [];
      const read = () => {
        const buttons = ${reruns}.filter(Boolean);
        if (buttons.length === 0) return;
        const state = JSON.stringify({ path: location.pathname, labels: buttons.map((b) => b.innerText), off: buttons.map((b) => b.disabled) });
        if (window.__rerunStates.at(-1) !== state) window.__rerunStates.push(state);
      };
      new MutationObserver(read).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    })()`);
    await click("Re-run from here (draft)", `[...document.querySelectorAll("button")].filter((b) => b.innerText.includes("Re-run from here"))[2]`);
    // The re-run starts: its stages appear under a heading that names the stage. The
    // pressed button says so, the others are off and dimmed, and a status line says why.
    // Headings are shown in capitals, and the page's text comes back as shown.
    const look = `(() => { const buttons = ${reruns};
      const heading = document.querySelector('section[aria-label="Re-run in progress"] h2')?.innerText.toLowerCase() ?? "";
      if (!heading.includes("re-running from the draft stage")) return null;
      const line = document.querySelector('[role="status"].rerun-status');
      return { labels: buttons.map((b) => b.innerText), off: buttons.map((b) => b.disabled),
        dim: buttons.map((b) => Number(getComputedStyle(b).opacity)), cursor: buttons.map((b) => getComputedStyle(b).cursor),
        status: line?.innerText ?? "", below: !!line && line.getBoundingClientRect().top >= buttons.at(-1).getBoundingClientRect().bottom }; })()`;
    const busy = await until("the re-run to start", () => js(look), 15000);
    if (busy.labels[2] !== "Re-running…" || busy.off[2]) throw new Error(`the pressed button reads ${JSON.stringify(busy.labels[2])}`);
    if (!busy.off.every((off, at) => off === (at !== 2))) throw new Error(`the other re-run buttons are not off: ${JSON.stringify(busy.off)}`);
    if (!busy.status.includes("Re-running from the draft stage") || !busy.status.includes("off until it finishes")) throw new Error(`the status line reads: ${busy.status}`);
    if (!busy.below) throw new Error("the status line is not below the trace");
    // Dimmed, not only unclickable. The fade takes a moment, so it is waited for.
    const dimmed = await until("the other re-run buttons to dim", async () => {
      const now = await js(look);
      return now && now.dim.every((opacity, at) => (at === 2 ? opacity === 1 : opacity <= 0.5)) ? now : null;
    }, 1200).catch(() => { throw new Error("the other re-run buttons are off but not dimmed"); });
    if (dimmed.cursor[2] !== "progress" || dimmed.cursor.some((cursor, at) => at !== 2 && cursor !== "not-allowed")) {
      throw new Error(`the cursors over the re-run buttons are ${JSON.stringify(dimmed.cursor)}`);
    }
    await shot(width, "7-rerun");
    // A second press while it is going, on the pressed button and on another, starts nothing.
    await click("the pressed button again", `${reruns}[2]`);
    await click("another stage's re-run", `${reruns}[0]`);
    await until("the new run's page", async () => {
      const path = await js(`location.pathname`);
      return path !== runPath && (await text()).includes("Re-run of");
    }, 60000);
    // The address changed inside the same document, so what was written down is still there.
    // Until the page moved on, the buttons never came back: the label did not return to
    // "Re-run from here" and nothing was switched on again on the old run's page.
    const seen = (await js(`window.__rerunStates ?? []`)).map((state) => JSON.parse(state));
    const started = seen.findIndex((state) => state.labels[2] === "Re-running…");
    if (started === -1) throw new Error(`the pressed button was never seen to say it is re-running: ${JSON.stringify(seen)}`);
    const back = seen.slice(started).find((state) => state.path === runPath && (state.labels[2] !== "Re-running…" || state.off.some((off, at) => off !== (at !== 2))));
    if (back) throw new Error(`the re-run buttons came back before the new run opened: ${JSON.stringify(back)}`);
    const sent = await js(`window.__replays`);
    if (sent !== 1) throw new Error(`${sent} re-runs were started by one press and two more while it was going`);
    const opened = await js(`location.pathname`);
    if (!opened.startsWith(`${runPath}--r-draft--`)) throw new Error(`landed on ${opened}, which is not a re-run of ${runPath} from the draft stage`);
    // The new run's page is at rest: every stage offers a re-run again and nothing is said.
    const rest = await until("the new run's trace", () => js(`(() => { const buttons = ${reruns};
      return buttons.length === 5 ? { labels: buttons.map((b) => b.innerText), off: buttons.map((b) => b.disabled),
        status: document.querySelector('[role="status"].rerun-status')?.innerText ?? null } : null; })()`), 15000);
    if (rest.labels.some((label) => label !== "Re-run from here") || rest.off.some(Boolean) || rest.status !== "") {
      throw new Error(`the new run's re-run buttons are ${JSON.stringify(rest)}`);
    }
    if (width === "desktop") {
      // The new run is in the list on the left with its two lines, and it is the one marked as open.
      const entry = await until("the new run in the sidebar", () => js(`(() => {
        const a = document.querySelector('nav.sidebar a[href="${opened}"]'); if (!a) return null;
        return { name: a.firstElementChild.innerText, note: a.querySelector(".run-note")?.innerText ?? "", open: getComputedStyle(a).borderTopColor !== "rgba(0, 0, 0, 0)" }; })()`), 15000);
      if (!entry.name.endsWith("· re-run") || entry.note !== "Re-run from the draft stage" || !entry.open) {
        throw new Error(`the new run's entry in the sidebar is ${JSON.stringify(entry)}`);
      }
    }
    return `opened ${opened}, marked as a re-run of ${runPath.split("/").pop()}; the buttons stayed off until then`;
  });

  await step(width, "the list of runs is the seeded ones plus this browser's", async () => {
    await send("Page.navigate", { url: `${BASE}/` });
    await until("this browser's runs", async () => (await text()).toLowerCase().includes("runs you started in this browser"));
    // Each has two lines here too: on a phone this is the only list of runs there is.
    const listed = await js(`[...document.querySelectorAll('section[aria-label="Runs you started"] a')].map((a) => ({
      name: a.firstElementChild.innerText, note: a.querySelector(".run-note")?.innerText ?? "", height: a.getBoundingClientRect().height }))`);
    const mine = listed.map((run) => run.name);
    if (!mine.some((label) => label.includes("re-run")) || !mine.some((label) => label.endsWith("run") && !label.includes("re-run"))) {
      throw new Error(`expected a run and a re-run, got ${JSON.stringify(mine)}`);
    }
    if (listed.find((run) => run.name.endsWith("· re-run"))?.note !== "Re-run from the draft stage" || listed.some((run) => !run.note)) {
      throw new Error(`a run on the first page has no second line: ${JSON.stringify(listed)}`);
    }
    if (listed.some((run) => run.height < 44)) throw new Error(`a run on the first page is too small for a finger: ${JSON.stringify(listed)}`);
    let where = "the first page";
    if (width === "desktop") {
      // The sidebar is only shown on a wide screen. It must hold the same runs, and stay
      // the same when asked again (on the host, another instance may answer).
      const read = () => js(`[...document.querySelectorAll("nav.sidebar a[href^='/runs/']")].map((a) => a.getAttribute("href")).sort().join(" ")`);
      const first = await until("the sidebar", async () => { const v = await read(); return v.includes("seed-") && v.includes("--r-draft--") ? v : null; });
      for (let again = 0; again < 3; again++) {
        await send("Page.navigate", { url: `${BASE}/` });
        const next = await until("the sidebar again", async () => { const v = await read(); return v.includes("seed-") ? v : null; });
        if (next !== first) throw new Error("the sidebar's list changed between loads");
      }
      if ((first.match(/seed-/g) ?? []).length !== 4) throw new Error(`expected 4 seeded runs in the sidebar: ${first}`);
      // Each run has a second line, and no two runs read the same. The run whose draft
      // was altered says so, in the warning colour.
      const lines = await js(`[...document.querySelectorAll("nav.sidebar a[href^='/runs/']")].map((a) => { const note = a.querySelector(".run-note");
        return { href: a.getAttribute("href"), name: a.firstElementChild.innerText, note: note?.innerText ?? "", warn: !!note?.classList.contains("warn") }; })`);
      const seeded = lines.filter((line) => line.href.startsWith("/runs/seed-") && !line.href.includes("--"));
      if (seeded.some((line) => !line.note)) throw new Error(`a seeded run has no second line: ${JSON.stringify(seeded)}`);
      if (new Set(seeded.map((line) => `${line.name} / ${line.note}`)).size !== seeded.length) throw new Error(`two runs read the same: ${JSON.stringify(seeded)}`);
      const altered = seeded.filter((line) => line.warn);
      if (altered.length !== 1 || !altered[0].href.endsWith("korvath-altered") || !altered[0].note.toLowerCase().includes("altered")) {
        throw new Error(`the altered run is not marked: ${JSON.stringify(seeded)}`);
      }
      const rerun = lines.find((line) => line.href.includes("--r-draft--"));
      if (!rerun?.name.endsWith("· re-run") || rerun.note !== "Re-run from the draft stage") throw new Error(`the re-run reads ${JSON.stringify(rerun)}`);
      where = "the sidebar (same on four loads) and the first page";
    }
    await click("one of this browser's runs", `document.querySelector('section[aria-label="Runs you started"] a')`);
    await until("that run's page", async () => (await js("location.pathname")).includes("--") && (await text()).toLowerCase().includes("sentences kept"));
    await shot(width, "8-my-runs");
    return `${mine.length} of this browser's runs listed in ${where}; opened ${await js("location.pathname")}`;
  });
}

try {
  await send("Page.enable");
  await send("Runtime.enable");
  await journey("desktop", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await journey("phone", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
} finally {
  stopChrome();
}
console.log(`Checked ${BASE} in Chrome\n`);
for (const [width, name, result, detail, ms] of rows) {
  console.log(`${result.padEnd(4)} ${width.padEnd(7)} ${name}\n        ${detail} (${(ms / 1000).toFixed(1)}s)`);
}
process.exit(rows.some((row) => row[2] === "FAIL") ? 1 : 0);
