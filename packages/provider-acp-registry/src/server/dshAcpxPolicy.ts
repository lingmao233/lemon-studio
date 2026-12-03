import type { ProviderAdapterV2RuntimePolicy } from "@t3tools/provider-core/server/ProviderAdapter";
import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { isMap, isSeq, parseDocument, type YAMLMap } from "yaml";

const invalidProfile =
  "无法核实此 DSH ACP 配置的原生文件权限。请检查 acp profile 的 sandbox-policy，或使用原生后端。";
const stockMode = "process.env.DSH_PERMISSION_MODE ?? 'workspace-write'";
const stockApproval = `(${stockMode}) === 'danger-full-access' ? 'never' : 'ask'`;
const encodePatch = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
class DshSandboxPolicyError extends Schema.TaggedError<
  DshSandboxPolicyError,
  { readonly brand: unique symbol }
>()("DshSandboxPolicyError", { detail: Schema.String }) {
  override get message() {
    return this.detail;
  }
}
const unreadable = () => new DshSandboxPolicyError({ detail: invalidProfile });
type Sandbox = "read-only" | "workspace-write" | "danger-full-access";
const isSandbox = (value: unknown): value is Sandbox =>
  value === "read-only" || value === "workspace-write" || value === "danger-full-access";

function dshAcpxCeiling(policy: ProviderAdapterV2RuntimePolicy): Sandbox {
  const sandbox = policy.sandboxPolicy;
  const type =
    sandbox && typeof sandbox === "object" && "type" in sandbox ? sandbox.type : undefined;
  if (
    policy.interactionMode === "plan" ||
    type === "readOnly" ||
    policy.runtimeMode === "approval-required"
  )
    return "read-only";
  if (policy.runtimeMode === "full-access" && (type === undefined || type === "dangerFullAccess"))
    return "danger-full-access";
  return "workspace-write";
}

function forbidsEscalation(policy: ProviderAdapterV2RuntimePolicy) {
  return (
    policy.interactionMode === "plan" ||
    policy.approvalPolicy === "never" ||
    (dshAcpxCeiling(policy) === "read-only" && policy.runtimeMode !== "approval-required")
  );
}

export function dshAcpxPolicyKey(policy: ProviderAdapterV2RuntimePolicy) {
  return `${dshAcpxCeiling(policy)}:${forbidsEscalation(policy)}`;
}

// The CLI's --dump-config composes profile, home and --patch layers without evaluating !!js.
// Only DSH's known stock expression or literal modes can attest to the current native limit.
export function inspectDshAcpxSandbox(composed: string, inherited: string | undefined) {
  const doc = parseDocument(composed, { logLevel: "silent", prettyErrors: false });
  if (doc.errors.length || !isSeq(doc.contents)) throw unreadable();
  const rows: Array<YAMLMap<unknown, unknown>> = doc.contents.items.flatMap((row) =>
    isMap(row) ? [row] : [],
  );
  const config = (id: string, name: string) => {
    const matches = rows.filter((row) => row.get("id") === id);
    const row = matches.length === 1 ? matches[0] : undefined;
    const body = row?.get("config");
    if (
      !row ||
      row.get("name") !== `@deepseek-ai/${name}` ||
      (row.has("disabled") && row.get("disabled") !== false) ||
      !isMap(body)
    )
      throw unreadable();
    return body;
  };
  const rawMode = config("sandbox-policy", "dsh-sandbox-policy").get("mode");
  const rawApproval = config("approval", "dsh-user-approval").get("policy");
  const preset = config("permission", "dsh-permission-presets");
  const fallback = inherited ?? "workspace-write";
  const mode = rawMode === stockMode ? fallback : rawMode;
  const approval =
    rawApproval === stockApproval
      ? fallback === "danger-full-access"
        ? "never"
        : "ask"
      : rawApproval;
  if (!isSandbox(mode) || (approval !== "ask" && approval !== "never")) throw unreadable();
  if (!preset.has("defaultPreset")) return { mode, approval } as const;
  const table = preset.get("presets");
  const selected = isMap(table) ? table.get(preset.get("defaultPreset")) : undefined;
  if (!isMap(selected)) throw unreadable();
  const selectedMode = selected.get("sandbox"),
    selectedApproval = selected.get("approval");
  if (!isSandbox(selectedMode) || (selectedApproval !== "ask" && selectedApproval !== "never"))
    throw unreadable();
  const narrower =
    mode === "read-only" || selectedMode === "read-only"
      ? "read-only"
      : mode === "workspace-write" || selectedMode === "workspace-write"
        ? "workspace-write"
        : "danger-full-access";
  return {
    mode: narrower,
    approval: approval === "never" || selectedApproval === "never" ? "never" : "ask",
  } as const;
}

export const prepareDshAcpxPolicy = Effect.fn("Weave.prepareDshAcpxPolicy")(function* (
  command: { readonly file: string; readonly args: ReadonlyArray<string> },
  env: Record<string, string>,
  cwd: string,
  policy: ProviderAdapterV2RuntimePolicy,
) {
  const ceiling = dshAcpxCeiling(policy);
  const explicitSandbox = policy.sandboxPolicy;
  if (
    explicitSandbox !== undefined &&
    (typeof explicitSandbox !== "object" ||
      !explicitSandbox ||
      !("type" in explicitSandbox) ||
      !["readOnly", "workspaceWrite", "dangerFullAccess"].includes(String(explicitSandbox.type)) ||
      Object.keys(explicitSandbox).some((key) => key !== "type"))
  )
    return yield* new DshSandboxPolicyError({
      detail: "DSH 不支持此宿主沙箱策略中的附加限制，请选择能执行该策略的提供方。",
    });
  if (ceiling === "danger-full-access" && !forbidsEscalation(policy))
    return { command, env, scope: "native" };
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // A profile can set a narrower sandbox than Weave. Inspect the composed tree before
  // capping it, so a workspace-write request never promotes an existing read-only profile.
  const native = yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* spawner.spawn(
        ChildProcess.make(command.file, [...command.args, "--dump-config"], {
          cwd,
          env,
          extendEnv: false,
          shell: false,
          stderr: "ignore",
        }),
      );
      const [output, code] = yield* Effect.all(
        [
          collectUint8StreamText({ stream: child.stdout, maxBytes: 2 * 1024 * 1024 }),
          child.exitCode,
        ],
        { concurrency: "unbounded" },
      );
      if (Number(code) !== 0 || output.truncated) return yield* unreadable();
      return yield* Effect.try({
        try: () => inspectDshAcpxSandbox(output.text, env.DSH_PERMISSION_MODE),
        catch: unreadable,
      });
    }),
  ).pipe(Effect.timeout("20 seconds"), Effect.mapError(unreadable));
  const mode =
    ceiling === "read-only" || native.mode === "read-only"
      ? "read-only"
      : ceiling === "workspace-write" || native.mode === "workspace-write"
        ? "workspace-write"
        : "danger-full-access";
  const approval = forbidsEscalation(policy) ? "never" : native.approval;
  const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "weave-dsh-permissions-" });
  const overlay = path.join(directory, "policy.json");
  const rows = [
    { id: "sandbox-policy", config: { mode, workspaceRoot: cwd } },
    { id: "approval", config: { policy: approval } },
    {
      id: "permission",
      config: { presets: { weave: { sandbox: mode, approval } }, defaultPreset: "weave" },
    },
  ];
  yield* fileSystem.writeFileString(overlay, yield* encodePatch(rows), { flag: "wx", mode: 0o600 });
  return {
    command: { file: command.file, args: [...command.args, "--patch", overlay] },
    env: { ...env, DSH_PERMISSION_MODE: mode },
    scope: `${mode}-${approval}`,
  };
});
