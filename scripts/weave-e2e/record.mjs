import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

// Reads workflow state and the two thread headers from the running T3 server.
// Only select fields from the isolated fixture are published. No provider logs,
// credentials, environment settings, or complete conversation transcripts are read.
const [t3, runId, directory] = process.argv.slice(2);
if (!t3 || !runId || !directory) {
  throw new Error(
    "Usage: node record.mjs <t3-executable-or-node-entry> <run-id> <fixture-directory>",
  );
}
const project = NodePath.resolve(directory);
const runCommand = (program, args) =>
  NodeChildProcess.execFileSync(program, args, {
    cwd: project,
    encoding: "utf8",
    windowsHide: true,
  });
const runCli = [".ts", ".mjs"].includes(NodePath.extname(t3))
  ? (args) => runCommand(process.execPath, [NodePath.resolve(t3), ...args])
  : (args) => runCommand(t3, args);
const cliJson = (...args) => JSON.parse(runCli([...args, "--json"]));
const { run, steps } = cliJson("workflow", "show", runId);
const byName = new Map(steps.map((s) => [s.name, s]));
function step(name) {
  const entry = byName.get(name);
  NodeAssert.equal(entry?.status, "completed", `Expected completed ${name}`);
  return entry;
}
function actor(name) {
  const id = step(name).threadId;
  const { thread } = cliJson("thread", "show", id);
  const { threadId, providerInstanceId, model, runtimeMode, interactionMode } = thread;
  NodeAssert.equal(providerInstanceId, "codex");
  return { threadId, providerInstanceId, model, runtimeMode, interactionMode };
}
const planner = actor("plan");
const worker = actor("worker-1");
NodeAssert.notEqual(planner.threadId, worker.threadId);
NodeAssert.equal(step("worker-2").threadId, worker.threadId);
NodeAssert.equal(step("review-1").threadId, planner.threadId);
NodeAssert.equal(step("review-2").threadId, planner.threadId);
NodeAssert.equal(run.result?.status, "completed");
NodeAssert.equal(run.result.rounds, 2);
NodeAssert.equal(step("plan-integrity").result, true);
NodeAssert.equal(step("review-integrity-1").result, true);
NodeAssert.equal(step("review-integrity-2").result, true);
const red = step("capture-1").result;
const green = step("capture-2").result;
NodeAssert.equal(red.exitCode, 1);
NodeAssert.equal(red.passed, false);
NodeAssert.match(red.output, /# fail 1\b/);
NodeAssert.equal(step("verify-1").result.passed, red.passed);
NodeAssert.equal(step("review-1").result.decision, "revise");
const feedback = step("review-1").result.feedback;
NodeAssert.ok(feedback.trim());
NodeAssert.ok(step("dispatch-2").result.instructions.includes(feedback));
NodeAssert.equal(green.exitCode, 0);
NodeAssert.equal(green.passed, true);
NodeAssert.equal(step("verify-2").result.passed, green.passed);
NodeAssert.match(green.output, /# pass 3\b/);
NodeAssert.match(green.output, /# fail 0\b/);
NodeAssert.equal(step("review-2").result.decision, "accept");
const diff = runCommand("git", [
  "diff",
  "--no-ext-diff",
  "HEAD",
  "--",
  "percent.cjs",
  "percent.test.cjs",
]);
const finalTest = runCommand(process.execPath, ["--test", "--test-reporter=tap"]);
NodeAssert.match(finalTest, /# pass 3\b/);
NodeAssert.match(finalTest, /# fail 0\b/);
const acceptedSteps = [
  "plan",
  "plan-integrity",
  "dispatch-1",
  "worker-1",
  "capture-1",
  "verify-1",
  "review-1",
  "review-integrity-1",
  "dispatch-2",
  "worker-2",
  "capture-2",
  "verify-2",
  "review-2",
  "review-integrity-2",
].map((name) => {
  const { kind, startedAt, endedAt, threadId, result } = step(name);
  if (name.startsWith("verify-")) {
    return {
      name,
      kind,
      startedAt,
      endedAt,
      result: { exitCode: result.exitCode, passed: result.passed },
    };
  }
  return { name, kind, startedAt, endedAt, ...(threadId ? { threadId } : {}), result };
});
const report = {
  workflow: run.workflow,
  version: run.version,
  runId,
  startedAt: run.startedAt,
  endedAt: run.endedAt,
  t3Version: runCli(["--version"]).trim(),
  nodeVersion: process.version,
  planner,
  worker,
  fixture:
    "Two existing tests pass. The first worker turn must add a regression test without fixing the defect.",
  result: run.result,
  steps: acceptedSteps,
  finalWorkingTreeDiff: diff,
  independentlyRepeatedTest: finalTest,
};
const knownPaths = [
  [project, "<fixture>"],
  [NodeOS.homedir(), "<home>"],
];
function redact(_key, value) {
  if (typeof value !== "string") return value;
  for (const [path, label] of knownPaths) {
    value = value
      .replaceAll(path.replaceAll("\\", "\\\\"), label)
      .replaceAll(path, label)
      .replaceAll(path.replaceAll("\\", "/"), label);
  }
  return value;
}
process.stdout.write(JSON.stringify(report, redact, 2) + "\n");
