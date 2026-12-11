import assert from "node:assert/strict";
import test from "node:test";
import { setupProgress } from "../dist/tooling-progress.js";
import { bootstrapHosts } from "../dist/tooling-bootstrap.js";

const fakeClock = () => {
  let time = 0;
  const timers = new Set();
  return {
    now: () => time,
    heartbeat: (tick) => { timers.add(tick); return () => timers.delete(tick); },
    advance: (amount) => { time += amount; timers.forEach((tick) => tick()); },
    running: () => timers.size,
  };
};

test("silent review has a heartbeat and the post-review stage stays visible through completion", async () => {
  const clock = fakeClock();
  const lines = [];
  const reporter = setupProgress((line) => lines.push(line), false, clock);
  const read = reporter.observer.run(undefined, "review", async () => {
    clock.advance(5_000);
    clock.advance(5_000);
    return { ok: true, value: { step: { step: "review", status: "ready" }, events: [] } };
  });
  await read;
  const finish = reporter.track("[setup] Finalize setup and write report", async () => {
    clock.advance(5_000);
    return 0;
  }, () => "finished");
  assert.equal(await finish, 0);
  assert.deepEqual(lines.map((line) => line.trim()), [
    "[project] review — running · ETA unavailable · step elapsed 0s · total elapsed 0s",
    "[project] review — still running · ETA unavailable · step elapsed 5s · total elapsed 5s",
    "[project] review — still running · ETA unavailable · step elapsed 10s · total elapsed 10s",
    "[project] review — ready · step elapsed 10s · total elapsed 10s",
    "[setup] Finalize setup and write report — running · ETA unavailable · step elapsed 0s · total elapsed 10s",
    "[setup] Finalize setup and write report — still running · ETA unavailable · step elapsed 5s · total elapsed 15s",
    "[setup] Finalize setup and write report — finished · step elapsed 5s · total elapsed 15s",
  ]);
  assert.equal(clock.running(), 0);
});

test("declares retries and sign-in required without leaking underlying connector messages", async () => {
  const clock = fakeClock();
  const lines = [];
  const reporter = setupProgress((line) => lines.push(line), false, clock);
  const failure = (code) => ({ ok: false, error: { code, message: "untrusted connector detail", recovery: "untrusted recovery detail" } });
  const io = (_host, patience) => ({
    inspect: (step) => async () => step === "tracker" ? failure("azure-desktop-sign-in") : { ok: true, value: { status: "missing" } },
    configure: () => async () => { clock.advance(5_000); return failure(patience === 2 ? "write-denied" : "tool-timeout"); },
  });
  const outcome = await bootstrapHosts(io, true, { hosts: ["codex"], steps: ["cli", "tracker"] }, reporter.observer)();
  assert.equal(outcome.value.project.status, "action-required");
  const rendered = lines.join("");
  assert.match(rendered, /\[project\] cli — retrying attempt 2 with a longer time limit/);
  assert.match(rendered, /\[project\] tracker — running.*if a browser sign-in opens/);
  assert.match(rendered, /\[project\] tracker — sign-in required.*browser/);
  assert.doesNotMatch(rendered, /untrusted/);
  assert.equal(clock.running(), 0);
});

test("unexpected failure reports that it stopped and clears the timer", async () => {
  const clock = fakeClock();
  const lines = [];
  const reporter = setupProgress((line) => lines.push(line), false, clock);
  await assert.rejects(reporter.track("[setup] Finalize", async () => {
    clock.advance(66_000);
    throw new Error("runtime failure");
  }, () => "finished"), /runtime failure/);
  assert.match(lines.at(-1), /stopped unexpectedly.*elapsed 1m 6s/);
  assert.equal(clock.running(), 0);
});


test("a clean first-host measurement produces only a rough estimate for the same step across hosts", async () => {
  const clock = fakeClock();
  const lines = [];
  const reporter = setupProgress((line) => lines.push(line), false, clock);
  const run = (step, duration) => async () => {
    clock.advance(duration);
    return { ok: true, value: { step: { step, status: "ready" }, events: [] } };
  };
  await reporter.observer.run("codex", "skills", run("skills", 7_000));
  await reporter.observer.run("claude", "dependencies", run("dependencies", 1_000));
  await reporter.observer.run("claude", "skills", run("skills", 12_000));
  assert.match(lines.join(""), /\[codex\] skills — running · ETA unavailable/);
  assert.match(lines.join(""), /\[claude\] dependencies — running · ETA unavailable/);
  assert.match(lines.join(""), /\[claude\] skills — running · about 10s remaining, based on codex/);
  assert.match(lines.join(""), /\[claude\] skills — still running · past the rough estimate from codex/);
  assert.equal(clock.running(), 0);
});
