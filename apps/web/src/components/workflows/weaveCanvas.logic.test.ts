import type { WorkflowRun, WorkflowStep } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { buildWeaveCanvas, goalCriteriaAt, verificationEvidence } from "./weaveCanvas.logic";

const at = "2026-11-27T03:00:00Z";
const run: WorkflowRun = {
  runId: "r",
  workflow: "weave-collaboration",
  version: 1,
  title: "Fix search",
  status: "running",
  detail: null,
  result: null,
  pauses: 0,
  retired: false,
  resumesAt: null,
  parentRunId: null,
  parentStep: null,
  startedAt: at,
  updatedAt: at,
  endedAt: null,
};
const step = (name: string, result: WorkflowStep["result"]): WorkflowStep => ({
  name,
  result,
  kind: "step",
  status: "completed",
  attempts: 1,
  detail: null,
  threadId: null,
  environmentId: null,
  said: null,
  startedAt: at,
  endedAt: at,
});
const tasks = [
  { id: "parse", title: "Parse", instructions: "Read terms", dependsOn: [] },
  { id: "search", title: "Search", instructions: "Match terms", dependsOn: ["parse"] },
];

describe("collaboration canvas", () => {
  it("keeps the external blocker and the user's answer on the same round", () => {
    const history = [
      step("goal-criteria", { criteria: [] }),
      step("dispatch-2", { taskId: "parse" }),
      step("review-2", {
        decision: "stop",
        externalBlocker: { dependency: "Test server", actionNeeded: "Grant access." },
      }),
    ];
    const ask = { ...step("goal-blocked-2", null), kind: "ask" } as const;
    const waiting = buildWeaveCanvas({ ...run, status: "waiting" }, [
      ...history,
      { ...ask, status: "running", endedAt: null },
    ]);
    expect(waiting.items.find((item) => item.phase === "blocker")).toMatchObject({
      state: "waiting",
      blockerReason: "Test server\nGrant access.",
    });
    expect(waiting.items.find((item) => item.phase === "review")?.state).toBe("blocked");
    const resumed = buildWeaveCanvas(run, [
      ...history,
      { ...ask, result: { choice: "已处理，继续" } },
      step("dispatch-3", { taskId: "parse" }),
    ]);
    expect(resumed.items.find((item) => item.phase === "blocker")?.state).toBe("resumed");
    expect(resumed.edges).toContainEqual({
      from: "review-2",
      to: "goal-blocked-2",
      followup: true,
    });
    expect(resumed.edges).toContainEqual({
      from: "goal-blocked-2",
      to: "dispatch-3",
      followup: true,
    });
    const ended = buildWeaveCanvas({ ...run, status: "stopped", endedAt: at }, [
      ...history,
      { ...ask, result: { choice: "结束本次协作" } },
    ]);
    expect(ended.items.find((item) => item.phase === "blocker")?.state).toBe("stopped");
  });
  it("replays only the goal criteria known at the selected audit", () => {
    const first = { id: "initial", requirement: "Render results" };
    const missed = { id: "new", requirement: "Expose results to screen readers" };
    const history = [
      step("goal-criteria", { criteria: [first] }),
      step("goal-inspect-1", { additions: [{ id: "unconfirmed" }] }),
      step("goal-audit-1", { additions: [missed, first] }),
      step("goal-audit-2", { additions: [{ id: "later" }] }),
    ];
    expect(goalCriteriaAt(history, 0)).toEqual([first]);
    expect(goalCriteriaAt(history, 1)).toEqual([first, missed]);
    const graph = buildWeaveCanvas(run, [step("verify-2", { passed: true, testExecuted: false })]);
    expect(graph.items[0]?.state).toBe("skipped");
  });
  it("keeps an unverified goal open and dispatches a follow-up from the audit", () => {
    const history = [
      step("plan", { tasks }),
      step("goal-criteria", {
        criteria: [{ id: "parse", requirement: "Parse", verification: "Run tests" }],
      }),
      step("dispatch-1", { taskId: "parse" }),
      step("verify-1", { passed: true }),
      step("review-1", { decision: "accept", nextTaskId: "" }),
      step("goal-inspect-1", { decision: "accept", feedback: "Claimed complete." }),
      step("goal-check-1-1", { decision: "revise", feedback: "Needs a matching citation." }),
      step("goal-citations-1-2", { decision: "accept" }),
      step("goal-check-1-2", { decision: "accept" }),
    ];
    const state = (steps: typeof history, record: WorkflowRun = run) =>
      Object.fromEntries(
        buildWeaveCanvas(record, steps).items.map((item) => [item.id, item.state]),
      );
    expect(buildWeaveCanvas(run, history).edges).toContainEqual({
      from: "plan",
      to: "goal-criteria",
      followup: false,
    });
    expect(state(history)).toMatchObject({ "goal-audit-1": "running", "v1:task:parse": "pending" });
    const audit = buildWeaveCanvas(run, history).items.find((item) => item.phase === "audit");
    expect(audit?.step?.name).toBe("goal-check-1-2");
    expect(audit?.agentStep?.name).toBe("goal-citations-1-2");
    expect(state(history, { ...run, endedAt: at, status: "cancelled" })["goal-audit-1"]).toBe(
      "stopped",
    );
    const returned = [
      ...history,
      step("goal-audit-1", { decision: "revise", feedback: "Missing test." }),
      step("dispatch-2", { taskId: "parse" }),
    ];
    expect(state(returned)).toMatchObject({ "goal-audit-1": "revise", "v1:task:parse": "pending" });
    expect(buildWeaveCanvas(run, returned).edges).toContainEqual({
      from: "goal-audit-1",
      to: "dispatch-2",
      followup: true,
    });
    expect(
      state([
        ...returned,
        step("review-2", { decision: "accept", nextTaskId: "" }),
        step("goal-audit-2", { decision: "accept" }),
      ]),
    ).toMatchObject({ "goal-audit-2": "completed", "v1:task:parse": "completed" });
    expect(
      state([
        ...history,
        step("goal-audit-1", {
          decision: "stop",
          feedback: "The staging test needs an account.",
        }),
      ]),
    ).toMatchObject({ "goal-audit-1": "stopped", "v1:task:parse": "pending" });
  });
  it("shows the running verifier and reassembles only that round's evidence in page order", () => {
    const capture = { ...step("capture-2", null), status: "running", endedAt: null } as const;
    const steps = [
      capture,
      step("evidence-2-2", { field: "output", text: "second" }),
      step("evidence-1-1", { field: "output", text: "old" }),
      step("evidence-2-1", { field: "output", text: "first\n" }),
    ];
    expect(buildWeaveCanvas(run, steps).items.find((node) => node.id === "verify-2")?.state).toBe(
      "running",
    );
    expect(verificationEvidence(steps, 2)).toEqual({
      received: 2,
      fields: { output: "first\nsecond" },
    });
  });
  it("connects only real steps, including rejection, retest and acceptance", () => {
    const graph = buildWeaveCanvas(run, [
      step("plan", { tasks }),
      step("dispatch-1", { taskId: "parse" }),
      step("worker-1", {}),
      step("verify-1", { passed: false, exitCode: 1 }),
      step("review-1", { decision: "revise" }),
      step("dispatch-2", { taskId: "parse" }),
      step("worker-2", {}),
      step("verify-2", { passed: true }),
      step("review-2", { decision: "accept" }),
      step("dispatch-3", { taskId: "search" }),
    ]);
    expect(graph.items.find((item) => item.id === "verify-1")?.state).toBe("failed");
    expect(graph.items.find((item) => item.id === "v1:task:parse")?.state).toBe("completed");
    expect(graph.items.find((item) => item.id === "v1:task:search")?.state).toBe("pending");
    expect(graph.items.some((item) => item.id === "worker-3")).toBe(false);
    expect(graph.edges).toContainEqual({
      from: "v1:task:parse",
      to: "v1:task:search",
      followup: false,
    });
    expect(graph.edges).toContainEqual({ from: "review-1", to: "dispatch-2", followup: true });
  });
  it("keeps old task nodes and their attempts when a planner issues a replacement version", () => {
    const graph = buildWeaveCanvas(run, [
      step("plan", { tasks }),
      step("dispatch-1", { taskId: "parse" }),
      step("review-1", { decision: "replan" }),
      step("replan-1", {}),
      step("plan-v2", { tasks }),
      step("dispatch-2", { taskId: "parse" }),
    ]);
    expect(graph.groups.map((group) => [group.version, group.number])).toEqual([
      [1, 1],
      [2, 2],
    ]);
    expect(graph.edges).toContainEqual({ from: "replan-1", to: "plan-v2", followup: true });
    expect(graph.edges).toContainEqual({
      from: "v2:task:parse",
      to: "dispatch-2",
      followup: false,
    });
    expect(new Set(graph.items.map((item) => item.id)).size).toBe(graph.items.length);
  });
});
