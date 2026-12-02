import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";
import * as NodeUtil from "node:util";
import { auditGoal, criteriaProblem } from "../lib/goal.mjs";
import { snapshot, snapshotContains, verify } from "../lib/verification.mjs";

const criterion = {
  id: "negative",
  requirement: "负数归零",
  verification: "验证负数输入",
  requiresTest: true,
};
const testLine = "ok 3 - negative percentage returns zero";
const evidence = {
  testExecuted: true,
  passed: true,
  workspaceTree: "valid",
  output: testLine + "\n# pass 3",
  diff: "+return Math.max(0, input);",
};
const testCheck = {
  id: "negative",
  status: "met",
  source: "test",
  path: "",
  quote: testLine,
  note: "负数输入的独立用例通过。",
};
const inspect = (checks, additions = []) => ({
  decision: "accept",
  feedback: "验收所有要求。",
  checks,
  additions,
});
const audit = (claim, suite = evidence, criteria = [criterion]) =>
  auditGoal(".", criteria, claim, suite);

NodeTest.test(
  "feedback language is verified against the current reply and cannot stand in for project evidence",
  async () => {
    const reply = {
      ...criterion,
      requiresTest: false,
      responseOnly: true,
      requirement: "请用中文反馈",
    };
    const summary = "已保留现有测试，三项均通过。";
    const check = { ...testCheck, source: "report", quote: "已保留现有测试" };
    const verifyReply = (item, candidate, text) =>
      auditGoal(".", [item], inspect([candidate]), evidence, text);
    NodeAssert.equal((await verifyReply(reply, check, summary)).decision, "accept");
    NodeAssert.equal((await verifyReply(reply, check, "Another report")).decision, "revise");
    NodeAssert.equal(
      (await verifyReply({ ...criterion, requiresTest: false }, check, summary)).decision,
      "revise",
    );
    NodeAssert.equal((await verifyReply(criterion, check, summary)).decision, "revise");
    NodeAssert.equal(
      (await verifyReply({ ...reply, requiresTest: true }, check, summary)).decision,
      "revise",
    );
    NodeAssert.equal(
      (await verifyReply(reply, { ...check, source: "diff", quote: evidence.diff }, summary))
        .decision,
      "revise",
    );
  },
);

NodeTest.test(
  "recorded test totals and complete change scope are scoped to the matching type of requirement",
  async () => {
    const saved = JSON.parse(
      await NodeFSP.readFile(
        new URL("../../scripts/weave-e2e/acceptance.windows-zh.json", import.meta.url),
        "utf8",
      ),
    );
    const observed = {
      ...saved.steps.find((item) => item.name === "capture-2").result,
      testExecuted: true,
    };
    const totals = { ...criterion, verificationKind: "test-summary" };
    const count = {
      ...testCheck,
      source: "verification",
      quote: "# tests 3\n# suites 0\n# pass 3\n# fail 0",
    };
    NodeAssert.equal((await audit(inspect([count]), observed, [totals])).decision, "accept");
    NodeAssert.equal((await audit(inspect([count]), observed, [criterion])).decision, "revise");
    NodeAssert.equal(
      (await audit(inspect([count]), { ...observed, testExecuted: false }, [totals])).decision,
      "revise",
    );
    const subset = { ...criterion, verificationKind: "change-scope", requiresTest: false };
    const scope = {
      ...testCheck,
      source: "verification",
      quote: "M\tpercent.cjs\nM\tpercent.test.cjs",
    };
    NodeAssert.equal((await audit(inspect([scope]), observed, [subset])).decision, "accept");
    NodeAssert.equal(
      (await audit(inspect([{ ...scope, quote: "M\tpercent.test.cjs" }]), observed, [subset]))
        .decision,
      "revise",
    );
    const wrong = await audit(
      inspect([{ ...scope, source: "diff", quote: "+++ b/percent.test.cjs" }]),
      observed,
      [subset],
    );
    NodeAssert.equal(wrong.retryCitations, true);
    NodeAssert.match(wrong.checks[0].note, /changeScope/);
    NodeAssert.doesNotMatch(wrong.feedback, /验收所有要求/);
    NodeAssert.equal(
      (
        await audit(
          inspect([{ ...testCheck, status: "missing", note: "缺少负数测试" }]),
          observed,
          [criterion],
        )
      ).retryCitations,
      false,
    );
  },
);

NodeTest.test(
  "completion requires one grounded verdict for every original and newly discovered requirement",
  async () => {
    NodeAssert.equal((await audit(inspect([testCheck]))).decision, "accept");
    for (const checks of [
      [],
      [testCheck, testCheck],
      [{ ...testCheck, id: "other" }],
      [{ ...testCheck, note: "" }],
      [{ ...testCheck, quote: "" }],
      [{ ...testCheck, quote: "ok 4 - missing case" }],
      [{ ...testCheck, quote: "# pass 3" }],
      [{ ...testCheck, status: "missing" }],
    ]) {
      NodeAssert.equal((await audit(inspect(checks))).decision, "revise");
    }
    NodeAssert.equal(
      (await audit(inspect([testCheck]), { ...evidence, passed: false })).decision,
      "revise",
    );
    const extra = { ...criterion, id: "upper", requirement: "数值不超过100" };
    const gap = await audit(inspect([testCheck], [extra]));
    NodeAssert.equal(gap.decision, "revise");
    NodeAssert.deepEqual(gap.additions, [extra]);
    NodeAssert.equal(
      (await audit(inspect([testCheck]), evidence, [criterion, ...gap.additions])).decision,
      "revise",
    );
    NodeAssert.deepEqual((await audit(inspect([testCheck], [criterion]))).additions, []);
    NodeAssert.ok(criteriaProblem([{ ...criterion, verification: " " }]));
  },
);

NodeTest.test(
  "skipped verification allows inspected implementation evidence but never attests a required test",
  async () => {
    const suite = { ...evidence, testExecuted: false };
    NodeAssert.equal((await audit(inspect([testCheck]), suite)).decision, "revise");
    for (const marker of ["# SKIP unsupported", "# TODO", "SKIPPED [ 93%]"]) {
      const mixed = { ...evidence, output: "ok 1 - another test\n" + testLine + " " + marker };
      NodeAssert.equal((await audit(inspect([testCheck]), mixed)).decision, "revise");
    }
    const change = { ...testCheck, source: "diff", quote: "return Math.max(0, input);" };
    NodeAssert.equal((await audit(inspect([change]), suite)).decision, "revise");
    NodeAssert.equal(
      (await audit(inspect([change]), suite, [{ ...criterion, requiresTest: false }])).decision,
      "accept",
    );
    NodeAssert.equal(
      (await audit({ ...inspect([testCheck]), decision: "stop" })).decision,
      "revise",
    );
    const unavailable = {
      ...testCheck,
      status: "blocked",
      source: "none",
      quote: "",
      note: "需要用户提供目标机账号以验证登录。",
    };
    NodeAssert.equal(
      (await audit({ ...inspect([unavailable]), decision: "stop" })).decision,
      "stop",
    );
  },
);

NodeTest.test(
  "source citations use ordinary files from the recorded Git tree within the project",
  async (t) => {
    const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "weave-goal-"));
    t.after(() => NodeFSP.rm(root, { recursive: true, force: true }));
    const project = NodePath.join(root, "project");
    await NodeFSP.mkdir(project);
    const git = (...args) =>
      NodeUtil.promisify(NodeChildProcess.execFile)("git", args, { cwd: root });
    await git("init", "--quiet");
    const text = "export const clamp = (n) => Math.max(0, n);";
    await NodeFSP.writeFile(NodePath.join(project, "math.js"), text);
    await NodeFSP.writeFile(NodePath.join(root, "outside"), "private material");
    await git("add", ".");
    // A Git symlink entry works even on Windows hosts without symlink privileges.
    const pointer = (await git("hash-object", "-w", "outside")).stdout.trim();
    await git("update-index", "--add", "--cacheinfo", "120000," + pointer + ",project/link");
    const tree = (await git("write-tree")).stdout.trim();
    await NodeFSP.writeFile(NodePath.join(project, "math.js"), "later, different content");
    NodeAssert.equal(await snapshotContains(project, tree, "math.js", text), true);
    for (const invalid of [
      "link",
      "../outside",
      ".git/config",
      "/outside",
      "math.js:bad",
      "*.js",
    ]) {
      NodeAssert.equal(await snapshotContains(project, tree, invalid, "private material"), false);
    }
    const base = await snapshot(project);
    for (const preset of ["none", "auto"]) {
      const result = await verify(project, base, preset);
      NodeAssert.equal(result.testExecuted, false);
      NodeAssert.equal(result.passed, true);
    }
  },
);
