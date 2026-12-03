import {
  ANTIGRAVITY_DEFAULT_MODEL,
  ProviderDriverKind,
  ProviderInstanceId,
  type CodexSettings,
  type ModelSelection,
} from "@t3tools/contracts";
import type { ProviderInstance } from "@t3tools/provider-core/server/driver";
import { ProviderDriverError } from "@t3tools/provider-core/server/errors";
import { tokenizeCliArgs } from "@t3tools/shared/cliArgs";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveCommandPath } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { parse as parseToml } from "smol-toml";
import { resolveCodexLaunchArgs } from "./codexLaunchArgs.ts";

function object(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

function mergeConfig(target: Record<string, unknown>, overrides: Record<string, unknown>) {
  for (const [key, value] of Object.entries(overrides)) {
    const existing = Object.hasOwn(target, key) ? target[key] : undefined;
    if (object(existing) && object(value)) mergeConfig(existing, value);
    else
      Object.defineProperty(target, key, {
        value,
        configurable: true,
        enumerable: true,
        writable: true,
      });
  }
}

/** codex-acp accepts the app-server's config object via CODEX_CONFIG. Keep CLI quoting and typed TOML values. */
function codexAcpxConfig(environment: NodeJS.ProcessEnv, launchArgs: string) {
  const argv = tokenizeCliArgs(resolveCodexLaunchArgs(launchArgs, environment));
  if (!argv.length) return environment.CODEX_CONFIG;
  const config: unknown = JSON.parse(environment.CODEX_CONFIG || "{}");
  if (!object(config)) throw new Error("Invalid CODEX_CONFIG");
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index]!;
    const match = /^(--config|-c|--enable|--disable|--profile|-p)(?:=(.*))?$/su.exec(token);
    if (!match) throw new Error("Unsupported Codex startup option");
    const value = match[2] ?? argv[++index];
    if (!value) throw new Error("Missing Codex startup option value");
    switch (match[1]) {
      case "--profile":
      case "-p":
        config.profile = value;
        break;
      case "--enable":
      case "--disable":
        mergeConfig(config, { features: { [value]: match[1] === "--enable" } });
        break;
      default: {
        const assignment = value.indexOf("=");
        if (assignment < 1) throw new Error("Invalid Codex config override");
        try {
          mergeConfig(config, parseToml(value));
        } catch {
          // Codex treats a standalone, unquoted CLI value as a string if it is not TOML.
          mergeConfig(
            config,
            parseToml(value.slice(0, assignment + 1) + JSON.stringify(value.slice(assignment + 1))),
          );
        }
      }
    }
  }
  return JSON.stringify(config);
}

const adapterPackages = {
  codex: { variable: "WEAVE_CODEX_ACP_CLI", name: "codex-acp" },
  claude: { variable: "WEAVE_CLAUDE_ACP_CLI", name: "claude-agent-acp" },
} as const;

export const bundledAcpxAdapter = Effect.fn("AcpxHarness.bundledAdapter")(function* (
  agent: keyof typeof adapterPackages,
  instanceId: ProviderInstanceId,
  driver: ProviderDriverKind,
) {
  const descriptor = adapterPackages[agent];
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const host = yield* HostProcess.Environment;
  const root = path.resolve(
    import.meta.dirname,
    import.meta.url.endsWith(".ts") ? "../../../.." : "../../..",
  );
  const adapterPath = path.join(
    "acpx",
    "node_modules",
    "@agentclientprotocol",
    descriptor.name,
    "dist",
    "index.js",
  );
  const explicit = host[descriptor.variable];
  const candidates =
    explicit === undefined
      ? [
          path.resolve(import.meta.dirname, "..", adapterPath),
          path.join(root, "packaging", adapterPath),
        ]
      : [explicit];
  const entry = yield* Effect.findFirst(candidates, (candidate) =>
    path.isAbsolute(candidate)
      ? fs.exists(candidate).pipe(Effect.orElseSucceed(() => false))
      : Effect.succeed(false),
  );
  if (entry._tag === "None") {
    return yield* new ProviderDriverError({
      driver,
      instanceId,
      detail:
        "找不到锁定版本的 ACP 适配器。请重新安装 Weave Studio，源码版请先在 packaging/acpx 运行 npm ci。",
    });
  }
  const executable = (yield* HostProcess.IsExecutable)
    ? yield* resolveCommandPath("node", { env: host })
    : yield* HostProcess.ExecutablePath;
  if (!executable)
    return yield* new ProviderDriverError({
      driver,
      instanceId,
      detail: "运行 ACP 适配器需要 Node.js。",
    });
  return { file: executable, args: [entry.value] };
});

export function codexAcpxEnvironment(
  config: { readonly binaryPath: string; readonly homePath: string; readonly launchArgs: string },
  env: NodeJS.ProcessEnv,
  selection?: ModelSelection,
) {
  const raw = codexAcpxConfig(env, config.launchArgs);
  const overrides: unknown = JSON.parse(raw || "{}");
  if (!object(overrides)) throw new Error("Invalid Codex settings");
  const tier = selection?.options?.find((option) => option.id === "serviceTier")?.value;
  if (typeof tier === "string") overrides.service_tier = tier;
  return {
    ...env,
    CODEX_PATH: config.binaryPath,
    ...(config.homePath ? { CODEX_HOME: config.homePath } : {}),
    ...(Object.keys(overrides).length ? { CODEX_CONFIG: JSON.stringify(overrides) } : {}),
    ...(typeof overrides.model_provider === "string"
      ? { MODEL_PROVIDER: overrides.model_provider }
      : {}),
  };
}

export const prepareCodexAcpx = Effect.fn("AcpxHarness.codex")(function* (
  instanceId: ProviderInstanceId,
  config: CodexSettings,
  env: NodeJS.ProcessEnv,
  selection: ModelSelection,
) {
  const driver = ProviderDriverKind.make("codex");
  const command = yield* bundledAcpxAdapter("codex", instanceId, driver);
  const binaryPath = yield* resolveCommandPath(config.binaryPath, { env });
  if (!binaryPath)
    return yield* new ProviderDriverError({
      driver,
      instanceId,
      detail: "找不到这个实例配置的 Codex 可执行文件。请检查可执行文件路径。",
    });
  const child = yield* Effect.try({
    try: () => codexAcpxEnvironment({ ...config, binaryPath }, env, selection),
    catch: () =>
      new ProviderDriverError({
        driver,
        instanceId,
        detail:
          "acpx 无法应用这个实例的 Codex 启动参数。支持 -c、--config、--profile、--enable 和 --disable。请检查配置或选择原生后端。",
      }),
  });
  return { agent: "codex", command, env: child };
});

export const resolveInstanceAcpxHarness = Effect.fn("AcpxHarness.resolveInstance")(function* (
  instance: Pick<ProviderInstance, "instanceId" | "driverKind" | "enabled" | "resolveAcpxHarness">,
  cwd: string,
  selection: ModelSelection,
) {
  if (
    selection.instanceId !== instance.instanceId ||
    !instance.enabled ||
    !instance.resolveAcpxHarness
  ) {
    return yield* new ProviderDriverError({
      driver: instance.driverKind,
      instanceId: instance.instanceId,
      detail: "这个提供方实例当前无法通过 acpx 启动。可以选择原生后端或其他已启用的 ACP 提供方。",
    });
  }
  const { model, env, ...command } = yield* instance.resolveAcpxHarness(cwd, selection);
  const configOptions = (selection.options ?? []).flatMap(({ id, value }) => {
    if (instance.driverKind === "codex" && id === "serviceTier") return [];
    if (instance.driverKind === "codex" && id === "reasoningEffort")
      return [{ key: "reasoning_effort", value: String(value) }];
    if (
      (instance.driverKind === "codex" || instance.driverKind === "claudeAgent") &&
      id === "fastMode"
    )
      return [
        { key: instance.driverKind === "codex" ? "fast-mode" : "fast", value: String(value) },
      ];
    return [{ key: id, value: String(value) }];
  });
  return {
    harness: {
      ...command,
      env: Object.fromEntries(
        Object.entries(env).filter((pair): pair is [string, string] => typeof pair[1] === "string"),
      ),
    },
    ...(instance.driverKind === "antigravity" && selection.model === ANTIGRAVITY_DEFAULT_MODEL
      ? {}
      : { model: model ?? selection.model }),
    configOptions,
  };
});
