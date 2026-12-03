import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "@effect/vitest";
import { codexAcpxEnvironment, resolveInstanceAcpxHarness } from "./AcpxHarness.ts";

const instanceId = ProviderInstanceId.make("my-harness");

describe("acpx harness selection", () => {
  it("keeps the selected Codex home, broker settings and model service tier", () => {
    const provider =
      'model_providers.private={name="Private",auth={command="C:\\\\Tools\\\\node.exe",args=["broker","project 1"]}}';
    const env = codexAcpxEnvironment(
      {
        binaryPath: "C:/Tools/codex.exe",
        homePath: "C:/Accounts/private",
        launchArgs: [
          "-c",
          JSON.stringify(provider),
          "-c",
          "model_provider=private",
          "--disable",
          "multi_agent",
        ].join(" "),
      },
      {
        CODEX_HOME: "other-account",
        MODEL_PROVIDER: "other",
        CODEX_CONFIG: '{"features":{"custom":true}}',
      },
      {
        instanceId,
        model: "user-model",
        options: [{ id: "serviceTier", value: "priority" }],
      },
    );
    expect(env.CODEX_PATH).toBe("C:/Tools/codex.exe");
    expect(env.CODEX_HOME).toBe("C:/Accounts/private");
    expect(env.MODEL_PROVIDER).toBe("private");
    expect(JSON.parse(env.CODEX_CONFIG!)).toEqual({
      features: { custom: true, multi_agent: false },
      model_provider: "private",
      model_providers: {
        private: {
          name: "Private",
          auth: { command: "C:\\Tools\\node.exe", args: ["broker", "project 1"] },
        },
      },
      service_tier: "priority",
    });
  });

  it("rejects Codex arguments the ACP adapter cannot represent before starting work", () => {
    expect(() =>
      codexAcpxEnvironment({ binaryPath: "codex", homePath: "", launchArgs: "--oss" }, {}),
    ).toThrow();
  });

  it.effect("lets Antigravity keep the active session model for its default choice", () =>
    Effect.gen(function* () {
      const resolved = yield* resolveInstanceAcpxHarness(
        {
          instanceId,
          driverKind: ProviderDriverKind.make("antigravity"),
          enabled: true,
          resolveAcpxHarness: () =>
            Effect.succeed({
              agent: "antigravity",
              command: { file: "agy", args: ["acp"] },
              env: {},
            }),
        },
        "project",
        { instanceId, model: "antigravity-default" },
      );
      expect(resolved.model).toBeUndefined();
    }),
  );

  it.effect.each([
    { driver: "codex", key: "reasoningEffort", expected: "reasoning_effort" },
    { driver: "claudeAgent", key: "effort", expected: "effort" },
    { driver: "acpRegistry", key: "thought_level", expected: "thought_level" },
    { driver: "antigravity", key: "thinking_level", expected: "thinking_level" },
  ])("retains the $driver model and its native reasoning option", ({ driver, key, expected }) =>
    Effect.gen(function* () {
      const command = { file: "C:/My Tools/harness.exe", args: ["--profile", "my profile"] };
      const result = yield* resolveInstanceAcpxHarness(
        {
          instanceId,
          driverKind: ProviderDriverKind.make(driver),
          enabled: true,
          resolveAcpxHarness: () =>
            Effect.succeed({
              agent: driver,
              command,
              env: { DSH_HOME: "user-home", unused: undefined },
            }),
        },
        "project",
        { instanceId, model: "my/custom-model", options: [{ id: key, value: "high" }] },
      );
      expect(result).toEqual({
        harness: { agent: driver, command, env: { DSH_HOME: "user-home" } },
        model: "my/custom-model",
        configOptions: [{ key: expected, value: "high" }],
      });
    }),
  );
});
