import * as NodeURL from "node:url";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Layer from "effect/Layer";
import * as AcpErrors from "effect-acp/errors";
import * as AcpRuntime from "@t3tools/provider-acp/server/AcpSessionRuntime";
import { AcpProviderCapabilitiesV2, makeAcpAdapterV2 } from "@t3tools/provider-acp/server/adapter";
import { dshAcpxPolicyKey, prepareDshAcpxPolicy } from "@t3tools/provider-acp-registry/server";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { ProviderHost } from "@t3tools/provider-core/server/ProviderHost";
import type { ProviderInstance } from "@t3tools/provider-core/server/driver";
import { resolveSelfInvocation } from "@t3tools/shared/nodeRuntime";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveInstanceAcpxHarness } from "./AcpxHarness.ts";
import {
  antigravityPermissionDisposition,
  antigravityPermissionMode,
  antigravitySessionMode,
} from "./acp/AntigravityAcpSupport.ts";
import { antigravityApprovalOptions } from "./acp/AntigravityProtocol.ts";

const encodeLaunch = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export const withWeaveAcpx = Effect.fn("withWeaveAcpx")(function* (instance: ProviderInstance) {
  const native = instance.orchestrationAdapter;
  const host = yield* ProviderHost;
  const self = yield* resolveSelfInvocation();
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const env = yield* HostProcess.Environment;
  const command = yield* HostProcess.ExecutablePath;
  const candidates = env.WEAVE_ACPX_AGENT
    ? [env.WEAVE_ACPX_AGENT]
    : (import.meta.url.endsWith(".ts")
        ? ["../../../../packaging/acpx/agent.mjs"]
        : ["../acpx/agent.mjs", "../../../packaging/acpx/agent.mjs"]
      ).map((relative) => NodeURL.fileURLToPath(new URL(relative, import.meta.url)));
  const makeAdapter = makeAcpAdapterV2({
    instanceId: instance.instanceId,
    selfInvocation: self,
    flavor: {
      driver: instance.driverKind,
      capabilities: AcpProviderCapabilitiesV2,
      ...(instance.driverKind === "codex"
        ? { ownedModelOptionIds: ["reasoningEffort", "fastMode", "serviceTier"] }
        : {}),
      ...(instance.driverKind === "antigravity"
        ? {
            permissionDisposition: antigravityPermissionDisposition,
            approvalOptions: antigravityApprovalOptions,
          }
        : {}),
      // Codex's interactive Plan mode asks a human to switch to implementation after each reply.
      // This planner stays in its native read-only sandbox; implementation belongs to another thread.
      nativePlanMode: instance.driverKind !== "codex",
      // The bridge applies the selected harness-specific model and options during the handshake.
      applyModelSelection: ({ modelSelection, runtime }) =>
        runtime.setSessionModel(modelSelection.model).pipe(Effect.as(modelSelection.model)),
      sessionModeForPolicy: (policy) => {
        if (instance.driverKind === "codex") {
          if (policy.interactionMode === "plan" || policy.runtimeMode === "approval-required")
            return "read-only";
          return policy.runtimeMode === "full-access" ? "agent-full-access" : "workspace-write";
        }
        if (instance.driverKind === "claudeAgent") {
          if (policy.interactionMode === "plan") return "plan";
          return policy.runtimeMode === "auto-accept-edits" ? "acceptEdits" : "default";
        }
        if (instance.driverKind === "antigravity")
          return policy.interactionMode === "plan"
            ? "default"
            : antigravityPermissionMode(policy.runtimeMode);
        return undefined;
      },
      lockSessionModeToPolicy: true,
      makeRuntime: Effect.fn("WeaveAcpxAdapter.makeRuntime")(function* (input) {
        const session = input.acpxThread;
        if (!session)
          return yield* new AcpErrors.AcpSpawnError({
            command: "acpx",
            cause: new Error("Missing acpx thread selection."),
          });
        const launch = yield* resolveInstanceAcpxHarness(
          instance,
          input.cwd,
          session.modelSelection,
        ).pipe(Effect.mapError((cause) => new AcpErrors.AcpSpawnError({ command: "acpx", cause })));
        const { processEnvironment, ...runtime } = input;
        let agent: string | undefined;
        for (const candidate of candidates)
          if (yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false))) {
            agent = candidate;
            break;
          }
        if (!agent) {
          return yield* new AcpErrors.AcpSpawnError({
            command: "acpx",
            cause: new Error(
              "Missing Weave acpx runtime. Reinstall Lemon Studio or install packaging/acpx dependencies.",
            ),
          });
        }
        const harnessEnv = Object.fromEntries(
          Object.entries({ ...launch.harness.env, ...processEnvironment }).filter(
            (pair): pair is [string, string] => typeof pair[1] === "string",
          ),
        );
        const sandbox =
          instance.acpxProcessSandbox === "dsh"
            ? yield* prepareDshAcpxPolicy(
                launch.harness.command,
                harnessEnv,
                input.cwd,
                input.runtimePolicy,
              ).pipe(
                Effect.provideService(FileSystem.FileSystem, fs),
                Effect.provideService(Path.Path, path),
                Effect.mapError(
                  (cause) => new AcpErrors.AcpSpawnError({ command: "DeepSeek Harness", cause }),
                ),
              )
            : { command: launch.harness.command, env: harnessEnv, scope: undefined };
        const env = {
          ...sandbox.env,
          WEAVE_ACPX_LAUNCH: yield* encodeLaunch({
            agent: launch.harness.agent,
            command: sandbox.command,
            stateDir: path.join(host.paths.stateDir, "weave-acpx"),
            thread: [
              encodeURIComponent(instance.instanceId),
              encodeURIComponent(session.threadId),
              ...(sandbox.scope ? [sandbox.scope] : []),
            ].join("/"),
            cwd: input.cwd,
            selectedModel: session.modelSelection.model,
            model: launch.model,
            options: launch.configOptions,
          }).pipe(
            Effect.mapError((cause) => new AcpErrors.AcpSpawnError({ command: "acpx", cause })),
          ),
        };
        const context = yield* Layer.build(
          AcpRuntime.layer({
            ...runtime,
            spawn: { command, args: [agent], env, extendEnv: false },
            resumeMethod: "resume",
            interruptPromptOnCancel: true,
          }),
        );
        const service = yield* AcpRuntime.AcpSessionRuntime.pipe(Effect.provide(context));
        if (instance.driverKind !== "antigravity") return service;
        return {
          ...service,
          setMode: (modeId: string) =>
            service.getModeState.pipe(
              Effect.flatMap((modes) => {
                const selected = antigravitySessionMode(modeId, modes);
                return modes?.currentModeId === selected
                  ? Effect.succeed({})
                  : service.setMode(selected);
              }),
            ),
        };
      }),
    },
  });
  const services = yield* Effect.context<Effect.Services<typeof makeAdapter>>();
  const adapter = yield* Effect.cached(makeAdapter.pipe(Effect.provideContext(services)));
  return {
    ...instance,
    orchestrationAdapter: {
      ...native,
      getCapabilities: (selection) =>
        selection?.agentBackend === "acpx"
          ? Effect.succeed(AcpProviderCapabilitiesV2)
          : native.getCapabilities(selection),
      planSelectionTransition: (input) =>
        input.current.agentBackend !== input.target.agentBackend
          ? Effect.succeed({ type: "create_with_handoff" as const })
          : input.target.agentBackend === "acpx"
            ? Effect.succeed({ type: "restart_session" as const })
            : native.planSelectionTransition(input),
      openSession: (input) => {
        if (input.modelSelection.agentBackend !== "acpx") return native.openSession(input);
        if (!instance.resolveAcpxHarness)
          return Effect.fail(
            new ProviderAdapter.ProviderAdapterOpenSessionError({
              driver: native.driver,
              providerSessionId: input.providerSessionId,
              cause: new Error(
                "This provider has no acpx launch configuration. Select T3 Code in collaboration settings.",
              ),
            }),
          );
        return adapter.pipe(
          Effect.flatMap((value) => value.openSession(input)),
          Effect.map((session) => {
            if (instance.acpxProcessSandbox !== "dsh") return session;
            return {
              ...session,
              startTurn: (turn: ProviderAdapter.ProviderAdapterV2TurnInput) =>
                dshAcpxPolicyKey(input.runtimePolicy) === dshAcpxPolicyKey(turn.runtimePolicy)
                  ? session.startTurn(turn)
                  : Effect.fail(
                      new ProviderAdapter.ProviderAdapterProtocolError({
                        driver: native.driver,
                        detail: "DSH 在启动时绑定文件权限。请使用新协作线程来切换规划和执行权限",
                      }),
                    ),
            };
          }),
        );
      },
    },
  } satisfies ProviderInstance;
});
