import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowRightIcon, FileCode2Icon, GitBranchIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { randomUUID } from "../../lib/utils";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor, isProviderInstancePickerReady } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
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
import { Textarea } from "../ui/textarea";
import { TEST_PRESETS } from "./weaveCanvas.logic";

type TestPreset = keyof typeof TEST_PRESETS;
type RoleSelection = Pick<ModelSelection, "model" | "instanceId">;

export default function WeaveStartDialog({
  environmentId,
  onClose,
  onStarted,
}: {
  environmentId: EnvironmentId;
  onClose: () => void;
  onStarted: (runId: string) => void;
}) {
  const gt = useGT();
  const allProjects = useProjects();
  const projects = allProjects.filter(
    (project) => project.environmentId === environmentId && project.archivedAt == null,
  );
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const allowed = useAtomValue(serverEnvironment.startWeaveRun.permissionAtom(environmentId));
  const start = useAtomCommand(serverEnvironment.startWeaveRun, {
    label: "start collaboration",
    reportFailure: false,
  });
  const [projectId, setProjectId] = useState("");
  const [goal, setGoal] = useState("");
  const [planChoice, setPlanChoice] = useState<RoleSelection | null>(null);
  const [workChoice, setWorkChoice] = useState<RoleSelection | null>(null);
  const [test, setTest] = useState<TestPreset>("node-test");
  const [rounds, setRounds] = useState("6");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const retry = useRef<{ payload: string; key: string } | null>(null);
  const project = projects.find((p) => p.id === projectId) ?? projects[0];
  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  const fallback = scheduledTaskDefaultModel(settings, project ?? null, entries);
  const ready = (selection: RoleSelection | null) =>
    selection !== null &&
    selection.model.trim() !== "" &&
    entries.some(
      (entry) => entry.instanceId === selection.instanceId && isProviderInstancePickerReady(entry),
    );
  const planner = planChoice ?? fallback;
  const worker = workChoice ?? fallback;
  const maxRounds = Number(rounds);
  const valid =
    allowed &&
    goal.trim() !== "" &&
    project &&
    ready(planner) &&
    ready(worker) &&
    Number.isInteger(maxRounds) &&
    maxRounds >= 1 &&
    maxRounds <= 20;

  const submit = async () => {
    if (!valid || !project || !planner || !worker || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const payload = {
      project: project.workspaceRoot,
      goal: goal.trim(),
      planner: { instanceId: planner.instanceId, model: planner.model },
      worker: { instanceId: worker.instanceId, model: worker.model },
      testPreset: test,
      maxRounds,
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
    selection: RoleSelection | null,
    change: (next: RoleSelection) => void,
  ) => {
    const instanceId = selection?.instanceId ?? entries.find((entry) => entry.enabled)?.instanceId;
    return instanceId ? (
      <ProviderModelPicker
        environmentId={environmentId}
        workspaceCwd={project?.workspaceRoot ?? null}
        activeInstanceId={instanceId}
        model={selection?.model ?? ""}
        lockedProvider={null}
        instanceEntries={entries}
        modelOptionsByInstance={getCustomModelOptionsByInstance(
          settings,
          providers,
          selection?.instanceId,
          selection?.model,
        )}
        isComposerOwned={false}
        triggerAriaLabel={label}
        disabled={busy}
        onInstanceModelChange={(id, model) => change({ instanceId: id, model })}
      />
    ) : (
      <span className="text-xs text-muted-foreground">{gt("No providers available")}</span>
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !inFlight.current) onClose();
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
          <div className="space-y-1.5">
            <Label htmlFor="weave-project">{gt("Project")}</Label>
            {project ? (
              <Select
                value={project.id}
                onValueChange={(id) => {
                  if (id) {
                    setProjectId(id);
                    setPlanChoice(null);
                    setWorkChoice(null);
                  }
                }}
              >
                <SelectTrigger id="weave-project" disabled={busy}>
                  <SelectValue>{project.title}</SelectValue>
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
              <p className="break-all font-mono text-xs text-muted-foreground">
                {project.workspaceRoot}
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="weave-goal">{gt("Goal")}</Label>
            <Textarea
              id="weave-goal"
              rows={3}
              disabled={busy}
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
              placeholder={gt("What should change, and how will you know it works?")}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <GitBranchIcon className="size-4 text-info-foreground" />
                {gt("Planner")}
              </div>
              {modelPicker(gt("Planning model"), planner, setPlanChoice)}
            </div>
            <div className="min-w-0 space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <FileCode2Icon className="size-4 text-guest-foreground" />
                {gt("Worker")}
              </div>
              {modelPicker(gt("Execution model"), worker, setWorkChoice)}
            </div>
          </div>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="weave-test">{gt("Verification command")}</Label>
              <Select
                value={test}
                onValueChange={(value) => {
                  if (value && Object.hasOwn(TEST_PRESETS, value)) setTest(value as TestPreset);
                }}
              >
                <SelectTrigger id="weave-test" disabled={busy}>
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
            <div className="space-y-1.5">
              <Label htmlFor="weave-rounds">{gt("Round limit")}</Label>
              <Input
                id="weave-rounds"
                type="number"
                min={1}
                max={20}
                step={1}
                disabled={busy}
                value={rounds}
                onChange={(event) => setRounds(event.target.value)}
              />
            </div>
          </div>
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
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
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
