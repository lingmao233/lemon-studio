import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";
import * as NodeUtil from "node:util";
import { planProblem, readyTasks, replacementProblem } from "../lib/plan.mjs";
import { captureBaseline, presentEvidence, releaseBaseline, verify } from "../lib/verification.mjs";

const exec = NodeUtil.promisify(NodeChildProcess.execFile);

async function fixture(t) {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "weave-tests-"));
  t.after(() => NodeFSP.rm(dir, { recursive: true, force: true }));
  const git = async (...args) => (await exec("git", args, { cwd: dir })).stdout.trim();
  await git("init", "--quiet");
  return { dir, git };
}

NodeTest.test(
  "dependencies require completed predecessors, and malformed plans cannot dispatch",
  () => {
    const task = (id, dependsOn) => ({ id, dependsOn, title: id, instructions: "implement it" });
    const a = task("first", []);
    const b = task("second", ["first"]);
    NodeAssert.equal(planProblem([b, a]), null);
    NodeAssert.deepEqual(readyTasks([b, a], []), [a]);
    NodeAssert.deepEqual(readyTasks([b, a], ["first"]), [b]);
    NodeAssert.ok(planProblem([b]));
    NodeAssert.ok(planProblem([a, a]));
    NodeAssert.ok(planProblem([b, task("first", ["second"])]));
    NodeAssert.ok(
      replacementProblem([a, b], [task("first", []), task("other", ["missing"])], ["first"]),
    );
    NodeAssert.ok(replacementProblem([a, b], [task("other", [])], ["first"]));
    NodeAssert.ok(replacementProblem([a, b], [{ ...a, title: "changed" }, b], ["first"]));
    NodeAssert.equal(replacementProblem([a, b], [a, task("new", ["first"])], ["first"]), null);
  },
);

NodeTest.test(
  "large real verifier output can be browsed as sized records and reassembled exactly",
  () => {
    const report = {
      command: "node --test",
      passed: true,
      exitCode: 0,
      timedOut: false,
      diff: 'patch: 😀"\n\t'.repeat(3_000),
      output: "\u0000".repeat(10_000),
      changes: ["one.txt", "two.txt"],
    };
    const { preview, pages } = presentEvidence(report);
    NodeAssert.ok(JSON.stringify(preview).length < 8_000);
    NodeAssert.equal(preview.pages, pages.length);
    for (const page of pages) NodeAssert.ok(JSON.stringify(page).length < 8_000);
    for (const field of ["diff", "output", "changes"]) {
      NodeAssert.equal(
        pages
          .filter((p) => p.field === field)
          .map((p) => p.text)
          .join(""),
        field === "changes" ? report.changes.join("\n") : report[field],
      );
    }
  },
);

NodeTest.test(
  "native verification preserves pre-existing edits and the user index, includes untracked files and actual failing output",
  async (t) => {
    const { dir, git } = await fixture(t);
    const source = NodePath.join(dir, "value.mjs");
    await NodeFSP.writeFile(source, "export default 1;\n");
    await git("add", "value.mjs");
    await git(
      "-c",
      "user.email=fixture@localhost",
      "-c",
      "user.name=Fixture",
      "commit",
      "-qm",
      "fixture",
    );
    await NodeFSP.writeFile(source, "export default 8;\n");
    await git("add", "value.mjs");
    await NodeFSP.writeFile(source, "export default 9;\n");
    await NodeFSP.writeFile(NodePath.join(dir, "prior.txt"), "pre-existing untracked file");
    await NodeFSP.mkdir(NodePath.join(dir, "test"));
    await NodeFSP.writeFile(
      NodePath.join(dir, "test", "value.test.mjs"),
      [
        "import assert from 'node:assert/strict';",
        "import test from 'node:test';",
        "import value from '../value.mjs';",
        "test('value', () => assert.equal(value, 11));",
      ].join("\n"),
    );
    const indexBefore = await NodeFSP.readFile(NodePath.join(dir, ".git", "index"));
    const base = await captureBaseline(dir, "run-A");
    await NodeFSP.writeFile(source, "export default 10;\n");
    await NodeFSP.writeFile(NodePath.join(dir, "new.txt"), "new source\n");
    NodeAssert.equal(await captureBaseline(dir, "run-A"), base);
    const failed = await verify(dir, base, "node-test");
    NodeAssert.equal(failed.passed, false);
    NodeAssert.equal(failed.exitCode, 1);
    NodeAssert.match(failed.output, /not ok/);
    NodeAssert.match(failed.diff, /-export default 9;/);
    NodeAssert.match(failed.diff, /\+export default 10;/);
    NodeAssert.match(failed.diff, /new source/);
    NodeAssert.doesNotMatch(failed.diff, /prior\.txt/);
    await NodeFSP.writeFile(source, "export default 11;\n");
    const fixed = await verify(dir, base, "node-test");
    NodeAssert.equal(fixed.exitCode, 0);
    NodeAssert.equal(fixed.passed, true);
    NodeAssert.ok(fixed.changes.some((line) => line.includes("value.mjs")));
    NodeAssert.deepEqual(await NodeFSP.readFile(NodePath.join(dir, ".git", "index")), indexBefore);
    await releaseBaseline(dir, "run-A");
    NodeAssert.equal(await git("for-each-ref", "refs/weave-studio"), "");
  },
);

NodeTest.test(
  "unborn repository with no discovered tests cannot pass, and candidate commands are never executed",
  async (t) => {
    const { dir } = await fixture(t);
    const base = await captureBaseline(dir, "empty");
    const result = await verify(dir, base, "node-test");
    NodeAssert.equal(result.exitCode, 0);
    NodeAssert.equal(result.passed, false);
    NodeAssert.match(result.output, /No passing tests were reported/);
    await NodeAssert.rejects(verify(dir, base, "node --eval anything"), /Invalid verification/);
  },
);
