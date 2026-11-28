import type { WorkflowRun, WorkflowStep } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { buildWeaveCanvas, verificationEvidence } from "./weaveCanvas.logic";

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
