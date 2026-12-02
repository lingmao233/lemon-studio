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

export type WeavePhase = "plan" | "task" | "dispatch" | "worker" | "verify" | "review" | "replan";
export type WeaveState = "pending" | "running" | "completed" | "failed" | "revise" | "stopped";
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

function buildVersion(run: WorkflowRun, steps: readonly WorkflowStep[], version: number) {
  const items: WeaveItem[] = [];
  const edges: { from: string; to: string; followup: boolean }[] = [];
  const link = (from: string, to: string, followup = false) => edges.push({ from, to, followup });
  const plan = steps.find((step) => step.name === (version === 1 ? "plan" : "plan-v" + version));
  const planId = plan?.name ?? "";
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
  const rounds = new Map<
    number,
    Partial<Record<"dispatch" | "worker" | "verify" | "review", WorkflowStep>>
  >();
  for (const step of steps) {
    const match = /^(dispatch|worker|verify|review|capture)-(\d+)$/.exec(step.name);
    if (!match) continue;
    const index = Number(match[2]);
    const round = rounds.get(index) ?? {};
    if (match[1] === "capture") round.verify ??= step;
    else round[match[1] as "dispatch" | "worker" | "verify" | "review"] = step;
    rounds.set(index, round);
  }
  const attempts = [...rounds].sort(([left], [right]) => left - right);
  const completed = new Set(
    attempts.flatMap(([, round]) =>
      resultFields(round.review?.result).decision === "accept"
        ? [textField(resultFields(round.dispatch?.result).taskId)]
        : [],
    ),
  );
  const firstLane = new Map<string, number>();
  for (let index = 0; index < attempts.length; index++) {
    const id = textField(resultFields(attempts[index]?.[1].dispatch?.result).taskId);
    if (id && !firstLane.has(id)) firstLane.set(id, index);
  }
  let nextLane = attempts.length;
  const planY = 80;
  if (plan)
    items.push({
      id: planId,
      phase: "plan",
      state: stepsState(run, plan),
      step: plan,
      title: "",
      x: 0,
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
    if (parents.length === 0 && plan) link(planId, taskNode);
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
      items.push({
        id,
        phase,
        state: stepsState(run, step),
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
        else if (plan && !previousReview) link(planId, id);
        if (previousReview) link(previousReview, id, true);
      }
      previous = id;
    }
    previousReview = round.review?.name ?? null;
    const replanned = steps.find((step) => step.name === "replan-" + number);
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
    return { number, title, version, x: startX - 15, y: y - 42 };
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
  for (const entry of versions) {
    const graph = buildVersion(run, entry.steps, entry.version);
    for (const item of graph.items) result.items.push({ ...item, y: item.y + y });
    for (const group of graph.groups) result.groups.push({ ...group, y: group.y + y });
    result.edges.push(...graph.edges);
    const root = graph.items.find((item) => item.phase === "plan");
    if (prior && root) result.edges.push({ from: prior, to: root.id, followup: true });
    prior = graph.items.findLast((item) => item.phase === "replan" || item.phase === "review")?.id;
    y += Math.max(0, ...graph.items.map((item) => item.y)) + 110;
  }
  return result;
}
