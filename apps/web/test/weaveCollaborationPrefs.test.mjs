import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";

import {
  clearWeaveCollaborationPrefs,
  loadWeaveCollaborationPrefs,
  saveWeaveCollaborationPrefs,
  weaveCollaborationPrefsKey,
} from "../src/components/workflows/weaveCollaborationPrefs.ts";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

const PRESETS = { auto: "", "node-test": "" };

NodeTest.describe("weave collaboration preferences persistence", () => {
  NodeTest.it(
    "round-trips planner, worker, reasoning options, goalMode, testPreset, and rounds",
    () => {
      const storage = makeMemoryStorage();
      const prefs = {
        planner: {
          instanceId: "codex",
          model: "gpt-6.1-sol",
          options: [{ id: "reasoningEffort", value: "high" }],
        },
        worker: {
          instanceId: "acpRegistry_deepseek_harness_dsh",
          model: '["ds","deepseek-flash"]',
          options: [{ id: "reasoning_effort", value: "max" }],
        },
        testPreset: "node-test",
        rounds: "12",
        goalMode: true,
        agentBackend: "native",
      };

      saveWeaveCollaborationPrefs("env-local", prefs, storage);
      NodeAssert.deepEqual(
        loadWeaveCollaborationPrefs("env-local", { storage, validTestPresets: PRESETS }),
        prefs,
      );
      NodeAssert.deepEqual(loadWeaveCollaborationPrefs("env-other", { storage }), {});

      clearWeaveCollaborationPrefs("env-local", storage);
      NodeAssert.deepEqual(loadWeaveCollaborationPrefs("env-local", { storage }), {});
    },
  );

  NodeTest.it("ignores malformed entries and out-of-range values gracefully", () => {
    const storage = makeMemoryStorage();
    storage.setItem(weaveCollaborationPrefsKey("env-bad-json"), "{not-valid-json");
    NodeAssert.deepEqual(loadWeaveCollaborationPrefs("env-bad-json", { storage }), {});

    storage.setItem(
      weaveCollaborationPrefsKey("env-partial"),
      JSON.stringify({
        planner: {
          instanceId: "antigravity",
          model: "gemini-4-neon",
          options: [
            { id: "thought_level", value: "xhigh" },
            { id: "", value: "bad" },
          ],
        },
        worker: { instanceId: "", model: "missing" },
        testPreset: "non-existent-preset",
        rounds: "99",
        goalMode: "yes",
      }),
    );
    NodeAssert.deepEqual(
      loadWeaveCollaborationPrefs("env-partial", { storage, validTestPresets: PRESETS }),
      {
        planner: {
          instanceId: "antigravity",
          model: "gemini-4-neon",
          options: [{ id: "thought_level", value: "xhigh" }],
        },
      },
    );
  });
});
