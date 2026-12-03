import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId, type WorkflowRun, type WorkflowStep } from "@t3tools/contracts";
import {
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { msg, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleDashedIcon,
  CircleDotIcon,
  ClipboardListIcon,
  CornerDownLeftIcon,
  FileCode2Icon,
  FocusIcon,
  GitBranchIcon,
  WorkflowIcon,
  ListChecksIcon,
  MinusIcon,
  PlusIcon,
  ScanLineIcon,
  SendIcon,
  SquareIcon,
  TerminalIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../ui/button";
import { useTheme } from "../../hooks/useTheme";
import { cn } from "../../lib/utils";
import { useQuietThreadShell } from "../../state/entities";
import {
  buildWeaveCanvas,
  goalCriteriaAt,
  listField,
  resultFields,
  textField,
  verificationEvidence,
  type WeaveItem,
  type WeavePhase,
  type WeaveState,
} from "./weaveCanvas.logic";
import type { WorkflowThreadTarget } from "./WorkflowRunFeed";

const PHASE = {
  plan: {
    label: msg("Plan"),
    icon: GitBranchIcon,
    ink: "text-info-foreground",
    tile: "bg-info/15",
  },
  criteria: {
    label: msg("Goal checklist"),
    icon: ClipboardListIcon,
    ink: "text-info-foreground",
    tile: "bg-info/15",
  },
  task: {
    label: msg("Task"),
    icon: ClipboardListIcon,
    ink: "text-secondary-label",
    tile: "bg-secondary-label/10",
  },
  dispatch: {
    label: msg("Assignment"),
    icon: SendIcon,
    ink: "text-update-foreground",
    tile: "bg-update/15",
  },
  worker: {
    label: msg("Implementation"),
    icon: FileCode2Icon,
    ink: "text-guest-foreground",
    tile: "bg-guest/15",
  },
  verify: {
    label: msg("Test run"),
    icon: TerminalIcon,
    ink: "text-success-foreground",
    tile: "bg-success/15",
  },
  review: {
    label: msg("Review"),
    icon: ListChecksIcon,
    ink: "text-warning-foreground",
    tile: "bg-warning/15",
  },
  audit: {
    label: msg("Goal audit"),
    icon: ListChecksIcon,
    ink: "text-info-foreground",
    tile: "bg-info/15",
  },
  blocker: {
    label: msg("External dependency"),
    icon: CircleAlertIcon,
    ink: "text-warning-foreground",
    tile: "bg-warning/15",
  },
  replan: {
    label: msg("Replan"),
    icon: GitBranchIcon,
    ink: "text-info-foreground",
    tile: "bg-info/15",
  },
} as const satisfies Record<WeavePhase, unknown>;

const STATE = {
  waiting: { label: msg("Waiting"), icon: CircleDotIcon, color: "text-warning-foreground" },
  blocked: { label: msg("Blocked"), icon: CircleAlertIcon, color: "text-warning-foreground" },
  resumed: { label: msg("Resumed"), icon: ArrowUpRightIcon, color: "text-info-foreground" },
  skipped: { label: msg("Skipped"), icon: CircleDashedIcon, color: "text-muted-foreground" },
  pending: { label: msg("Planned"), icon: CircleDashedIcon, color: "text-muted-foreground" },
  running: { label: msg("Running"), icon: CircleDotIcon, color: "text-info-foreground" },
  completed: { label: msg("Completed"), icon: CheckIcon, color: "text-success-foreground" },
  failed: { label: msg("Failed"), icon: CircleAlertIcon, color: "text-error-foreground" },
  revise: {
    label: msg("Revision requested"),
    icon: CornerDownLeftIcon,
    color: "text-warning-foreground",
  },
  stopped: { label: msg("Stopped"), icon: SquareIcon, color: "text-muted-foreground" },
} as const satisfies Record<WeaveState, unknown>;

type CardNode = Node<{ item: WeaveItem; focused: boolean }, "weaveCard">;
type LaneNode = Node<{ heading: string; columns: number }, "weaveLane">;
type FlowNode = CardNode | LaneNode;

function Card({ data }: NodeProps<CardNode>) {
  const gt = useGT();
  const m = useMessages();
  const { item } = data;
  const role = PHASE[item.phase];
  const state = STATE[item.state];
  const parsed = resultFields(item.step?.result);
  const subtitle =
    item.phase === "plan"
      ? textField(parsed.summary)
      : item.phase === "task"
        ? item.task?.id
        : item.phase === "verify"
          ? textField(parsed.command)
          : item.title;
  return (
    <div
      className={cn(
        "h-20 w-45 rounded-xl border border-secondary-label/45 bg-card px-3 py-2.5 text-card-foreground shadow-md",
        data.focused && "border-info ring-2 ring-info/35",
        item.state === "running" && "border-info/90",
      )}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="flex items-center gap-2">
        <span
          className={cn("grid size-6 shrink-0 place-items-center rounded-md", role.tile, role.ink)}
        >
          <role.icon size={14} />
        </span>
        <span className="truncate text-sm font-semibold">
          {item.phase === "task"
            ? item.title
            : item.phase === "plan"
              ? gt("Plan v{version}", { version: item.version ?? 1 })
              : m(role.label)}
        </span>
      </div>
      <div className="mt-0.5 truncate text-3xs text-muted-foreground">{subtitle || " "}</div>
      <div className={cn("mt-0.5 flex items-center gap-1 text-3xs", state.color)}>
        <state.icon size={10} />
        {m(state.label)}
      </div>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

function Lane({ data }: NodeProps<LaneNode>) {
  return (
    <div
      style={{ width: 844 + (data.columns - 4) * 214 }}
      className="pointer-events-none h-33 rounded-xl border border-secondary-label/30 bg-muted-foreground/5 px-4 pt-2 text-2xs font-medium text-secondary-label"
    >
      {data.heading}
    </div>
  );
}
const NODE_TYPES = { weaveCard: Card, weaveLane: Lane };
const PRO_OPTIONS = { hideAttribution: true };

function Evidence({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h4 className="mb-1 text-xs font-medium text-muted-foreground">{label}</h4>
      {children}
    </div>
  );
}
function Code({ children }: { children: string }) {
  return (
    <pre
      className="max-h-72 overflow-auto rounded-md border bg-muted/35 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all"
      dir="auto"
    >
      {children}
    </pre>
  );
}

function GoalChecklist({
  criteria,
  checks,
}: {
  criteria: ReadonlyArray<Record<string, unknown>>;
  checks: unknown;
}) {
  const gt = useGT();
  const m = useMessages();
  if (criteria.length === 0) return null;
  const sources = new Map([
    ["test", gt("Test output")],
    ["diff", gt("Git diff")],
    ["file", gt("File")],
    ["report", gt("Agent reply")],
  ]);
  const byId = new Map(
    (Array.isArray(checks) ? checks : []).map((raw) => {
      const check = resultFields(raw);
      return [textField(check.id), check] as const;
    }),
  );
  return (
    <ol aria-label={gt("Goal checklist")} className="space-y-3">
      {criteria.map((criterion) => {
        const id = textField(criterion.id);
        const check = byId.get(id);
        const source =
          check?.source === "verification"
            ? criterion.verificationKind === "change-scope"
              ? gt("Changed files")
              : m(PHASE.verify.label)
            : sources.get(textField(check?.source));
        const note = textField(check?.note);
        const quote = textField(check?.quote);
        const method = textField(criterion.verification);
        return (
          <li key={id} className="space-y-1 rounded-md border bg-muted/20 px-3 py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-medium whitespace-pre-wrap break-words">
                {textField(criterion.requirement)}
              </p>
              {Array.isArray(checks) ? (
                <span
                  className={cn(
                    "text-xs",
                    check?.status === "met" ? "text-success-foreground" : "text-warning-foreground",
                  )}
                >
                  {check?.status === "met"
                    ? gt("Met")
                    : check?.status === "blocked"
                      ? gt("Blocked")
                      : gt("Missing evidence")}
                </span>
              ) : null}
            </div>
            {method ? (
              <p className="text-xs text-muted-foreground">
                {gt("Verification method")} · {method}
              </p>
            ) : null}
            {criterion.requiresTest === true ? (
              <p className="text-xs text-muted-foreground">{gt("Independent test required")}</p>
            ) : null}
            {note ? <p className="text-sm whitespace-pre-wrap break-words">{note}</p> : null}
            {check?.status === "met" && quote ? (
              <Evidence
                label={[gt("Evidence"), source, textField(check?.path)].filter(Boolean).join(" · ")}
              >
                <Code>{quote}</Code>
              </Evidence>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function Inspector({
  item,
  steps,
  environmentId,
  onOpenThread,
}: {
  item: WeaveItem;
  steps: readonly WorkflowStep[];
  environmentId: EnvironmentId;
  onOpenThread: (target: WorkflowThreadTarget) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { phase, step, task } = item;
  const checkingClaims = phase === "audit" && !item.auditVerified;
  const fields = resultFields(checkingClaims ? null : step?.result);
  const externalBlocker = resultFields(fields.externalBlocker);
  const evidence =
    phase === "verify" && typeof fields.pages === "number" && fields.pages > 0
      ? verificationEvidence(steps, item.round)
      : null;
  const complete = evidence !== null && evidence.received === fields.pages ? evidence.fields : null;
  const role = PHASE[phase];
  const status = STATE[item.state];
  const agent = item.agentStep ?? step;
  const target = agent?.threadId
    ? { threadId: agent.threadId, environmentId: agent.environmentId }
    : null;
  const shell = useQuietThreadShell(
    target === null
      ? null
      : scopeThreadRef(
          target.environmentId === null ? environmentId : EnvironmentId.make(target.environmentId),
          ThreadId.make(target.threadId),
        ),
  );
  const plain = (label: string, value: unknown) => {
    const content = textField(value);
    return content ? (
      <Evidence label={label}>
        <p className="text-sm whitespace-pre-wrap break-words">{content}</p>
      </Evidence>
    ) : null;
  };
  const code = (label: string, value: unknown) => {
    const content = textField(value);
    return content ? (
      <Evidence label={label}>
        <Code>{content}</Code>
      </Evidence>
    ) : null;
  };
  return (
    <section
      className="space-y-4 rounded-b-xl border border-t-0 bg-card p-4"
      aria-label={gt("Selected step")}
    >
      <header className="flex flex-wrap items-center gap-2">
        <role.icon className="size-4 text-muted-foreground" />
        <h3 className="flex-1 text-sm font-semibold">
          {phase === "task" ? item.title : m(role.label)}
        </h3>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <status.icon size={12} />
          {m(status.label)}
        </span>
        {target ? (
          <Button size="xs" variant="outline" onClick={() => onOpenThread(target)}>
            {gt("Open thread")}
            <ArrowUpRightIcon />
          </Button>
        ) : null}
      </header>
      {shell ? (
        <p className="font-mono text-xs text-muted-foreground">
          {[
            shell.modelSelection.agentBackend ?? "T3 Code",
            shell.modelSelection.instanceId,
            shell.modelSelection.model,
          ].join(" · ")}
        </p>
      ) : null}
      {plain(gt("Summary"), fields.summary)}
      {plain(gt("Blockers"), item.blockerReason)}
      {phase === "blocker" ? plain(gt("Answer"), fields.choice) : null}
      {plain(gt("Reason"), fields.reason)}
      {plain(gt("Instructions"), task?.instructions ?? fields.instructions)}
      {task && task.dependsOn.length > 0
        ? plain(gt("Depends on"), task.dependsOn.join(", "))
        : null}
      {plain(gt("Worker test report"), fields.tests)}
      {plain(
        gt("Blockers"),
        [
          ...listField(fields.blockers),
          textField(externalBlocker.dependency),
          textField(externalBlocker.actionNeeded),
        ]
          .filter(Boolean)
          .join("\n"),
      )}
      {code(gt("Test command"), fields.command)}
      {phase === "verify" &&
      fields.testExecuted !== false &&
      step?.result !== null &&
      step?.result !== undefined ? (
        <p className="text-xs text-muted-foreground">
          {typeof fields.exitCode === "number"
            ? gt("Exit code {code}", { code: fields.exitCode })
            : gt("No exit code")}
          {fields.timedOut === true ? " · " + gt("Timed out") : null}
        </p>
      ) : null}
      {evidence !== null && complete === null ? (
        <p role="status" className="text-xs text-muted-foreground">
          {gt("Loading full test evidence…")}
        </p>
      ) : null}
      {code(gt("Test output"), complete?.output ?? fields.output)}
      {code(gt("Changed files"), complete?.changes ?? listField(fields.changes).join("\n"))}
      {code(gt("Git diff"), complete?.diff ?? fields.diff)}
      {plain(gt("Review feedback"), fields.feedback)}
      {phase === "criteria" || phase === "audit" ? (
        <GoalChecklist
          criteria={goalCriteriaAt(steps, item.round)}
          checks={phase === "audit" ? fields.checks : undefined}
        />
      ) : null}
      {plain(gt("Next task"), fields.nextTaskId)}
      {!checkingClaims && typeof step?.result === "string"
        ? code(gt("Recorded result"), step.result)
        : null}
      {plain(gt("Step detail"), step?.detail)}
      {checkingClaims ? null : plain(gt("Agent reply"), step?.said)}
    </section>
  );
}

function RunGraph({
  run,
  steps,
  environmentId,
  onOpenThread,
}: {
  run: WorkflowRun;
  steps: readonly WorkflowStep[];
  environmentId: EnvironmentId;
  onOpenThread: (target: WorkflowThreadTarget) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { resolvedTheme } = useTheme();
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const [picked, setPicked] = useState<string | null>(null);
  const graph = buildWeaveCanvas(run, steps);
  const byStep = new Map(
    graph.items.flatMap((item) => (item.step ? [[item.step.name, item] as const] : [])),
  );
  const lastStep = [...steps].reverse().find((step) => byStep.has(step.name));
  const active =
    graph.items.find((item) => item.id === picked) ??
    (lastStep ? byStep.get(lastStep.name) : undefined);
  const [following, setFollowing] = useState(true);
  const currentId = lastStep?.name;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep a newly arrived execution node inside the external graph viewport until the user moves the camera
  useEffect(() => {
    if (following && currentId) void fitView({ padding: 0.12, maxZoom: 1, minZoom: 0.35 });
  }, [currentId, following, fitView]);
  const nodes: FlowNode[] = [
    ...graph.groups.map((group): LaneNode => ({
      id: "lane:" + group.number,
      type: "weaveLane",
      position: group,
      selectable: false,
      focusable: false,
      zIndex: -1,
      data: {
        columns: group.columns,
        heading:
          gt("Plan v{version} · Round {round}", { version: group.version, round: group.number }) +
          (group.title ? "  /  " + group.title : ""),
      },
    })),
    ...graph.items.map((item): CardNode => ({
      id: item.id,
      type: "weaveCard",
      className: "nopan cursor-pointer",
      position: item,
      selected: item.id === active?.id,
      ariaRole: "button",
      data: { item, focused: item.id === active?.id },
      ariaLabel: [m(PHASE[item.phase].label), item.title, m(STATE[item.state].label)]
        .filter(Boolean)
        .join(" · "),
    })),
  ];
  const edges: Edge[] = graph.edges.map(({ from, to, followup }) => {
    const color = followup ? "var(--warning-foreground)" : "var(--contrast-muted-foreground)";
    return {
      id: from + ">" + to,
      source: from,
      target: to,
      type: "smoothstep",
      style: { stroke: color, strokeWidth: 1.5, ...(followup ? { strokeDasharray: "5 3" } : {}) },
      markerEnd: { type: MarkerType.ArrowClosed, color },
      interactionWidth: 15,
      selectable: false,
    };
  });
  const fit = () => void fitView({ padding: 0.12, maxZoom: 1 });
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-1 rounded-t-xl border border-border bg-secondary px-3 py-2 text-card-foreground">
        <WorkflowIcon className="me-1 size-4 text-success-foreground" />
        <h3 className="me-auto text-sm font-semibold">{gt("Collaboration map")}</h3>
        <Button
          size="xs"
          variant="overlay"
          title={gt("Follow progress")}
          aria-pressed={following}
          onClick={() => {
            setFollowing(!following);
            if (!following) {
              setPicked(null);
              fit();
            }
          }}
        >
          <ScanLineIcon />
          {gt("Follow progress")}
        </Button>
        <Button
          size="icon-xs"
          variant="overlay"
          aria-label={gt("Zoom out")}
          onClick={() => {
            setFollowing(false);
            void zoomOut();
          }}
        >
          <MinusIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="overlay"
          aria-label={gt("Zoom in")}
          onClick={() => {
            setFollowing(false);
            void zoomIn();
          }}
        >
          <PlusIcon />
        </Button>
        <Button size="icon-xs" variant="overlay" aria-label={gt("Fit graph to view")} onClick={fit}>
          <FocusIcon />
        </Button>
      </div>
      <div
        className="relative h-[clamp(18rem,45vh,38rem)] overflow-hidden bg-background"
        aria-label={gt("Collaboration map")}
      >
        <ReactFlow<FlowNode>
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesFocusable={false}
          colorMode={resolvedTheme}
          proOptions={PRO_OPTIONS}
          minZoom={0.15}
          maxZoom={2}
          fitView
          fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
          onMoveStart={(event) => {
            if (event) setFollowing(false);
          }}
          onNodeClick={(_, node) => {
            if (node.type === "weaveCard") {
              setPicked(node.id);
              setFollowing(false);
            }
          }}
          onNodesChange={(changes) => {
            const selection = changes.find((change) => change.type === "select" && change.selected);
            if (
              selection &&
              "id" in selection &&
              graph.items.some((item) => item.id === selection.id)
            ) {
              setPicked(selection.id);
              setFollowing(false);
            }
          }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={18}
            size={1}
            color="var(--contrast-border)"
            bgColor="var(--background)"
          />
        </ReactFlow>
        {nodes.length === 0 ? (
          <p className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-secondary-label">
            {gt("Waiting for the first recorded step.")}
          </p>
        ) : null}
      </div>
      {active ? (
        <Inspector
          item={active}
          steps={steps}
          environmentId={environmentId}
          onOpenThread={onOpenThread}
        />
      ) : null}
    </div>
  );
}

export default function WeaveCanvas(props: Parameters<typeof RunGraph>[0]) {
  return (
    <ReactFlowProvider>
      <RunGraph {...props} />
    </ReactFlowProvider>
  );
}
