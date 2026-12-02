import { snapshotContains } from "./verification.mjs";

export function criteriaProblem(criteria) {
  if (!criteria.length) return "缺少可以逐项核对的验收条件。";
  const seen = new Set();
  for (const item of criteria) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/.test(item.id) || seen.has(item.id)) {
      return "验收条件需要唯一、稳定的标识。";
    }
    if (!item.requirement.trim() || !item.verification.trim())
      return "请写明每项需求及其验收办法。";
    if (item.responseOnly && (item.requiresTest || item.verificationKind))
      return "答复要求与需要独立测试的功能要求应分别列为验收项。";
    if (item.requiresTest && item.verificationKind === "change-scope")
      return "变更范围与需要独立测试的功能要求应分别列为验收项。";
    seen.add(item.id);
  }
  return null;
}

export function verificationFacts(evidence) {
  const lines = evidence.output
    .split(/\r?\n/)
    .filter(
      (line) =>
        /^# (?:tests|suites|pass|fail|cancelled|skipped|todo) \d+$/.test(line) ||
        /^(?:Tests?:\s+\d|Test Suites:\s+\d|test result: (?:ok|FAILED)\.|[= ]*\d+ passed\b|Passed!\s+-|Failed!\s+-)/i.test(
          line,
        ),
    );
  const complete =
    Array.isArray(evidence.changes) &&
    !evidence.changes.some((line) => line.includes("… [output truncated] …"));
  return {
    testSummary:
      evidence.testExecuted && evidence.passed
        ? [`command: ${evidence.command}`, `exitCode: ${evidence.exitCode}`, ...lines].join("\n")
        : "",
    changeScope: complete ? evidence.changes.join("\n") || "(no changed files)" : "",
  };
}

function matchesTest(output, quote) {
  // Evaluate the complete output line. A quotation may omit a trailing TAP skip directive.
  const generic =
    /^(?:\s*|\d+|ok(?:\s+\d+)?|pass(?:ed)?|tests?|#\s*(?:pass|fail|tests|suites|skipped|duration_ms)\b.*)$/i;
  const skipped =
    /#\s*(?:SKIP|TODO)\b|^\s*(?:---\s+SKIP:|SKIPPED\b|not ok\s+\d+\b)|\b(?:SKIPPED|XFAIL)\s*(?:\[.*\])?\s*$/i;
  if (quote.includes("\0") || quote.split("\n").every((line) => generic.test(line.trim())))
    return false;
  const observed = output
    .split(/\r?\n/)
    .map((line) => (skipped.test(line) || generic.test(line.trim()) ? "\0" : line));
  return observed.join("\n").includes(quote);
}

async function matchesEvidence(project, evidence, criterion, check, workerSummary, signal) {
  const quote = check.quote.replace(/\r\n/g, "\n");
  if (!check.note.trim() || !quote.trim()) return false;
  if (check.source === "verification") {
    const facts = verificationFacts(evidence);
    if (criterion.responseOnly) return false;
    if (criterion.verificationKind === "change-scope")
      return !criterion.requiresTest && quote === facts.changeScope;
    return (
      criterion.verificationKind === "test-summary" &&
      Boolean(facts.testSummary) &&
      ("\n" + facts.testSummary + "\n").includes("\n" + quote + "\n")
    );
  }
  if (criterion.requiresTest && check.source !== "test") return false;
  if (criterion.responseOnly) {
    return check.source === "report" && workerSummary.replace(/\r\n/g, "\n").includes(quote);
  }
  if ((quote.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 3) return false;
  switch (check.source) {
    case "test":
      return (
        evidence.testExecuted === true && evidence.passed && matchesTest(evidence.output, quote)
      );
    case "diff":
      return (
        evidence.diff.replace(/\r\n/g, "\n").includes(quote) &&
        evidence.diff
          .split(/\r?\n/)
          .some(
            (line) =>
              /^[+-](?![-+])/.test(line) &&
              (line.includes(quote) || (quote.includes(line) && line.slice(1).trim().length >= 3)),
          )
      );
    case "file":
      return snapshotContains(project, evidence.workspaceTree, check.path, quote, signal);
    default:
      return false;
  }
}

function citationGuidance(criterion, check) {
  if (criterion.responseOnly) return "使用 report，逐字引用本轮执行回复 summary 中符合要求的文字。";
  if (criterion.verificationKind === "test-summary")
    return "使用 verification，逐行引用 verificationFacts.testSummary 中的统计或退出码。";
  if (criterion.verificationKind === "change-scope")
    return "使用 verification，原样引用 verificationFacts.changeScope 的完整文件清单。";
  if (criterion.requiresTest || check.source === "test")
    return "使用 test，引用真实运行且通过的具体用例结果；只写通过总数或跳过用例不能证明该行为。";
  if (check.source === "diff")
    return "diff 需要引用实际增删的代码行；未变的上下文请用 file 并提供项目相对路径与快照原文。";
  return "使用 file 核对普通项目文件的相对路径和实际原文，或引用相应测试或实际代码差异。";
}

// A planner evaluates meaning; the host verifies identity, coverage and the origin of each citation.
export async function auditGoal(project, criteria, claim, evidence, workerSummary = "", signal) {
  const checks = [];
  const problems = [];
  const badCitations = [];
  const invalid = criteriaProblem(criteria);
  if (invalid) problems.push(invalid);
  const ids = new Set(criteria.map((item) => item.id));
  let additions = claim.additions;
  if (additions.length && criteriaProblem([...criteria, ...additions])) {
    problems.push("新增验收项的标识或说明无效。请核对用户原始需求并补齐遗漏。");
    additions = [];
  }
  if (additions.length) problems.push("原始需求还有新发现的验收项，需补充核验。");
  if (claim.checks.some((item) => !ids.has(item.id))) {
    problems.push("复核引用了清单外的标识。请按清单逐项核对。");
  }
  const absent = [];
  for (const criterion of criteria) {
    const found = claim.checks.filter((item) => item.id === criterion.id);
    if (found.length !== 1) {
      absent.push(criterion.id);
      continue;
    }
    const [check] = found;
    if (
      check.status === "met" &&
      !(await matchesEvidence(project, evidence, criterion, check, workerSummary, signal))
    ) {
      badCitations.push(criterion.id);
      checks.push({
        ...check,
        status: "missing",
        note: citationGuidance(criterion, check),
      });
    } else if (!check.note.trim()) {
      checks.push({ ...check, status: "missing", note: "请说明缺口及所需行动。" });
    } else {
      checks.push(check);
    }
  }
  if (absent.length) problems.push("缺少唯一核验结论的验收项：" + absent.join("、").slice(0, 600));
  if (!evidence.passed || !evidence.workspaceTree) problems.push("本轮独立核验未通过。");
  if (!claim.feedback.trim()) problems.push("请提供具体的验收意见或下一步行动。");
  const missing = checks.filter((item) => item.status !== "met");
  const blocked = missing.some((item) => item.status === "blocked" && item.note.trim());
  const decision =
    claim.decision === "stop" && blocked
      ? "stop"
      : claim.decision === "accept" && !missing.length && !problems.length
        ? "accept"
        : "revise";
  const reportedGap = claim.checks.some(
    (item) => ids.has(item.id) && item.status !== "met" && item.note.trim(),
  );
  const retryCitations =
    decision === "revise" &&
    evidence.passed &&
    Boolean(evidence.workspaceTree) &&
    !reportedGap &&
    !additions.length;
  if (badCitations.length)
    problems.unshift("未能核实的引用：" + badCitations.join("、").slice(0, 600));
  return {
    decision,
    retryCitations,
    feedback: [
      ...(decision === "revise" && claim.decision === "accept" ? ["宿主验收尚未通过。"] : []),
      ...problems,
      ...(decision === "revise" && claim.decision === "accept" ? [] : [claim.feedback.trim()]),
    ]
      .filter(Boolean)
      .join("\n"),
    checks,
    additions,
  };
}
