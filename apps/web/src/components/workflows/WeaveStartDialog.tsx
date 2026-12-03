import { useAtomValue } from "@effect/atom-react";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";
import { resolveSelectableModel } from "@t3tools/shared/model";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArrowRightIcon,
  ArrowUpIcon,
  FileCode2Icon,
  FolderIcon,
  GitBranchIcon,
  Settings2Icon,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { composerRequiresModifier } from "../../composer-logic";
import { useClientSettings, useEnvironmentSettings } from "../../hooks/useSettings";
import { useSoftwareKeyboardOpen } from "../../hooks/useSoftwareKeyboardOpen";
import { cn, randomUUID } from "../../lib/utils";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor, isProviderInstancePickerReady } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useProviderWorkspaceSnapshotRefresh } from "../chat/useProviderWorkspaceSnapshotRefresh";
import { scheduledTaskDefaultModel } from "../settings/scheduledTasksSettings.logic";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { TEST_PRESETS } from "./weaveCanvas.logic";
import {
  loadWeaveCollaborationPrefs,
  saveWeaveCollaborationPrefs,
  type StoredWeaveCollaborationPrefs,
} from "./weaveCollaborationPrefs";
import {
  applyWeaveShellTheme,
  roleCardArt,
  roleCardMeta,
  roleCardPortrait,
} from "./WeaveProviderCards";
import { resolveWeaveRoleModel, WeaveRoleModelPicker } from "./WeaveRoleModelPicker";

type TestPreset = keyof typeof TEST_PRESETS;

interface StartProps {
  environmentId: EnvironmentId;
  onStarted: (runId: string) => void;
}

interface ChatProps extends StartProps {
  initialProjectId?: string | null;
  workspaceRoot?: string | null;
  initialPlanner?: ModelSelection | null;
  goal: string;
  onGoalChange: (goal: string) => void;
  blockedReason?: string | null;
  stageHeader?: ReactNode;
  stageFooter?: ReactNode;
  stageCentered?: boolean;
  stageVisible?: boolean;
}

export function WeaveChatComposer(props: ChatProps) {
  return <WeaveStartForm {...props} variant="chat" />;
}

export default function WeaveStartDialog(props: StartProps & { onClose: () => void }) {
  return <WeaveStartForm {...props} variant="dialog" />;
}

function WeaveStartForm(
  props:
    | (ChatProps & { variant: "chat" })
    | (StartProps & { variant: "dialog"; onClose: () => void }),
) {
  const { environmentId, onStarted } = props;
  const chat = props.variant === "chat" ? props : null;
  const id = useId();
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const softwareKeyboardOpen = useSoftwareKeyboardOpen();
  const gt = useGT();
  const allProjects = useProjects();
  const projects = allProjects.filter(
    (project) => project.environmentId === environmentId && project.archivedAt == null,
  );
  const settings = useEnvironmentSettings(environmentId);
  const machineProviders =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const allowed = useAtomValue(serverEnvironment.startWeaveRun.permissionAtom(environmentId));
  const start = useAtomCommand(serverEnvironment.startWeaveRun, {
    label: "start collaboration",
    reportFailure: false,
  });
  const [projectId, setProjectId] = useState("");
  const [dialogGoal, setDialogGoal] = useState("");
  const goal = chat?.goal ?? dialogGoal;
  const setGoal = chat?.onGoalChange ?? setDialogGoal;
  const [initialPrefs] = useState(() =>
    loadWeaveCollaborationPrefs(environmentId, { validTestPresets: TEST_PRESETS }),
  );
  const [planChoice, setPlanChoice] = useState<ModelSelection | null>(
    () => initialPrefs.planner ?? null,
  );
  const [workChoice, setWorkChoice] = useState<ModelSelection | null>(
    () => initialPrefs.worker ?? null,
  );
  const [test, setTest] = useState<TestPreset>(() =>
    initialPrefs.testPreset && Object.hasOwn(TEST_PRESETS, initialPrefs.testPreset)
      ? (initialPrefs.testPreset as TestPreset)
      : "auto",
  );
  const [rounds, setRounds] = useState(() => initialPrefs.rounds ?? "6");
  const [goalMode, setGoalMode] = useState(() => initialPrefs.goalMode ?? false);
  const [agentBackend, setAgentBackend] = useState<"acpx" | "native">(
    () => initialPrefs.agentBackend ?? "acpx",
  );
  const persistPrefs = (patch: Partial<StoredWeaveCollaborationPrefs>) => {
    const current = loadWeaveCollaborationPrefs(environmentId, { validTestPresets: TEST_PRESETS });
    saveWeaveCollaborationPrefs(environmentId, {
      ...current,
      ...(planChoice ? { planner: planChoice } : {}),
      ...(workChoice ? { worker: workChoice } : {}),
      testPreset: test,
      rounds,
      goalMode,
      agentBackend,
      ...patch,
    });
  };
  const updatePlanChoice = (next: ModelSelection) => {
    setPlanChoice(next);
    persistPrefs({ planner: next });
  };
  const updateWorkChoice = (next: ModelSelection) => {
    setWorkChoice(next);
    persistPrefs({ worker: next });
  };
  const updateTest = (next: TestPreset) => {
    setTest(next);
    persistPrefs({ testPreset: next });
  };
  const updateRounds = (next: string) => {
    setRounds(next);
    const parsed = Number(next.trim());
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 20) {
      persistPrefs({ rounds: String(parsed) });
    }
  };
  const updateGoalMode = (next: boolean) => {
    setGoalMode(next);
    persistPrefs({ goalMode: next });
  };
  const updateAgentBackend = (next: "acpx" | "native") => {
    setAgentBackend(next);
    persistPrefs({ agentBackend: next });
  };
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const retry = useRef<{ payload: string; key: string } | null>(null);
  const checkout = chat?.workspaceRoot
    ? normalizeProjectPathForComparison(chat.workspaceRoot)
    : null;
  const locked = Boolean(chat?.initialProjectId || checkout);
  const project = checkout
    ? projects.find((p) => normalizeProjectPathForComparison(p.workspaceRoot) === checkout)
    : (projects.find((p) => p.id === (chat?.initialProjectId ?? projectId)) ??
      (chat ? undefined : projects[0]));
  const blocked =
    chat?.blockedReason ||
    (checkout && !project
      ? gt("Add this worktree folder as a project to run a collaboration here.")
      : null);
  const cwd = project?.workspaceRoot ?? chat?.workspaceRoot ?? null;
  const providers = resolveProvidersForCwd(machineProviders, cwd);
  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  const options = getCustomModelOptionsByInstance(settings, providers);
  const ready = (selection: ModelSelection | null) => {
    const entry = entries.find((candidate) => candidate.instanceId === selection?.instanceId);
    return Boolean(
      entry &&
      isProviderInstancePickerReady(entry) &&
      resolveSelectableModel(
        entry.driverKind,
        selection?.model,
        options.get(entry.instanceId) ?? [],
      ),
    );
  };
  const preferred = scheduledTaskDefaultModel(settings, project ?? null, entries);
  const fallback = ready(preferred)
    ? preferred
    : (entries
        .filter(isProviderInstancePickerReady)
        .map((entry) => {
          const available = (options.get(entry.instanceId) ?? []).filter(
            (model) => !model.isLegacy,
          );
          const model = available.find((option) => option.isDefault) ?? available[0];
          return model ? { instanceId: entry.instanceId, model: model.slug } : null;
        })
        .find((selection) => selection !== null) ?? null);
  const initialPlanner = chat?.initialPlanner ?? null;
  const effectivePlanChoice = ready(planChoice) ? planChoice : null;
  const effectiveWorkChoice = ready(workChoice) ? workChoice : null;
  const planRole = resolveWeaveRoleModel(
    effectivePlanChoice ?? (ready(initialPlanner) ? initialPlanner : fallback),
    entries,
    effectivePlanChoice?.options,
  );
  const workRole = resolveWeaveRoleModel(
    effectiveWorkChoice ?? fallback,
    entries,
    effectiveWorkChoice?.options,
  );
  const planner = planRole.selection;
  const worker = workRole.selection;
  const unsupportedBackend =
    agentBackend === "acpx" &&
    [planRole.entry, workRole.entry].some(
      (entry) =>
        entry && !["codex", "claudeAgent", "antigravity", "acpRegistry"].includes(entry.driverKind),
    );
  const planArt = planRole.entry
    ? roleCardArt(planRole.entry, settings.providerInstances[planRole.entry.instanceId]?.config)
    : "claude";
  const workArt = workRole.entry
    ? roleCardArt(workRole.entry, settings.providerInstances[workRole.entry.instanceId]?.config)
    : "dsh";
  const planMeta = roleCardMeta(planArt);
  const workMeta = roleCardMeta(workArt);
  const hasThemedStage = Boolean(
    chat && (chat.stageHeader !== undefined || chat.stageFooter !== undefined),
  );
  const syncStageShell = hasThemedStage && chat?.stageVisible !== false;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the active Planner's tarot palette to the outer Electron shell (sidebar, top header bar, and Windows titlebar)
  useLayoutEffect(() => {
    if (!syncStageShell) return;
    applyWeaveShellTheme(planArt);
  }, [planArt, syncStageShell]);
  useProviderWorkspaceSnapshotRefresh({
    environmentId,
    gitCwd: cwd,
    instanceId: planner?.instanceId,
  });
  useProviderWorkspaceSnapshotRefresh({
    environmentId,
    gitCwd: cwd,
    instanceId: worker?.instanceId,
  });
  const maxRounds = Number(rounds);
  const valid =
    allowed &&
    settings.workflowsEnabled &&
    !blocked &&
    !unsupportedBackend &&
    goal.trim() !== "" &&
    goal.trim().length <= 32_768 &&
    project &&
    ready(planner) &&
    ready(worker) &&
    (goalMode || (Number.isInteger(maxRounds) && maxRounds >= 1 && maxRounds <= 20));

  const submit = async () => {
    if (!valid || !project || !planner || !worker || inFlight.current) return;
    persistPrefs({ planner, worker, testPreset: test, rounds, goalMode, agentBackend });
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const payload = {
      project: project.workspaceRoot,
      goal: goal.trim(),
      agentBackend,
      planner,
      worker,
      testPreset: test,
      ...(goalMode ? { goalMode } : { maxRounds }),
    };
    const signature = JSON.stringify(payload);
    if (!retry.current || retry.current.payload !== signature)
      retry.current = { payload: signature, key: randomUUID() };
    const result = await start({
      environmentId,
      input: { ...payload, idempotencyKey: retry.current.key },
    });
    inFlight.current = false;
    setBusy(false);
    if (result._tag === "Success") onStarted(result.value.runId);
    else setError(String(squashAtomCommandFailure(result)));
  };
  const modelPicker = (
    label: string,
    role: typeof planRole,
    change: (next: ModelSelection) => void,
  ) => (
    <WeaveRoleModelPicker
      role={role}
      instances={settings.providerInstances}
      onChange={change}
      compact={Boolean(chat)}
      environmentId={environmentId}
      workspaceCwd={cwd}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      triggerAriaLabel={label}
      disabled={busy}
    />
  );
  const projectField = (
    <div className="space-y-1.5">
      <Label htmlFor={id + "-project"}>{gt("Project")}</Label>
      {locked ? (
        <div id={id + "-project"} className="text-sm font-medium">
          {project?.title ?? chat?.workspaceRoot ?? gt("Choose a project first")}
        </div>
      ) : projects.length > 0 ? (
        <Select
          value={project?.id ?? null}
          onValueChange={(id) => {
            if (id) {
              setProjectId(id);
              setPlanChoice(null);
              setWorkChoice(null);
            }
          }}
        >
          <SelectTrigger id={id + "-project"} disabled={busy}>
            <SelectValue>{project?.title ?? gt("Select a project")}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id} label={p.title}>
                <span className="block">{p.title}</span>
                <span className="block max-w-80 truncate font-mono text-xs text-muted-foreground">
                  {p.workspaceRoot}
                </span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : (
        <p className="text-sm text-muted-foreground">
          {gt("Open a project on this server first.")}
        </p>
      )}
      {project ? (
        <p className="break-all font-mono text-xs text-muted-foreground">{project.workspaceRoot}</p>
      ) : null}
    </div>
  );
  const roleFields = (
    <div className={cn("grid min-w-0 grid-cols-2", chat ? "gap-x-1.5 sm:gap-x-3" : "gap-3")}>
      <div className={cn("min-w-0", !chat && "space-y-2 rounded-lg border p-3")}>
        <div
          className={cn(
            "flex items-center gap-1.5 font-medium",
            chat ? "px-1.5 text-xs text-muted-foreground" : "text-sm",
          )}
        >
          <GitBranchIcon className={cn("text-info-foreground", chat ? "size-3" : "size-4")} />
          {chat ? gt("Planning model") : gt("Planner")}
        </div>
        {modelPicker(gt("Planning model"), planRole, updatePlanChoice)}
      </div>
      <div className={cn("min-w-0", !chat && "space-y-2 rounded-lg border p-3")}>
        <div
          className={cn(
            "flex items-center gap-1.5 font-medium",
            chat ? "px-1.5 text-xs text-muted-foreground" : "text-sm",
          )}
        >
          <FileCode2Icon className={cn("text-guest-foreground", chat ? "size-3" : "size-4")} />
          {chat ? gt("Execution model") : gt("Worker")}
        </div>
        {modelPicker(gt("Execution model"), workRole, updateWorkChoice)}
      </div>
    </div>
  );
  const goalModeDescription = gt(
    "The worker keeps addressing gaps until the planner verifies every requirement. You can stop the run at any time.",
  );
  const goalModeToggle = (
    <label
      htmlFor={id + "-goal-mode"}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center gap-2 font-medium",
        chat ? "text-xs" : "text-sm",
      )}
    >
      <span id={id + "-goal-mode-label"}>{gt("Goal mode")}</span>
      <Switch
        id={id + "-goal-mode"}
        size="sm"
        checked={goalMode}
        onCheckedChange={updateGoalMode}
        disabled={busy}
        aria-labelledby={id + "-goal-mode-label"}
        aria-describedby={id + "-goal-mode-description"}
      />
    </label>
  );
  const goalModeHelp = (
    <p
      id={id + "-goal-mode-description"}
      className={cn(
        "text-xs",
        chat ? "opacity-80" : "text-muted-foreground",
        chat && !goalMode && "sr-only",
      )}
    >
      {goalModeDescription}
    </p>
  );
  const verificationFields = (
    <div className={cn("grid gap-3", !goalMode && "grid-cols-[1fr_7rem]")}>
      <div className="space-y-1.5">
        <Label htmlFor={id + "-test"}>{gt("Verification command")}</Label>
        <Select
          value={test}
          onValueChange={(value) => {
            if (value && Object.hasOwn(TEST_PRESETS, value)) updateTest(value as TestPreset);
          }}
        >
          <SelectTrigger id={id + "-test"} disabled={busy}>
            <SelectValue>{TEST_PRESETS[test]}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {Object.entries(TEST_PRESETS).map(([id, command]) => (
              <SelectItem key={id} value={id} label={command}>
                {command}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
      {!goalMode && (
        <div className="space-y-1.5">
          <Label htmlFor={id + "-rounds"}>{gt("Round limit")}</Label>
          <Input
            id={id + "-rounds"}
            type="number"
            min={1}
            max={20}
            step={1}
            disabled={busy}
            value={rounds}
            onChange={(event) => updateRounds(event.target.value)}
          />
        </div>
      )}
    </div>
  );
  const backendField = (
    <div className="space-y-1.5">
      <Label htmlFor={id + "-backend"}>{gt("Agent backend")}</Label>
      <Select
        value={agentBackend}
        onValueChange={(value) => {
          if (value === "acpx" || value === "native") updateAgentBackend(value);
        }}
      >
        <SelectTrigger id={id + "-backend"} disabled={busy}>
          <SelectValue>{agentBackend === "acpx" ? "acpx" : "T3 Code"}</SelectValue>
        </SelectTrigger>
        <SelectPopup>
          <SelectItem value="acpx" label="acpx">
            acpx
          </SelectItem>
          <SelectItem value="native" label="T3 Code">
            T3 Code
          </SelectItem>
        </SelectPopup>
      </Select>
    </div>
  );
  const status = (
    <>
      {unsupportedBackend && (
        <p role="alert" className="text-sm text-destructive">
          {gt("For this provider, choose T3 Code in collaboration settings.")}
        </p>
      )}
      {!settings.workflowsEnabled && (
        <p role="alert" className="text-sm text-muted-foreground">
          {gt("Workflows are off")} ·{" "}
          <Link to="/settings/labs" className="underline">
            {gt("Labs")}
          </Link>
        </p>
      )}
      {blocked && (
        <p role="alert" className="text-sm text-muted-foreground">
          {blocked}
        </p>
      )}
      {!allowed ? (
        <p role="alert" className="text-sm text-destructive">
          {gt("This connection cannot start a collaboration.")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm break-words text-destructive">
          {error}
        </p>
      ) : null}
    </>
  );
  const goalInput = (
    <Textarea
      id={id + "-goal"}
      aria-label={gt("Goal")}
      rows={chat ? 2 : 3}
      unstyled={Boolean(chat)}
      className={chat ? "block" : undefined}
      value={goal}
      disabled={busy}
      maxLength={32_768}
      onChange={(event) => setGoal(event.target.value)}
      onKeyDown={
        chat
          ? (event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.altKey &&
                !event.repeat &&
                ((!softwareKeyboardOpen && !composerRequiresModifier(sendShortcut, goal)) ||
                  event.ctrlKey ||
                  event.metaKey) &&
                !event.nativeEvent.isComposing &&
                event.nativeEvent.keyCode !== 229
              ) {
                event.preventDefault();
                if (valid) void submit();
              }
            }
          : undefined
      }
      placeholder={gt("What should change, and how will you know it works?")}
    />
  );
  if (props.variant === "chat") {
    const composerCard = (
      <section
        aria-label={gt("New collaboration")}
        className="weave-collab-composer w-full min-w-0 space-y-2.5 rounded-2xl p-3.5"
        style={
          {
            "--weave-planner-aura": planMeta.aura,
            "--weave-planner-aura-2": planMeta.secondaryAura,
            "--weave-worker-aura": workMeta.aura,
          } as CSSProperties
        }
      >
        {goalInput}
        <div className="flex flex-wrap items-end gap-x-2 gap-y-2">
          <div className="min-w-0 flex-1 basis-[24rem]">{roleFields}</div>
          <div className="ms-auto flex shrink-0 items-center gap-1">
            {goalModeToggle}
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={gt("Collaboration settings")}
                    title={gt("Collaboration settings")}
                  />
                }
              >
                <Settings2Icon />
              </PopoverTrigger>
              <PopoverPopup
                width="md"
                align="end"
                side="top"
                className="max-w-[calc(100vw-1.5rem)]"
              >
                <div className="space-y-3">
                  {(project || locked) && projectField}
                  {backendField}
                  {verificationFields}
                </div>
              </PopoverPopup>
            </Popover>
            <Button
              size="icon-sm-pill"
              disabled={!valid || busy}
              onClick={() => void submit()}
              aria-label={busy ? gt("Starting…") : gt("Start collaboration")}
              title={gt("Start collaboration")}
            >
              {busy ? <Spinner /> : <ArrowUpIcon />}
            </Button>
          </div>
        </div>
        {goalModeHelp}
        {!project && !locked && <div className="border-t pt-2">{projectField}</div>}
        {blocked && props.workspaceRoot && (
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <FolderIcon className="size-3.5 shrink-0" />
            <span className="break-all">{props.workspaceRoot}</span>
          </div>
        )}
        {status}
      </section>
    );

    if (props.stageHeader === undefined && props.stageFooter === undefined) {
      return composerCard;
    }

    return (
      <div
        className="weave-collab-theme"
        data-planner-art={planArt}
        style={
          {
            "--weave-planner-aura": planMeta.aura,
            "--weave-planner-aura-2": planMeta.secondaryAura,
            "--weave-worker-aura": workMeta.aura,
          } as CSSProperties
        }
      >
        <div className="weave-collab-backdrop" aria-hidden="true">
          <span className="weave-collab-moon" />
          <span className="weave-collab-rings" />
          <img
            key={planArt}
            src={roleCardPortrait(planArt)}
            alt=""
            draggable={false}
            className="weave-collab-silhouette"
          />
          <span className="weave-collab-vignette" />
        </div>
        <div className="weave-collab-stage-orbs" aria-hidden="true" />
        <div className="weave-collab-scroll scrollbar-gutter-both">
          <div
            className={cn(
              "relative z-10 mx-auto flex min-h-full w-full max-w-(--chat-content-max-width) flex-col gap-4 px-5 py-6",
              props.stageCentered ? "justify-center" : "justify-end",
            )}
          >
            <div className="weave-collab-crest-pill" aria-hidden="true">
              <span className="weave-collab-crest-star">✦</span>
              <span className="weave-collab-crest-epithet">{planMeta.epithet}</span>
              {planRole.entry ? (
                <span className="weave-collab-crest-name">{planRole.entry.displayName}</span>
              ) : null}
            </div>
            {props.stageHeader}
            {composerCard}
            {props.stageFooter}
          </div>
        </div>
      </div>
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !inFlight.current) props.onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{gt("New collaboration")}</DialogTitle>
          <DialogDescription>
            {gt(
              "The planner assigns work and reviews the results. The worker edits files and runs tests in the selected project.",
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {projectField}
          <div className="space-y-1.5">
            <Label htmlFor={id + "-goal"}>{gt("Goal")}</Label>
            {goalInput}
          </div>
          {roleFields}
          {backendField}
          <div className="space-y-1.5">
            {goalModeToggle}
            {goalModeHelp}
          </div>
          {verificationFields}
          {status}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={props.onClose}>
            {gt("Cancel")}
          </Button>
          <Button disabled={!valid || busy} onClick={() => void submit()}>
            {busy ? gt("Starting…") : gt("Start collaboration")}
            <ArrowRightIcon />
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
