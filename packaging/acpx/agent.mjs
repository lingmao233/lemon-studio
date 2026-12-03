import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import * as NodeURL from "node:url";

const signature = "Weave Studio · acpx";
const targetKey = "WEAVE_ACPX_TARGET";
const launchKey = "WEAVE_ACPX_LAUNCH";

function consume(key) {
  const value = process.env[key];
  delete process.env[key];
  if (!value) throw new Error("Missing Weave acpx launch configuration.");
  return JSON.parse(value);
}

// Only this stable command is recorded by acpx. Private provider arguments stay in the child environment.
function startHarness() {
  const { file, args } = consume(targetKey);
  const child = NodeChildProcess.spawn(file, args, {
    stdio: "inherit",
    windowsHide: true,
    shell: false,
  });
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => child.kill(sig));
  child.once("error", (error) => {
    process.stderr.write(`Cannot start harness (${error.code}).\n`);
    process.exitCode = 1;
  });
  child.once("exit", (code) => {
    process.exitCode = code ?? 1;
  });
}

async function serve() {
  const launch = consume(launchKey);
  const { openWeaveAcpxSession } = await import("./runtime.mjs");
  const input = NodeReadline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
    terminal: false,
  });
  const pending = new Map();
  const dispatching = new Set();
  const lifetime = new AbortController();
  const disconnected = Promise.withResolvers();
  let clientCapabilities;
  let requestNumber = 0;
  let session;
  let opening = false;
  let prompt;
  let selectedModel;
  const write = (message) => {
    if (!lifetime.signal.aborted)
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  };
  const notify = (method, params) => write({ method, params });
  async function ask(method, params, signal) {
    signal?.throwIfAborted();
    const id = "acpx-" + ++requestNumber;
    let abort;
    try {
      return await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        abort = () => {
          notify("$/cancel_request", { requestId: id });
          reject(new Error("Request cancelled."));
        };
        signal?.addEventListener("abort", abort, { once: true });
        write({ id, method, params });
      });
    } finally {
      pending.delete(id);
      if (abort) signal?.removeEventListener("abort", abort);
    }
  }
  function active(params) {
    if (!session || params.sessionId !== session.sessionId)
      throw new Error("Unknown acpx session.");
    return session;
  }
  async function open(params, resume) {
    if (opening || prompt) throw new Error("An acpx session operation is already in progress.");
    if (NodePath.relative(launch.cwd, params.cwd) !== "")
      throw new Error("Workspace differs from the selected project.");
    opening = true;
    try {
      if (session) {
        if (!resume || params.sessionId !== session.sessionId)
          throw new Error("This bridge owns one thread.");
        await session.shutdown();
        session = undefined;
      }
      const env = { ...process.env, [targetKey]: JSON.stringify(launch.command) };
      session = await openWeaveAcpxSession({
        harness: {
          agent: launch.agent,
          command: {
            file: process.execPath,
            args: [NodeURL.fileURLToPath(import.meta.url), "--harness"],
          },
          env,
        },
        stateDir: launch.stateDir,
        cwd: launch.cwd,
        sessionKey: launch.thread,
        resumeSessionId: resume ? params.sessionId : undefined,
        model: launch.model,
        configOptions: launch.options,
        mcpServers: params.mcpServers ?? [],
        signal: lifetime.signal,
        onSessionUpdate: (update) => notify("session/update", update),
        onPermissionRequest: (request, signal) =>
          ask("session/request_permission", request, signal),
        ...(clientCapabilities?.elicitation
          ? {
              elicitationModes: ["form", "url"].filter(
                (mode) => clientCapabilities.elicitation[mode] != null,
              ),
              onElicitation: (request, signal) => ask("elicitation/create", request, signal),
            }
          : {}),
      });
      selectedModel = launch.model;
      return { ...session.setup, sessionId: session.sessionId };
    } finally {
      opening = false;
    }
  }
  async function dispatch({ method, params = {}, id }) {
    switch (method) {
      case "initialize":
        clientCapabilities = params.clientCapabilities ?? {};
        return {
          protocolVersion: 1,
          agentInfo: { name: "weave-acpx", title: signature, version: "0.23.0" },
          agentCapabilities: { sessionCapabilities: { resume: {} }, promptCapabilities: {} },
          authMethods: [],
        };
      case "session/new":
        return open(params, false);
      case "session/resume":
        return open(params, true);
      case "session/set_model": {
        const s = active(params);
        const model = params.modelId === launch.selectedModel ? launch.model : params.modelId;
        if (model && model !== selectedModel) {
          await s.setModel(model, lifetime.signal);
          selectedModel = model;
        }
        return {};
      }
      case "session/set_config_option": {
        const s = active(params);
        const result = await s.setConfigOption(params.configId, params.value, lifetime.signal);
        if (
          s.setup.configOptions?.some(
            (option) => option.id === params.configId && option.category === "model",
          )
        )
          selectedModel = params.value;
        return { configOptions: result?.configOptions ?? s.setup.configOptions ?? [] };
      }
      case "session/set_mode":
        await active(params).setMode(params.modeId, lifetime.signal);
        return {};
      case "session/prompt": {
        const s = active(params);
        if (prompt) throw new Error("An acpx turn is already active.");
        if (!Array.isArray(params.prompt) || params.prompt.some((p) => p.type !== "text"))
          throw new Error("Weave collaboration expects a text assignment.");
        const controller = new AbortController();
        prompt = { controller, requestId: id };
        try {
          const { stopReason, _meta } = await s.prompt({
            text: params.prompt.map((p) => p.text).join("\n"),
            requestId: String(id),
            signal: controller.signal,
          });
          return {
            stopReason: controller.signal.aborted ? "cancelled" : stopReason,
            ...(_meta ? { _meta } : {}),
          };
        } finally {
          prompt = undefined;
        }
      }
      case "session/cancel":
        active(params);
        prompt?.controller.abort();
        return {};
      case "$/cancel_request":
        if (prompt && params.requestId === prompt.requestId) prompt.controller.abort();
        return {};
      default:
        throw Object.assign(new Error("Unsupported ACP method: " + method), { code: -32601 });
    }
  }
  const processMessage = async (message) => {
    if (!message.method) {
      const waiting = pending.get(message.id);
      if (waiting) {
        if (message.error) waiting.reject(new Error(message.error.message));
        else waiting.resolve(message.result);
      }
      return;
    }
    try {
      const result = await dispatch(message);
      if (message.id != null) write({ id: message.id, result });
    } catch (error) {
      if (message.id != null)
        write({
          id: message.id,
          error: {
            code: typeof error.code === "number" ? error.code : -32603,
            message: error.message,
          },
        });
    }
  };
  const close = async () => {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    prompt?.controller.abort();
    for (const p of pending.values()) p.reject(new Error("Host disconnected."));
    input.close();
    process.stdin.destroy();
    try {
      await session?.shutdown();
      await Promise.allSettled(dispatching);
    } finally {
      disconnected.resolve();
    }
  };
  const disconnect = () => {
    void close().catch(() => {
      process.exitCode = 1;
    });
  };
  process.once("SIGTERM", disconnect);
  process.once("SIGINT", disconnect);
  process.stdout.once("error", disconnect);
  process.stdin.once("error", disconnect);
  input.once("close", disconnect);
  input.on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return write({ id: null, error: { code: -32700, message: "Invalid JSON." } });
    }
    if (message && typeof message === "object" && !lifetime.signal.aborted) {
      const task = processMessage(message);
      dispatching.add(task);
      void task.finally(() => dispatching.delete(task)).catch(disconnect);
    }
  });
  await disconnected.promise;
}

if (process.argv[2] === "--harness") startHarness();
else await serve();
