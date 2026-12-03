import { expect, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  type ModelSelection,
} from "@t3tools/contracts";
import { AcpProviderCapabilitiesV2 } from "@t3tools/provider-acp/server/adapter";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Effect from "effect/Effect";
import { CodexProviderCapabilitiesV2 } from "./Adapters/CodexAdapterV2.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "./testkit/ProviderReplayHarness.ts";

const instanceId = ProviderInstanceId.make("codex");
const selection = { instanceId, model: "fixture-model" } satisfies ModelSelection;
const acpx = { ...selection, agentBackend: "acpx" } satisfies ModelSelection;
const driver = ProviderDriverKind.make("codex");
const adapter = {
  instanceId,
  driver,
  getCapabilities: (model?: ModelSelection) =>
    Effect.succeed(
      model?.agentBackend === "acpx" ? AcpProviderCapabilitiesV2 : CodexProviderCapabilitiesV2,
    ),
  planSelectionTransition: (input) =>
    Effect.succeed(
      input.current.agentBackend !== input.target.agentBackend
        ? { type: "create_with_handoff" as const }
        : { type: "apply_on_next_turn" as const },
    ),
  openSession: () =>
    Effect.die("The regression exercises session allocation before the effect worker starts"),
} satisfies ProviderAdapter.ProviderAdapterV2["Service"];
const testLayer = ProviderReplayHarness.layerWithRegistry(
  { name: "agent-backend-session-allocation" },
  ProviderAdapterRegistry.layerFromAdapters([adapter]),
  { runEffectWorker: false },
);

it.effect(
  "assigns isolated sessions to planner and worker on acpx while keeping native Codex sessions shared",
  () =>
    Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const start = Effect.fnUntraced(function* (id: string, modelSelection: ModelSelection) {
        const threadId = ThreadId.make(id);
        yield* orchestrator.dispatch({
          type: "thread.create",
          commandId: CommandId.make("create-" + id),
          threadId,
          projectId: ProjectId.make("fixture"),
          title: id,
          modelSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: null,
          createdBy: "user",
          creationSource: "web",
        });
        yield* orchestrator.dispatch({
          type: "message.dispatch",
          commandId: CommandId.make("start-" + id),
          threadId,
          messageId: MessageId.make("message-" + id),
          text: "Run",
          attachments: [],
          modelSelection,
          dispatchMode: { type: "start_immediately" },
          createdBy: "user",
          creationSource: "web",
        });
        const projection = yield* orchestrator.getThreadProjection(threadId);
        const sessionId = projection.providerThreads[0]?.providerSessionId;
        expect(sessionId).toBeTruthy();
        return sessionId;
      });
      const planner = yield* start("planner", acpx);
      const worker = yield* start("worker", acpx);
      const native = yield* start("native", selection);
      expect(planner).not.toEqual(worker);
      expect(planner).not.toEqual(native);
      expect(yield* start("other-native", selection)).toEqual(native);
      const threadId = ThreadId.make("native");
      const switchAfterPickerUpdate = Effect.fnUntraced(function* (
        key: string,
        modelSelection: ModelSelection,
      ) {
        const previous = (yield* orchestrator.getThreadProjection(threadId)).runs.at(-1)!;
        yield* orchestrator.dispatch({
          type: "run.interrupt",
          commandId: CommandId.make("interrupt-" + key),
          threadId,
          runId: previous.id,
        });
        yield* orchestrator.dispatch({
          type: "thread.model-selection.set",
          commandId: CommandId.make("select-" + key),
          threadId,
          modelSelection,
        });
        yield* orchestrator.dispatch({
          type: "message.dispatch",
          commandId: CommandId.make("send-" + key),
          threadId,
          messageId: MessageId.make(key),
          text: key,
          attachments: [],
          modelSelection,
          dispatchMode: { type: "start_immediately" },
          createdBy: "user",
          creationSource: "web",
        });
        const next = yield* orchestrator.getThreadProjection(threadId);
        return next.providerThreads.find(
          (thread) => thread.id === next.runs.at(-1)!.providerThreadId,
        )?.providerSessionId;
      });
      const switched = yield* switchAfterPickerUpdate("native-to-acpx", acpx);
      expect(switched).toBeTruthy();
      expect(switched).not.toEqual(native);
      expect(yield* switchAfterPickerUpdate("acpx-to-native", selection)).toEqual(native);
    }).pipe(Effect.provide(testLayer)),
);
