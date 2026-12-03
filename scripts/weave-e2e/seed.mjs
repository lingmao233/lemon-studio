import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

// Refuse to overwrite an existing checkout, including one from a previous run.
const [directory, planner = "gpt-6.2-sol", worker = "gpt-6-luna", agentBackend = "acpx"] =
  process.argv.slice(2);
if (!directory || !["acpx", "native"].includes(agentBackend))
  throw new Error("Usage: node seed.mjs <new-fixture-directory> [planner] [worker] [acpx|native]");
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
  "请用同一项任务分两轮验证 clampPercent(-1) 返回 0，保留已有的两项测试。",
  "规划模型的第一条派工只要求添加断言、跑出失败并结束本轮。执行模型只改已跟踪的 percent.test.cjs，第一轮必须保留原有 percent.cjs。",
  "在项目目录运行 node --test 后，立即提交真实的失败报告并结束这次调用，等待规划模型下一条派工；不得在同一次调用里自行模拟复核或修复。规划模型应核对独立测试的实际值和期望值，再派回修复。",
  "收到规划模型实际发来的第二条派工后，才修复 percent.cjs，保留新增回归用例，再次运行 node --test 并交回验收。",
  "规划模型只读检查，两轮改动均保留在工作目录中，不提交。用简体中文撰写方案、执行报告和验收意见。",
].join("\n");
const payload = {
  project,
  agentBackend,
  goal,
  planner: { instanceId: "codex", model: planner },
  worker: { instanceId: "codex", model: worker },
  testPreset: "node-test",
  maxRounds: 2,
};
process.stdout.write(JSON.stringify(payload) + "\n");
