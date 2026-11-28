import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

// Refuse to overwrite an existing checkout, including one from a previous run.
const [directory, planner = "gpt-6.2-sol", worker = "gpt-6-luna"] = process.argv.slice(2);
if (!directory) throw new Error("Usage: node seed.mjs <new-fixture-directory> [planner] [worker]");
const project = NodePath.resolve(directory);
NodeFS.mkdirSync(project);
NodeFS.writeFileSync(
  NodePath.join(project, "percent.cjs"),
  `exports.clampPercent = (value) => Math.min(100, value);\n`,
);
NodeFS.writeFileSync(
  NodePath.join(project, "percent.test.cjs"),
  `const test = require("node:test");
const assert = require("node:assert/strict");
const { clampPercent } = require("./percent.cjs");

test("values in the percentage range keep their value", () => {
  assert.equal(clampPercent(42), 42);
});

test("values over 100 are capped", () => {
  assert.equal(clampPercent(120), 100);
});
`,
);
function run(program, args) {
  return NodeChildProcess.execFileSync(program, args, {
    cwd: project,
    encoding: "utf8",
    windowsHide: true,
  });
}
run("git", ["init", "-q"]);
run("git", ["add", "percent.cjs", "percent.test.cjs"]);
run("git", [
  "-c",
  "user.name=Weave acceptance fixture",
  "-c",
  "user.email=fixture@example.invalid",
  "-c",
  "commit.gpgsign=false",
  "commit",
  "-qm",
  "Seed the percent range regression fixture",
]);
run(process.execPath, ["--test"]);

const goal = [
  "Deliver one task: clampPercent(-1) must return 0 and the two existing positive tests must still pass.",
  "This is an intentional two-turn red/green TDD acceptance exercise. Keep it ONE task (one task ID).",
  "On the FIRST worker turn, append the real regression assertion to the tracked percent.test.cjs,",
  "run node --test, leave percent.cjs unchanged, and return the observed failing test to the reviewer.",
  "The reviewer must read the verifier output and request a revision naming the actual and expected values.",
  "On the SECOND worker turn, correct percent.cjs, retain the regression test, run node --test,",
  "and return the outcome for final review. All commands must execute in the fixture's project directory.",
  "Do not commit the worker changes. The planner/reviewer should never edit repository files.",
].join(" ");
const payload = {
  project,
  goal,
  planner: { instanceId: "codex", model: planner },
  worker: { instanceId: "codex", model: worker },
  testPreset: "node-test",
  maxRounds: 2,
};
process.stdout.write(JSON.stringify(payload) + "\n");
