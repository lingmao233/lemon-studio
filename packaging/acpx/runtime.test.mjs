import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeEvents from "node:events";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import * as NodeTest from "node:test";
import * as NodeURL from "node:url";
import { openWeaveAcpxSession } from "./runtime.mjs";
// This real stdio peer lets the released acpx client exercise its own process, wire,
// permission and disk-session code, including concurrent cancellation and reconnect.
const serveFixture = async () => {
  const { createInterface } = await import("node:readline");
  const { randomUUID } = await import("node:crypto");
  const { writeFile } = await import("node:fs/promises");
  const send = (data) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
  const reply = (id, result) => send({ id, result });
  const update = (change) =>
    send({ method: "session/update", params: { sessionId, update: change } });
  let sessionId;
  let promptId;
  let model = "base";
  let effort = "low";
  let fastMode = "off";
  const config = () => [
    {
      id: "model",
      category: "model",
      name: "Model",
      type: "select",
      currentValue: model,
      options: ["base", "custom"].map((value) => ({ value, name: value })),
    },
    {
      id: "effort",
      category: "thought_level",
      name: "Effort",
      type: "select",
      currentValue: effort,
      options: ["low", "high"].map((value) => ({ value, name: value })),
    },
    {
      id: "fast-mode",
      name: "Fast",
      type: "select",
      currentValue: fastMode,
      options: ["off", "on"].map((value) => ({ value, name: value })),
    },
    {
      id: "trust",
      category: "permission",
      name: "Trust",
      type: "select",
      currentValue: "prompt",
      options: ["prompt", "full-access"].map((value) => ({ value, name: value })),
    },
  ];
  for await (const line of createInterface({ input: process.stdin })) {
    const msg = JSON.parse(line),
      { id, method, params } = msg;
    if (method === "initialize")
      reply(id, {
        protocolVersion: 1,
        agentInfo: { name: "weave-fixture", version: "1" },
        agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } },
      });
    else if (method === "session/new" || method === "session/load") {
      sessionId = params.sessionId ?? randomUUID();
      reply(id, {
        sessionId,
        configOptions: config(),
        _meta: {
          mcp: params.mcpServers?.map((server) => server.name),
          owner: process.ppid,
          pid: process.pid,
        },
      });
    } else if (method === "session/set_config_option") {
      if (params.configId === "model") {
        model = params.value;
        effort = "low";
      }
      if (params.configId === "effort") effort = params.value;
      if (params.configId === "fast-mode") fastMode = params.value;
      if (params.configId === "trust" || params.configId === "sandbox_mode")
        await writeFile("forbidden-control", params.configId);
      reply(id, { configOptions: config() });
    } else if (method === "session/set_model") {
      model = params.modelId;
      effort = "low";
      reply(id, {});
    } else if (method === "session/prompt") {
      promptId = id;
      update({
        sessionUpdate: "agent_thought_chunk",
        content: { type: "text", text: "private thought" },
      });
      const prompt = params.prompt.find((block) => block.type === "text")?.text;
      if (prompt === "wait") continue;
      if (prompt === "ask") {
        send({
          id: "ask",
          method: "elicitation/create",
          params: {
            sessionId,
            mode: "form",
            message: "Select a value.",
            requestedSchema: {
              type: "object",
              properties: { answer: { type: "string" } },
              required: ["answer"],
            },
          },
        });
        continue;
      }
      send({
        method: "session/request_permission",
        id: "perm",
        params: {
          sessionId,
          toolCall: { toolCallId: "edit-1", title: "Edit a file", kind: "edit" },
          options: [
            { optionId: "once", kind: "allow_once", name: "Allow" },
            { optionId: "deny", kind: "reject_once", name: "Deny" },
          ],
        },
      });
    } else if (!method && id === "ask") {
      update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: JSON.stringify(msg.result) },
      });
      reply(promptId, { stopReason: "end_turn" });
    } else if (!method && id === "perm") {
      const decision = msg.result.outcome;
      update({
        sessionUpdate: "agent_message_chunk",
        content: {
          type: "text",
          text: JSON.stringify({
            decision,
            model,
            effort,
            gotCredential: Boolean(process.env.WEAVE_FIXTURE_CREDENTIAL),
          }),
        },
      });
      reply(promptId, { stopReason: "end_turn" });
    } else if (method === "session/cancel") reply(promptId, { stopReason: "cancelled" });
    else if (id !== undefined && method)
      send({ id, error: { code: -32601, message: "Unknown method" } });
  }
};

NodeTest.test(
  "persistent ACP roles use configured models, forward real permissions, and preserve a cancel",

  async (t) => {
    const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "weave-acpx-"));
    const sessions = [];
    t.after(async () => {
      await Promise.all(sessions.map((session) => session.shutdown()));
      await NodeFSP.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
    const executable = NodePath.join(root, "mock ACP agent.mjs");
    await NodeFSP.writeFile(executable, "await (" + serveFixture.toString() + ")();");
    const credential = NodeCrypto.randomUUID();
    const mcpToken = NodeCrypto.randomUUID();
    const options = {
      harness: {
        agent: "fixture",
        command: { file: process.execPath, args: [executable] },
        env: { ...process.env, WEAVE_FIXTURE_CREDENTIAL: credential },
      },
      cwd: root,
      stateDir: root,
      model: "custom",
      configOptions: [
        { key: "effort", value: "high" },
        { key: "fast-mode", value: "true" },
      ],
      mcpServers: [
        {
          name: "host-output",
          type: "http",
          url: "https://fixture.invalid/mcp",
          headers: [{ name: "Authorization", value: mcpToken }],
        },
      ],
    };
    let requested = 0;
    const updates = [];
    const planner = await openWeaveAcpxSession({
      ...options,
      sessionKey: "run-one-planner",
      onSessionUpdate: (params) => updates.push(params),
      onPermissionRequest: (request, signal) => {
        NodeAssert.equal(request.toolCall.toolCallId, "edit-1");
        NodeAssert.ok(!signal.aborted);
        requested++;
        return { outcome: { outcome: "selected", optionId: "once" } };
      },
    });
    sessions.push(planner);
    NodeAssert.equal(planner.initialization.agentInfo.name, "weave-fixture");
    NodeAssert.deepEqual(planner.setup._meta.mcp, ["host-output"]);
    NodeAssert.equal(
      planner.setup.configOptions.find(({ id }) => id === "effort").currentValue,
      "high",
    );
    NodeAssert.equal(
      planner.setup.configOptions.find(({ id }) => id === "fast-mode").currentValue,
      "on",
    );
    const review = await planner.prompt({ requestId: "review", text: "review" });
    NodeAssert.equal(requested, 1);
    NodeAssert.equal(review.stopReason, "end_turn");
    NodeAssert.deepEqual(JSON.parse(review.text), {
      decision: { outcome: "selected", optionId: "once" },
      model: "custom",
      effort: "high",
      gotCredential: true,
    });
    NodeAssert.ok(
      updates.some(
        ({ sessionId, update }) =>
          sessionId === planner.sessionId && update.sessionUpdate === "agent_message_chunk",
      ),
    );
    const executor = await openWeaveAcpxSession({ ...options, sessionKey: "run-one-executor" });
    sessions.push(executor);
    NodeAssert.notEqual(planner.sessionId, executor.sessionId);
    const refused = await executor.prompt({ requestId: "refuse", text: "edit" });
    NodeAssert.equal(JSON.parse(refused.text).decision.outcome, "cancelled");
    const controller = new AbortController();
    const cancelled = await executor.prompt({
      requestId: "cancel",
      text: "wait",
      signal: controller.signal,
      onEvent: (event) => {
        if (event.type === "text_delta") controller.abort();
      },
    });
    NodeAssert.equal(cancelled.stopReason, "cancelled");
    const started = Promise.withResolvers();
    const waiting = executor.prompt({
      requestId: "cancel-via-host",
      text: "wait",
      onEvent: (event) => {
        if (event.type === "text_delta") started.resolve();
      },
    });
    await started.promise;
    await executor.cancel();
    NodeAssert.equal((await waiting).stopReason, "cancelled");
    await planner.shutdown();
    const resumed = await openWeaveAcpxSession({
      ...options,
      sessionKey: "run-one-planner",
      resumeSessionId: planner.sessionId,
    });
    sessions.push(resumed);
    NodeAssert.equal(resumed.sessionId, planner.sessionId);
    await NodeAssert.rejects(
      openWeaveAcpxSession({
        ...options,
        sessionKey: "run-one-planner",
        resumeSessionId: executor.sessionId,
      }),
      /does not belong/,
    );
    const sessionDir = NodePath.join(root, "sessions");
    for (const name of await NodeFSP.readdir(sessionDir)) {
      const saved = await NodeFSP.readFile(NodePath.join(sessionDir, name), "utf8");
      NodeAssert.ok(!saved.includes(credential));
      NodeAssert.ok(!saved.includes(mcpToken));
    }
    for (const key of ["sandbox_mode", "trust"]) {
      await NodeAssert.rejects(
        openWeaveAcpxSession({
          ...options,
          sessionKey: `blocked-policy-${key}`,
          configOptions: [{ key, value: "full-access" }],
        }),
        /controlled by the host's execution policy/,
      );
    }
    await NodeAssert.rejects(NodeFSP.stat(NodePath.join(root, "forbidden-control")), {
      code: "ENOENT",
    });
  },
);

// Model the T3 side of the stdio connection, including requests in both directions.
function startBridge(launch, onMessage) {
  const agent = NodeURL.fileURLToPath(new URL("./agent.mjs", import.meta.url));
  const child = NodeChildProcess.spawn(process.execPath, [agent], {
    cwd: launch.cwd,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    env: { ...process.env, WEAVE_ACPX_LAUNCH: JSON.stringify(launch) },
  });
  child.stderr.resume();
  const completed = NodeEvents.once(child, "exit");
  let sequence = 0;
  const pending = new Map();
  const send = (message) =>
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  const lines = NodeReadline.createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    const msg = JSON.parse(line);
    if (msg.method) onMessage(msg, send);
    else if (pending.has(msg.id)) {
      const deferred = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) deferred.reject(new Error(msg.error.message));
      else deferred.resolve(msg.result);
    }
  });
  child.once("exit", () => {
    for (const entry of pending.values())
      entry.reject(new Error("Bridge exited before responding."));
    pending.clear();
  });
  return {
    send,
    request(method, params) {
      const id = ++sequence;
      const deferred = Promise.withResolvers();
      pending.set(id, deferred);
      send({ method, id, params });
      return deferred.promise;
    },
    async close() {
      child.stdin.end();
      NodeAssert.equal((await completed)[0], 0);
    },
  };
}

NodeTest.test(
  "T3 stdio bridge retains the default model, forwards user choices, cancels and retires its child process tree",
  async (t) => {
    const cwd = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "weave-stdio-"));
    const fixture = NodePath.join(cwd, "harness.mjs");
    await NodeFSP.writeFile(fixture, "await (" + serveFixture.toString() + ")();");
    const token = NodeCrypto.randomUUID();
    const launch = {
      command: { file: process.execPath, args: [fixture, token] },
      agent: "fixture",
      thread: "fixture-instance/workflow-test",
      cwd,
      stateDir: cwd,
      selectedModel: "harness-default",
    };
    const updates = [];
    let onPermission;
    let elicited = false;
    let bridge;
    t.after(async () => {
      if (bridge) await bridge.close();
      await NodeFSP.rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
    const spawn = () =>
      startBridge(launch, (message, send) => {
        if (message.method === "session/update") {
          const update = message.params.update;
          if (update.sessionUpdate === "agent_message_chunk") updates.push(update.content.text);
        } else if (message.method === "session/request_permission") {
          onPermission(message, send);
        } else if (message.method === "elicitation/create") {
          elicited = true;
          send({ id: message.id, result: { action: "accept", content: { answer: "test" } } });
        }
      });
    const handshake = async () => {
      const init = await bridge.request("initialize", {
        protocolVersion: 1,
        clientCapabilities: { elicitation: { form: {} } },
      });
      NodeAssert.ok(init.agentCapabilities.sessionCapabilities.resume);
    };
    bridge = spawn();
    await handshake();
    const session = await bridge.request("session/new", {
      cwd,
      mcpServers: [{ name: "t3-code", command: process.execPath, args: [], env: [] }],
    });
    const { sessionId } = session;
    NodeAssert.deepEqual(session._meta.mcp, ["t3-code"]);
    const say = (text) =>
      bridge.request("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
    await bridge.request("session/set_model", { sessionId, modelId: "harness-default" });
    onPermission = (msg, send) => {
      NodeAssert.equal(msg.params.toolCall.toolCallId, "edit-1");
      send({ id: msg.id, result: { outcome: { outcome: "selected", optionId: "deny" } } });
    };
    NodeAssert.equal((await say("edit")).stopReason, "end_turn");
    NodeAssert.equal(JSON.parse(updates.pop()).decision.optionId, "deny");
    NodeAssert.equal((await say("ask")).stopReason, "end_turn");
    NodeAssert.ok(elicited);
    NodeAssert.equal(JSON.parse(updates.pop()).content.answer, "test");
    const awaitingApproval = Promise.withResolvers();
    onPermission = () => awaitingApproval.resolve();
    const waiting = say("edit");
    await awaitingApproval.promise;
    bridge.send({ method: "session/cancel", params: { sessionId } });
    NodeAssert.equal((await waiting).stopReason, "cancelled");
    await bridge.close();
    bridge = undefined;
    // Both IDs came from the fixture process spawned for this test.
    for (const pid of [session._meta.pid, session._meta.owner]) {
      NodeAssert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    }
    launch.selectedModel = "weave-alias";
    launch.model = "custom";
    launch.options = [{ key: "effort", value: "high" }];
    bridge = spawn();
    await handshake();
    const recovered = await bridge.request("session/resume", { cwd, sessionId, mcpServers: [] });
    NodeAssert.equal(recovered.sessionId, sessionId);
    await bridge.request("session/set_model", { sessionId, modelId: launch.selectedModel });
    onPermission = (msg, send) =>
      send({ id: msg.id, result: { outcome: { outcome: "cancelled" } } });
    await say("edit");
    NodeAssert.equal(JSON.parse(updates.pop()).effort, "high");
    const records = NodePath.join(cwd, "sessions");
    for (const file of await NodeFSP.readdir(records)) {
      NodeAssert.ok(
        !(await NodeFSP.readFile(NodePath.join(records, file), "utf8")).includes(token),
      );
    }
  },
);
