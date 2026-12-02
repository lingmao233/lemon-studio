import type { WorkflowRun, WorkflowStep } from "@t3tools/contracts";

export const WEAVE_WORKFLOW = "weave-collaboration";

export const TEST_PRESETS = {
  auto: "自动识别项目测试（推荐，无需手动选择）",
  none: "无需运行测试（仅由模型复核）",
  "node-test-web": "前端模块测试（仅 Web，快速）",
  "node-test-apps": "应用模块测试（Web 与服务端）",
  "node-test": "Node 全量内置测试",
  "npm-test": "npm 项目测试",
  "bun-test": "Bun 项目测试",
  pytest: "Python 项目测试（pytest）",
  "cargo-test": "Rust 项目测试（Cargo）",
  "go-test": "Go 项目测试",
  "dotnet-test": ".NET 项目测试",
} as const;

export type WeavePhase =
  | "plan"
  | "criteria"
  | "task"
  | "dispatch"
  | "worker"
  | "verify"
  | "review"
  | "replan"
  | "audit"
  | "blocker";
export type WeaveState =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "revise"
  | "stopped"
  | "blocked"
  | "waiting"
  | "resumed"
  | "skipped";
export interface WeaveItem {
  id: string;
  phase: WeavePhase;
  state: WeaveState;
  title: string;
  round: number;
  version?: number;
  x: number;
  y: number;
  step?: WorkflowStep;
  agentStep?: WorkflowStep;
  auditVerified?: boolean;
  blockerReason?: string;
  task?: WeaveTask;
}
interface WeaveTask {
  id: string;
  title: string;
  instructions: string;
  dependsOn: string[];
}

export function resultFields(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value));
}

export const textField = (value: unknown) => (typeof value === "string" ? value : "");
export const listField = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/** The checklist as it existed at this point in the run, including requirements uncovered later. */
export function goalCriteriaAt(steps: readonly WorkflowStep[], round: number) {
  const criteria = new Map<string, Record<string, unknown>>();
  for (const step of steps) {
    if (step.status !== "completed") continue;
    const match = /^goal-audit-(\d+)$/.exec(step.name);
    const initial = step.name === "goal-criteria";
    if (!initial && (!match || Number(match[1]) > round)) continue;
    const rows = resultFields(step.result)[initial ? "criteria" : "additions"];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const criterion = resultFields(row);
      const id = textField(criterion.id);
      if (id && !criteria.has(id)) criteria.set(id, criterion);
    }
  }
  return [...criteria.values()];
}

export function verificationEvidence(steps: readonly WorkflowStep[], round: number) {
  const parts = steps
    .flatMap((step) => {
      const match = /^evidence-(\d+)-(\d+)$/.exec(step.name);
      if (!match || Number(match[1]) !== round || step.status !== "completed") return [];
      const { field, text } = resultFields(step.result);
      if (
        (field !== "output" && field !== "changes" && field !== "diff") ||
        typeof text !== "string"
      )
        return [];
      return [{ field, text, page: Number(match[2]) } as const];
    })
    .sort((left, right) => left.page - right.page);
  const fields: Partial<Record<"output" | "changes" | "diff", string>> = {};
  for (const part of parts) fields[part.field] = (fields[part.field] ?? "") + part.text;
  return { fields, received: parts.length };
}

function stepsState(run: WorkflowRun, step: WorkflowStep): WeaveState {
  if (step.status === "running" && run.endedAt !== null) return "stopped";
  const outcome = resultFields(step.result);
  if (step.status === "completed" && outcome.passed === false) return "failed";
  if (step.status === "completed" && outcome.testExecuted === false) return "skipped";
  if (
    step.status === "completed" &&
    (outcome.decision === "revise" || outcome.decision === "replan")
  )
    return "revise";
  if (step.status === "completed" && outcome.decision === "stop") return "stopped";
  return step.status;
}

function readTasks(step: WorkflowStep | undefined): WeaveTask[] {
  const { tasks } = resultFields(step?.result);
  if (!Array.isArray(tasks)) return [];
  const seen = new Set<string>();
  return tasks.flatMap((raw): WeaveTask[] => {
    const task = resultFields(raw);
    const id = textField(task.id);
    if (!id || seen.has(id)) return [];
    seen.add(id);
    return [
      {
        id,
        title: textField(task.title) || id,
        instructions: textField(task.instructions),
        dependsOn: listField(task.dependsOn),
      },
    ];
  });
}

type RoundStep =
  | "dispatch"
  | "worker"
  | "verify"
  | "review"
  | "replan"
  | "goal-inspect"
  | "goal-blocked"
  | "goal-audit";

function buildVersion(
  run: WorkflowRun,
  steps: readonly WorkflowStep[],
  version: number,
  goalMode: boolean,
) {
  const items: WeaveItem[] = [];
  const edges: { from: string; to: string; followup: boolean }[] = [];
  const link = (from: string, to: string, followup = false) => edges.push({ from, to, followup });
  const plan = steps.find((step) => step.name === (version === 1 ? "plan" : "plan-v" + version));
  const planId = plan?.name ?? "";
  const criteria = steps.find((step) => step.name === "goal-criteria");
  const taskNodeId = (id: string) => "v" + version + ":task:" + id;
  const tasks = readTasks(plan);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const depths = new Map<string, number>();
  function depth(id: string, path: Set<string>): number {
    const cached = depths.get(id);
    if (cached !== undefined) return cached;
    const task = taskById.get(id);
    if (!task || path.has(id)) return 0;
    const parents = task.dependsOn.filter((dependency) => taskById.has(dependency));
    const result =
      parents.length === 0
        ? 0
        : 1 + Math.max(...parents.map((parent) => depth(parent, new Set([...path, id]))));
    depths.set(id, result);
    return result;
  }
  const rounds = new Map<number, Partial<Record<RoundStep | "auditActivity", WorkflowStep>>>();
  for (const step of steps) {
    const match =
      /^(?:(dispatch|worker|verify|review|capture|replan|goal-inspect|goal-audit|goal-blocked)-(\d+)|(goal-citations|goal-check)-(\d+)-\d+)$/.exec(
        step.name,
      );
    if (!match) continue;
    const index = Number(match[2] ?? match[4]);
    const round = rounds.get(index) ?? {};
    const phase = match[1] ?? match[3];
    if (phase === "goal-check" || phase === "goal-citations" || phase === "goal-inspect") {
      round.auditActivity = step;
      if (phase !== "goal-check") round["goal-inspect"] = step;
    } else if (phase === "capture") round.verify ??= step;
    else round[phase as RoundStep] = step;
    rounds.set(index, round);
  }
  const attempts = [...rounds].sort(([left], [right]) => left - right);
  const completed = new Set(
    attempts.flatMap(([, round]) => {
      const review = resultFields(round.review?.result);
      if (review.decision !== "accept" || resultFields(round.verify?.result).passed === false)
        return [];
      // In goal mode the final task can be sent back after its task-level review passes.
      if (
        goalMode &&
        !review.nextTaskId &&
        resultFields(round["goal-audit"]?.result).decision !== "accept"
      )
        return [];
      return [textField(resultFields(round.dispatch?.result).taskId)];
    }),
  );
  const firstLane = new Map<string, number>();
  for (let index = 0; index < attempts.length; index++) {
    const id = textField(resultFields(attempts[index]?.[1].dispatch?.result).taskId);
    if (id && !firstLane.has(id)) firstLane.set(id, index);
  }
  let nextLane = attempts.length;
  const planY = 80;
  if (criteria) {
    items.push({
      id: criteria.name,
      phase: "criteria",
      state: stepsState(run, criteria),
      step: criteria,
      title: "",
      x: 0,
      y: planY,
      round: 0,
      version,
    });
    if (plan) link(planId, criteria.name);
  }
  if (plan)
    items.push({
      id: planId,
      phase: "plan",
      state: stepsState(run, plan),
      step: plan,
      title: "",
      x: criteria ? -226 : 0,
      y: planY,
      round: 0,
      version,
    });
  let furthestTaskX = 0;
  for (const task of tasks) {
    const x = 226 * (1 + depth(task.id, new Set()));
    furthestTaskX = Math.max(furthestTaskX, x);
    const y = planY + 156 * (firstLane.get(task.id) ?? nextLane++);
    const parents = task.dependsOn.filter((id) => taskById.has(id));
    const taskNode = taskNodeId(task.id);
    items.push({
      id: taskNode,
      phase: "task",
      title: task.title,
      task,
      x,
      y,
      round: 0,
      version,
      state: completed.has(task.id) ? "completed" : "pending",
    });
    const origin = criteria?.name ?? planId;
    if (parents.length === 0 && origin) link(origin, taskNode);
    for (const parent of parents) link(taskNodeId(parent), taskNode);
  }
  const startX = furthestTaskX + 252;
  let previousReview: string | null = null;
  const groups = attempts.map(([number, round], index) => {
    const dispatch = resultFields(round.dispatch?.result);
    const taskId = textField(dispatch.taskId);
    const title = textField(dispatch.title) || taskId;
    const y = planY + 156 * index;
    let previous: string | null = null;
    for (const [column, phase] of (["dispatch", "worker", "verify", "review"] as const).entries()) {
      const step = round[phase];
      if (!step) continue;
      const id = phase + "-" + number;
      const outcome = resultFields(step.result);
      const blocker = resultFields(outcome.externalBlocker);
      const invalidStop =
        goalMode &&
        phase === "review" &&
        outcome.decision === "stop" &&
        (!textField(blocker.dependency).trim() || !textField(blocker.actionNeeded).trim());
      items.push({
        id,
        phase,
        state:
          phase === "review" && outcome.decision === "stop" && round["goal-blocked"]
            ? "blocked"
            : invalidStop
              ? "revise"
              : stepsState(run, step),
        title,
        round: number,
        version,
        step,
        x: startX + column * 214,
        y,
      });
      if (previous) link(previous, id);
      else {
        if (taskById.has(taskId)) link(taskNodeId(taskId), id);
        else if (!previousReview && (criteria || plan)) link(criteria?.name ?? planId, id);
        if (previousReview) link(previousReview, id, true);
      }
      previous = id;
    }
    previousReview = round.review?.name ?? null;
    const replanned = round.replan;
    if (replanned) {
      items.push({
        id: replanned.name,
        phase: "replan",
        title,
        round: number,
        version,
        state: stepsState(run, replanned),
        step: replanned,
        x: startX + 4 * 214,
        y,
      });
      if (previous) link(previous, replanned.name, true);
      previousReview = replanned.name;
    }
    const inspect = round["goal-inspect"];
    const audit = round["goal-audit"];
    const auditStep = audit ?? round.auditActivity;
    if (auditStep) {
      const id = "goal-audit-" + number;
      const checked =
        audit?.status === "completed" &&
        ["accept", "revise", "stop"].includes(textField(resultFields(audit.result).decision));
      // The evidence also has to belong to the unchanged workspace snapshot.
      const state =
        auditStep.status !== "completed" || checked
          ? stepsState(run, auditStep)
          : run.endedAt
            ? "stopped"
            : "running";
      items.push({
        id,
        phase: "audit",
        title,
        round: number,
        version,
        state: state === "stopped" && round["goal-blocked"] ? "blocked" : state,
        step: auditStep,
        ...(inspect ? { agentStep: inspect } : {}),
        auditVerified: checked,
        x: startX + (replanned ? 5 : 4) * 214,
        y,
      });
      if (previousReview) link(previousReview, id);
      previousReview = id;
    }
    const blocked = round["goal-blocked"];
    const usedColumns = 4 + Number(Boolean(replanned)) + Number(Boolean(auditStep));
    if (blocked) {
      const answer = textField(resultFields(blocked.result).choice);
      const review = resultFields(round.review?.result);
      const dependency = resultFields(review.externalBlocker);
      const reason =
        textField(resultFields(audit?.result).feedback) ||
        [
          textField(review.feedback),
          textField(dependency.dependency),
          textField(dependency.actionNeeded),
        ]
          .filter(Boolean)
          .join("\n");
      const state =
        blocked.status === "failed"
          ? "failed"
          : answer === "已处理，继续"
            ? "resumed"
            : answer || run.endedAt
              ? "stopped"
              : "waiting";
      items.push({
        id: blocked.name,
        phase: "blocker",
        state,
        title: answer || title,
        round: number,
        version,
        step: blocked,
        blockerReason: reason,
        x: startX + usedColumns * 214,
        y,
      });
      if (previousReview) link(previousReview, blocked.name, true);
      previousReview = blocked.name;
    }
    return {
      number,
      title,
      version,
      columns: usedColumns + Number(Boolean(blocked)),
      x: startX - 15,
      y: y - 42,
    };
  });
  return { items, edges, groups };
}

export function buildWeaveCanvas(run: WorkflowRun, steps: readonly WorkflowStep[]) {
  const versions: { version: number; steps: WorkflowStep[] }[] = [{ version: 1, steps: [] }];
  let current = versions[0]!;
  for (const step of steps) {
    const marker = /^plan-v(\d+)$/.exec(step.name);
    if (marker && Number(marker[1]) > current.version) {
      current = { version: Number(marker[1]), steps: [] };
      versions.push(current);
    }
    current.steps.push(step);
  }
  const result: ReturnType<typeof buildVersion> = { items: [], edges: [], groups: [] };
  let y = 0;
  let prior: string | undefined;
  const goalMode = steps.some((step) => step.name === "goal-criteria");
  for (const entry of versions) {
    const graph = buildVersion(run, entry.steps, entry.version, goalMode);
    for (const item of graph.items) result.items.push({ ...item, y: item.y + y });
    for (const group of graph.groups) result.groups.push({ ...group, y: group.y + y });
    result.edges.push(...graph.edges);
    const root = graph.items.find((item) => item.phase === "plan");
    if (prior && root) result.edges.push({ from: prior, to: root.id, followup: true });
    prior = graph.items.findLast(
      (item) => item.phase === "replan" || item.phase === "review" || item.phase === "audit",
    )?.id;
    y += Math.max(0, ...graph.items.map((item) => item.y)) + 110;
  }
  return result;
}
