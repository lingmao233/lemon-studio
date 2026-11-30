import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import type { WeaveGatewaySettings } from "../settings.ts";
import { makeDshModelProfile } from "./dshModelProfile.ts";

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
const defaultArgs = ["--profile", "acp"];
const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* fs.makeTempDirectoryScoped();
  const resolve = yield* makeDshModelProfile();
  const save = Effect.fn(function* (profile: string, patch: string) {
    const directory = profile === "global" ? home : path.join(home, "profiles", profile);
    yield* fs.makeDirectory(directory, { recursive: true });
    yield* fs.writeFileString(path.join(directory, "cordis.patch.yml"), patch);
  });
  const run = (command: string, args = defaultArgs, gateway?: WeaveGatewaySettings) =>
    resolve({ command, configured: command, args, cwd: home, env: { DSH_HOME: home }, gateway });
  const rows = Effect.fn(function* (command: string, gateway?: WeaveGatewaySettings) {
    const args = yield* run(command, defaultArgs, gateway);
    expect(args.slice(0, -1)).toEqual([...defaultArgs, "--patch"]);
    return yield* fs.readFileString(args.at(-1)!).pipe(Effect.flatMap(decode));
  });
  return { fs, save, run, rows };
});
const route = (id: string) => `- id: llm-pi-ai
  config:
    providers:
      gateway:
        api: openai-completions
        baseURL: https://example.invalid/v1
        apiKeyEnv: GATEWAY_CREDENTIAL
        models:
          - id: ${id}
            input: [text]
            reasoningEfforts: false
            compat: { maxTokensField: max_tokens }
        compat: { thinkingFormat: deepseek }
        defaultInput: [text, image]
        retryPolicy: { mode: normal, maxRetries: 3 }
- id: agent-default-model
  config: { provider: gateway, model: ${id} }
- id: shell
  config: { command: !!js this_is_an_unrelated_expression }
`;
it.layer(NodeServices.layer)("DSH saved model profiles", (it) => {
  it.effect.each(["openai-responses", "openai-completions"] as const)(
    "creates a dedicated %s route with the selected model IDs and reasoning levels",
    (api) =>
      Effect.gen(function* () {
        const { rows, save, run } = yield* fixture;
        yield* save("acp", route("existing-user-model"));
        const gateway: WeaveGatewaySettings = {
          baseUrl: "http://127.0.0.1:8080/v1",
          api,
          models: [
            { id: "deepseek-flash", name: "Flash" },
            { id: "deepseek-pro", reasoningLevels: ["low", "high"] },
          ],
        };
        expect(yield* rows("DeepSeek Harness.exe", gateway)).toEqual([
          { id: "llm-deepseek", disabled: true },
          {
            id: "llm-pi-ai",
            config: {
              providers: {
                "weave-gateway": {
                  api,
                  baseURL: gateway.baseUrl,
                  apiKeyEnv: "WEAVE_GATEWAY_API_KEY",
                  models: [
                    { id: "deepseek-flash", name: "Flash" },
                    {
                      id: "deepseek-pro",
                      name: "deepseek-pro",
                      reasoningEfforts: { low: "low", high: "high" },
                      ...(api === "openai-completions"
                        ? { compat: { supportsReasoningEffort: true, thinkingFormat: "openai" } }
                        : {}),
                    },
                  ],
                },
              },
            },
          },
          { id: "acp", config: { provider: "weave-gateway", model: "deepseek-flash" } },
        ]);
        // The user's native profile is still present and takes precedence on an ordinary DSH launch.
        expect(yield* run("dsh")).toEqual(defaultArgs);
      }),
  );
  it.effect("preserves the Responses route and the effort levels each desktop model declares", () =>
    Effect.gen(function* () {
      const { save, rows } = yield* fixture;
      const settings = [
        {
          id: "llm-pi-ai",
          config: {
            providers: {
              ds: {
                api: "openai-responses",
                baseURL: "http://127.0.0.1:8080/v1",
                apiKeyEnv: "QA_DSH_CREDENTIAL",
                models: [
                  {
                    id: "deepseek-flash",
                    name: "deepseek-flash",
                    reasoningEfforts: { low: "low" },
                  },
                  { id: "codex-auto-review", name: "codex-auto-review" },
                  { id: "deepseek-pro", name: "deepseek-pro", reasoningEfforts: { high: "high" } },
                ],
              },
            },
          },
        },
      ];
      yield* save("desktop", JSON.stringify(settings));
      expect(yield* rows("DeepSeek Harness.exe")).toEqual(settings);
    }),
  );
  it.effect(
    "projects Desktop model defaults and protocol settings, leaves unrelated plugins in Desktop, and removes the overlay with its session",
    () =>
      Effect.gen(function* () {
        const { fs, save, run } = yield* fixture;
        yield* save("desktop", route("local-model"));
        const overlay = yield* Effect.scoped(
          Effect.gen(function* () {
            const args = yield* run("DeepSeek Harness.exe");
            const file = args.at(-1)!;
            const settings = yield* fs.readFileString(file).pipe(Effect.flatMap(decode));
            expect(settings).toEqual([
              {
                id: "llm-pi-ai",
                config: {
                  providers: {
                    gateway: {
                      api: "openai-completions",
                      baseURL: "https://example.invalid/v1",
                      apiKeyEnv: "GATEWAY_CREDENTIAL",
                      models: [
                        {
                          id: "local-model",
                          input: ["text"],
                          reasoningEfforts: false,
                          compat: { maxTokensField: "max_tokens" },
                        },
                      ],
                      compat: { thinkingFormat: "deepseek" },
                      defaultInput: ["text", "image"],
                      retryPolicy: { mode: "normal", maxRetries: 3 },
                    },
                  },
                },
              },
              { id: "acp", config: { provider: "gateway", model: "local-model" } },
            ]);
            return file;
          }),
        );
        expect(yield* fs.exists(overlay)).toBe(false);
      }),
  );
  it.effect(
    "uses Web for CLI, Desktop for Desktop, the other profile if empty, and re-reads saved edits",
    () =>
      Effect.gen(function* () {
        const { save, rows } = yield* fixture;
        yield* save("web", route("web-model"));
        expect(yield* rows("DeepSeek Harness.exe")).toContainEqual({
          id: "acp",
          config: { provider: "gateway", model: "web-model" },
        });
        yield* save("desktop", route("desktop-model"));
        expect(yield* rows("dsh")).toContainEqual({
          id: "acp",
          config: { provider: "gateway", model: "web-model" },
        });
        expect(yield* rows("DeepSeek Harness.exe")).toContainEqual({
          id: "acp",
          config: { provider: "gateway", model: "desktop-model" },
        });
        yield* save("desktop", route("edited-model"));
        expect(yield* rows("DeepSeek Harness.exe")).toContainEqual({
          id: "acp",
          config: { provider: "gateway", model: "edited-model" },
        });
      }),
  );
  it.effect.each(["acp", "global"])("respects models in an explicit %s patch", (profile) =>
    Effect.gen(function* () {
      const { save, run } = yield* fixture;
      yield* save(profile, route("native-model"));
      yield* save("desktop", route("desktop-model"));
      expect(yield* run("DeepSeek Harness.exe")).toEqual(defaultArgs);
    }),
  );
  it.effect("leaves existing --config, --patch and other ACP providers untouched", () =>
    Effect.gen(function* () {
      const { save, run } = yield* fixture;
      yield* save("desktop", route("desktop-model"));
      for (const args of [
        ["--config", "private.yml"],
        [...defaultArgs, "--patch", "private.yml"],
        ["--profile", "private"],
      ]) {
        expect(yield* run("DeepSeek Harness.exe", args)).toEqual(args);
      }
      expect(yield* run("other.exe")).toEqual(defaultArgs);
    }),
  );
  it.effect.each([
    "headers: { Authorization: INSERT_CANARY }",
    "apiKey: INSERT_CANARY",
    "baseURL: https://example.invalid/?key=INSERT_CANARY",
    "compat: { unsupportedSecret: INSERT_CANARY }",
    "baseURL: !!js INSERT_CANARY",
  ])("reports an unsupported route without its values (%#)", (setting) =>
    Effect.gen(function* () {
      const { save, run } = yield* fixture;
      yield* save(
        "desktop",
        `- id: llm-pi-ai\n  config:\n    providers:\n      gateway:\n        ${setting}`,
      );
      yield* save("web", route("fallback-model"));
      const result = yield* run("DeepSeek Harness.exe").pipe(Effect.result);
      expect(result._tag).toBe("Failure");
      if (result._tag === "Failure") {
        expect(result.failure).toMatchObject({
          detail: expect.stringContaining("DSH model settings could not be inherited safely"),
        });
        expect(result.failure).toMatchObject({
          detail: expect.not.stringContaining("INSERT_CANARY"),
        });
      }
    }),
  );
  it.effect("provides a readable diagnostic for malformed source YAML", () =>
    Effect.gen(function* () {
      const { save, run } = yield* fixture;
      yield* save("web", "- id: [");
      expect(yield* run("dsh").pipe(Effect.flip)).toMatchObject({
        detail: expect.stringContaining("saved DSH model settings could not be read"),
      });
    }),
  );
});
