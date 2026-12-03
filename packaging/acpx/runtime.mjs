import * as NodeProcess from "node:process";
import { createAcpRuntime, createAgentRegistry, createFileSessionStore } from "acpx/runtime";

function preparedEnvironment(env) {
  if (!env) throw new Error("A prepared harness environment is required.");
  const normalize = NodeProcess.platform === "win32" ? (key) => key.toUpperCase() : (key) => key;
  const selected = new Map(Object.entries(env).map(([key, value]) => [normalize(key), value]));
  const omitted = Object.keys(NodeProcess.env).filter((key) => !selected.has(normalize(key)));
  // acpx always inherits ACPX_AUTH_* grants, even when they appear in its block list.
  if (
    Object.entries(NodeProcess.env).some(
      ([key, value]) =>
        normalize(key).startsWith("ACPX_AUTH_") && selected.get(normalize(key)) !== value,
    )
  ) {
    throw new Error("Launch this harness without the unrelated ACPX_AUTH_* credentials.");
  }
  return {
    agentProcessEnv: { ...env },
    agentProcessEnvAllow: [],
    agentProcessEnvBlock: omitted,
  };
}

// The runtime can reuse an on-disk session before reconnecting to its ACP process.
function savedSetup(record) {
  const snapshot = record?.acpx;
  const ids = snapshot?.available_models;
  return {
    ...(snapshot?.config_options ? { configOptions: snapshot.config_options } : {}),
    ...(snapshot?.current_model_id && ids
      ? {
          models: {
            currentModelId: snapshot.current_model_id,
            availableModels: ids.map((modelId) => ({
              modelId,
              name: snapshot.available_model_names?.[modelId] ?? modelId,
            })),
          },
        }
      : {}),
  };
}

function bridgePermission(handler) {
  return async ({ raw }, { signal }) => {
    if (signal.aborted || !handler) return { outcome: "cancel" };
    const answer = (await handler(raw, signal))?.outcome;
    if (
      !signal.aborted &&
      answer?.outcome === "selected" &&
      raw.options.some((option) => option.optionId === answer.optionId)
    ) {
      return { outcome: "selected", optionId: answer.optionId };
    }
    return { outcome: "cancel" };
  };
}

function controlsHostPolicy(name = "") {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (
    [
      "mode",
      "sessionmode",
      "collaborationmode",
      "interactionmode",
      "runtimemode",
      "accessmode",
      "planmode",
    ].includes(key) ||
    /sandbox|permission|approval|autoapprove|allowedtools|disallowedtools|toolpolicy|trustpolicy|fullaccess/.test(
      key,
    )
  );
}

async function promptResult(turn, onEvent) {
  let output = "";
  try {
    for await (const event of turn.events) {
      if (event.type === "text_delta" && event.stream !== "thought") output += event.text;
      onEvent?.(event);
    }
  } catch (error) {
    await turn.cancel().catch(() => {});
    throw error;
  }
  const result = await turn.result;
  if (result.status === "failed") throw new Error(result.error.message);
  const stopReason = result.status === "cancelled" ? "cancelled" : result.stopReason;
  if (!stopReason) throw new Error("The ACP harness omitted its turn stop reason.");
  return { text: output, stopReason, ...(result._meta ? { _meta: result._meta } : {}) };
}

export async function openWeaveAcpxSession({
  harness,
  cwd,
  stateDir,
  sessionKey,
  resumeSessionId,
  model,
  configOptions = [],
  mcpServers = [],
  onSessionUpdate,
  onPermissionRequest,
  onElicitation,
  elicitationModes = ["form"],
  signal,
}) {
  signal?.throwIfAborted();
  const { agent, command, env } = harness;
  if (!command?.file || !Array.isArray(command.args)) {
    throw new Error("A resolved ACP harness executable and arguments are required.");
  }
  const pending = new Map();
  let initialization;
  let setup = {};
  const store = createFileSessionStore({ stateDir });
  const runtime = createAcpRuntime({
    cwd,
    sessionStore: store,
    agentRegistry: createAgentRegistry({ overrides: { [agent]: [command.file, ...command.args] } }),
    ...preparedEnvironment(env),
    mcpServers,
    permissionMode: "deny-all",
    nonInteractivePermissions: "deny",
    onPermissionRequest: bridgePermission(onPermissionRequest),
    ...(onElicitation ? { elicitationModes } : {}),
    // Harness tools retain their own sandbox. Never grant separate, unmediated host callbacks.
    fs: false,
    terminal: false,
    onAcpMessage(direction, message) {
      if (direction === "outbound") {
        if (
          message.method === "initialize" ||
          message.method === "session/new" ||
          message.method === "session/load" ||
          message.method === "session/resume" ||
          message.method === "session/set_config_option"
        ) {
          pending.set(message.id, message.method);
        }
        return;
      }
      if (message.method === "session/update") {
        const { update } = message.params;
        if (update.sessionUpdate === "config_option_update") {
          setup = { ...setup, configOptions: update.configOptions };
        } else if (update.sessionUpdate === "current_mode_update" && setup.modes) {
          setup = { ...setup, modes: { ...setup.modes, currentModeId: update.currentModeId } };
        }
        onSessionUpdate?.(message.params);
      } else if (!message.method && pending.has(message.id)) {
        const method = pending.get(message.id);
        pending.delete(message.id);
        if (message.result && method === "initialize") initialization = message.result;
        else if (message.result) setup = { ...setup, ...message.result };
      }
    },
  });
  const abortStartup = () => {
    void runtime.shutdown().catch(() => {});
  };
  signal?.addEventListener("abort", abortStartup, { once: true });
  try {
    const existing = await runtime.findSession({ sessionKey, agent });
    signal?.throwIfAborted();
    if (resumeSessionId && existing?.backendSessionId !== resumeSessionId) {
      throw new Error("The saved ACP session does not belong to this harness session key.");
    }
    const exactId = resumeSessionId ?? existing?.backendSessionId;
    const handle = await runtime.ensureSession({
      agent,
      cwd,
      sessionKey,
      mode: "persistent",
      ...(exactId ? { resumeSessionId: exactId } : {}),
      ...(model ? { sessionOptions: { model } } : {}),
    });
    signal?.throwIfAborted();
    const sessionId = handle.backendSessionId;
    if (!sessionId || (exactId && sessionId !== exactId)) {
      throw new Error("The ACP harness did not return the requested persistent session.");
    }
    if (handle.acpxRecordId) {
      const record = await store.load(handle.acpxRecordId);
      setup = { ...savedSetup(record), ...setup, sessionId };
      if (!initialization && record?.protocolVersion && record.agentCapabilities) {
        initialization = {
          protocolVersion: record.protocolVersion,
          agentCapabilities: record.agentCapabilities,
        };
      }
    }
    const setModel = async (value, controlSignal) => {
      await runtime.setModel({ handle, model: value, signal: controlSignal });
      if (setup.models) setup = { ...setup, models: { ...setup.models, currentModelId: value } };
    };
    const setConfigOption = async (key, value, controlSignal) => {
      const advertised = setup.configOptions?.find((option) => option.id === key);
      if (advertised?.type === "boolean") {
        if (String(advertised.currentValue) === String(value))
          return { configOptions: setup.configOptions };
        throw new Error(
          `acpx 0.23.0 cannot change native boolean option "${key}" in this harness.`,
        );
      }
      let selected = String(value);
      if (advertised && (selected === "true" || selected === "false")) {
        const choices = advertised.options.flatMap((option) => option.options ?? [option]);
        const alternate = selected === "true" ? "on" : "off";
        if (
          !choices.some(({ value }) => value === selected) &&
          choices.some(({ value }) => value === alternate)
        )
          selected = alternate;
      }
      const response = await runtime.setConfigOption({
        handle,
        key,
        value: selected,
        signal: controlSignal,
      });
      if (response?.configOptions) setup = { ...setup, configOptions: response.configOptions };
      return response;
    };
    if (model) await setModel(model, signal);
    for (const { key, value } of configOptions) {
      const option = setup.configOptions?.find((entry) => entry.id === key);
      if (controlsHostPolicy(key) || controlsHostPolicy(option?.category)) {
        throw new Error(`ACP option "${key}" is controlled by the host's execution policy.`);
      }
      await setConfigOption(key, value, signal);
    }
    signal?.throwIfAborted();
    let activeTurn;
    return {
      sessionId,
      get initialization() {
        return initialization;
      },
      get setup() {
        return setup;
      },
      setModel,
      setConfigOption,
      async setMode(mode, controlSignal) {
        await runtime.setMode({ handle, mode, signal: controlSignal });
        if (setup.modes) setup = { ...setup, modes: { ...setup.modes, currentModeId: mode } };
      },
      async prompt({ text, requestId, signal: turnSignal, attachments, onEvent }) {
        turnSignal?.throwIfAborted();
        if (activeTurn) throw new Error("An ACP prompt is already active in this session.");
        activeTurn = runtime.startTurn({
          handle,
          mode: "prompt",
          text,
          requestId,
          attachments,
          signal: turnSignal,
          ...(onElicitation
            ? { onElicitation: (raw, context) => onElicitation(raw, context.signal) }
            : {}),
        });
        try {
          return await promptResult(activeTurn, onEvent);
        } finally {
          activeTurn = undefined;
        }
      },
      cancel: async () => {
        await activeTurn?.cancel({ reason: "Cancelled by host" });
      },
      shutdown: () => runtime.shutdown(),
    };
  } catch (error) {
    await runtime.shutdown();
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener("abort", abortStartup);
  }
}
