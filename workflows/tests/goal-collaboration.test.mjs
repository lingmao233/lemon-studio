import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";
import * as NodeUtil from "node:util";

// Workflow scripts receive Effect and Schema from their T3 server at load time.
const fromServer = NodeModule.createRequire(
  new URL("../../apps/server/package.json", import.meta.url),
);
const Effect = fromServer("effect/Effect");
const Schema = fromServer("effect/Schema");
const Option = fromServer("effect/Option");
const exec = NodeUtil.promisify(NodeChildProcess.execFile);

NodeTest.test(
  "goal mode carries an overlooked requirement back to the worker after 20 rounds",
  async (t) => {
    const project = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "weave-goal-loop-"));
    t.after(() => NodeFSP.rm(project, { recursive: true, force: true }));
    await exec("git", ["init", "-q"], { cwd: project });

    const baseRequirement = {
      id: "usage",
      requirement: "Document the start command",
      verification: "Read the usage file",
      requiresTest: false,
    };
    const missedRequirement = {
      ...baseRequirement,
      id: "shutdown",
      requirement: "Document the stop command",
    };
    const criterionCheck = (id, quote) => ({
      id,
      status: "met",
      source: "file",
      path: "usage.txt",
      quote,
      note: "The operator can copy the documented command directly.",
    });
    const audits = [];
    const inspections = [];
    const planner = "planning-thread";
    const worker = "execution-thread";
    let round = 0;
    async function answer(name, request) {
      if (name === "plan") {
        NodeAssert.equal(request.model.agentBackend, "acpx");
        return {
          thread: planner,
          value: {
            summary: "Write a short usage guide",
            tasks: [
              { id: "guide", title: "Usage", instructions: "Write usage.txt", dependsOn: [] },
            ],
          },
        };
      }
      if (name === "goal-criteria") {
        NodeAssert.equal(request.thread, planner);
        return { thread: planner, value: { criteria: [baseRequirement] } };
      }
      if (name.startsWith("worker-")) {
        if (round === 0) NodeAssert.equal(request.model.agentBackend, "acpx");
        round += 1;
        NodeAssert.ok(round <= 21, "the workflow should finish after both commands are documented");
        if (round > 1) NodeAssert.equal(request.thread, worker);
        if (round === 1)
          await NodeFSP.writeFile(NodePath.join(project, "usage.txt"), "weave start local\n");
        if (round === 2) NodeAssert.match(request.brief, /The test account is ready/);
        if (round === 21) {
          NodeAssert.match(request.brief, /Document the stop command/);
          await NodeFSP.writeFile(
            NodePath.join(project, "usage.txt"),
            "weave start local\nweave stop local\n",
          );
        }
        return { thread: worker, value: { summary: "Updated the guide", tests: "", blockers: [] } };
      }
      NodeAssert.equal(request.thread, planner);
      if (name.startsWith("review-")) {
        if (round === 1) {
          return {
            thread: planner,
            value: {
              decision: "stop",
              feedback: "An operator needs to supply a test account.",
              externalBlocker: {
                dependency: "Test account",
                actionNeeded: "Provision the account",
              },
              nextTaskId: "",
            },
          };
        }
        return {
          thread: planner,
          value: {
            decision: round < 20 ? "revise" : "accept",
            feedback: "Check the requested operator instructions.",
            nextTaskId: "",
          },
        };
      }
      inspections.push(name);
      const start = criterionCheck("usage", "weave start local");
      if (name === "goal-inspect-21") {
        return {
          thread: planner,
          value: {
            decision: "accept",
            feedback: "Check the citations.",
            checks: [start, criterionCheck("shutdown", "wrong citation")],
            additions: [],
          },
        };
      }
      const missing = name === "goal-inspect-20";
      if (!missing) NodeAssert.equal(name, "goal-citations-21-2");
      return {
        thread: planner,
        value: {
          decision: "accept",
          feedback: missing ? "Also document the stop command." : "Both commands are present.",
          checks: missing ? [start] : [start, criterionCheck("shutdown", "weave stop local")],
          additions: missing ? [missedRequirement] : [],
        },
      };
    }

    const globals = {
      Effect,
      Schema,
      Option,
      T3: {
        workflow: (_name, _options, execute) => execute,
        title: () => Effect.void,
        ask: (name, question) => {
          NodeAssert.equal(name, "goal-blocked-1");
          NodeAssert.match(question.title, /Provision the account/);
          return Effect.succeed(
            Option.some({ choice: "已处理，继续", reason: "The test account is ready" }),
          );
        },
        agent: (name, request) => Effect.promise(() => answer(name, request)),
        step: (name, _options, action) =>
          Effect.tap(action, (result) =>
            Effect.sync(() => {
              if (name.startsWith("goal-audit-")) audits.push(result.decision);
            }),
          ),
        stop: (reason) => Effect.die(new Error(reason)),
      },
    };
    for (const [key, value] of Object.entries(globals)) {
      const original = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { value, configurable: true });
      t.after(() => {
        if (original) Object.defineProperty(globalThis, key, original);
        else delete globalThis[key];
      });
    }
    const { default: workflow } = await import("../weave-collaboration.ts");
    // oxlint-disable-next-line t3code/no-manual-effect-runtime-in-tests -- the installed workflow fixture uses the standalone Node test runner and the host Effect runtime.
    const result = await Effect.runPromise(
      workflow(
        {
          project,
          goal: "Document both the start and stop commands",
          planner: { instanceId: "planner", model: "planner" },
          worker: { instanceId: "worker", model: "worker" },
          testPreset: "none",
          goalMode: true,
          agentBackend: "acpx",
        },
        { id: "goal-loop-regression" },
      ),
    );
    NodeAssert.deepEqual(audits, ["revise", "accept"]);
    NodeAssert.deepEqual(inspections, [
      "goal-inspect-20",
      "goal-inspect-21",
      "goal-citations-21-2",
    ]);
    NodeAssert.equal(result.status, "completed");
    NodeAssert.equal(result.rounds, 21);
    NodeAssert.deepEqual(result.accepted, ["guide"]);
  },
);
