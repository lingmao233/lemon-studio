import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { isAlias, isMap, isSeq, parseDocument, visit } from "yaml";
import { isDshCommand } from "./windowsDsh.ts";
import {
  WEAVE_GATEWAY_API_KEY,
  WEAVE_GATEWAY_ROUTE,
  type WeaveGatewaySettings,
} from "../settings.ts";

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const adapters = new Set(["llm-pi-ai", "llm-deepseek"]);
const modelPatches = new Set([...adapters, "llm", "agent-default-model", "acp"]);
const unsupported =
  "DSH model settings could not be inherited safely. Use a saved DSH credential or apiKeyEnv for authentication. For static headers, URL credentials, or other unsupported settings, configure the DSH ACP profile directly.";
const unreadable =
  "The saved DSH model settings could not be read. Check the DSH profile patch or configure the DSH ACP profile directly.";

class DshModelProfileError extends Schema.TaggedError<
  DshModelProfileError,
  { readonly brand: unique symbol }
>()("DshModelProfileError", {
  detail: Schema.String,
}) {}
export const isDshModelProfileError = Schema.is(DshModelProfileError);

const fail = (): never => {
  throw new DshModelProfileError({ detail: unsupported });
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const record = (value: unknown) => (isRecord(value) ? value : fail());
const primitive = (value: unknown) =>
  typeof value === "string" || typeof value === "boolean" || typeof value === "number"
    ? value
    : fail();
const names = (value: unknown) =>
  Array.isArray(value) && value.every((x) => typeof x === "string") ? value : fail();
const keyword = (value: unknown) =>
  typeof value === "string" && /^[a-zA-Z0-9_.-]+$/u.test(value) ? value : fail();
type FieldReader = (value: unknown) => unknown;
const fieldReaders = (keys: string, read: FieldReader) =>
  Object.fromEntries(keys.split(" ").map((key) => [key, read])) as Record<string, FieldReader>;
function selectedFields(value: unknown, fields: Record<string, FieldReader>) {
  return Object.fromEntries(
    Object.entries(record(value)).map(([key, item]) => {
      if (!Object.hasOwn(fields, key)) return fail();
      return [key, fields[key]!(item)];
    }),
  );
}
const dictionary = (value: unknown, read: FieldReader) =>
  Object.fromEntries(
    Object.entries(record(value)).map(([key, item]) => {
      if (["__proto__", "prototype", "constructor"].includes(key)) return fail();
      return [key, read(item)];
    }),
  );
const numeric = (value: unknown) => (typeof value === "number" ? value : fail());
const levels = "off minimal low medium high xhigh max";
const emptyHeaders = (value: unknown) => (Object.keys(record(value)).length === 0 ? {} : fail());

function endpoint(value: unknown) {
  if (typeof value !== "string" || !URL.canParse(value)) return fail();
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash
    ? value
    : fail();
}

function templateArgs(value: unknown) {
  // Arbitrary literal strings in these dictionaries can carry credentials. Symbolic DSH
  // variables and numeric/boolean parameters can safely be passed to the gateway.
  return dictionary(value, (item) => {
    if (item === null || typeof item === "boolean" || typeof item === "number") return item;
    return selectedFields(item, {
      $var: keyword,
      omitWhenOff: (value) => (typeof value === "boolean" ? value : fail()),
    });
  });
}

const compatFields = {
  ...fieldReaders(
    "supportsStore supportsDeveloperRole supportsReasoningEffort supportsUsageInStreaming supportsFinishReason requiresToolResultName requiresAssistantAfterToolResult requiresThinkingAsText requiresReasoningContentOnAssistantMessages supportsThinkingTokenBudget supportsMaxOutputTokens supportsStrictMode supportsLongCacheRetention supportsEagerToolInputStreaming supportsCacheControlOnTools supportsTemperature forceAdaptiveThinking allowEmptySignature supportsStrictTools",
    (value) => (typeof value === "boolean" ? value : fail()),
  ),
  ...fieldReaders(
    "maxTokensField thinkingFormat thinkingTokenBudgetField cacheControlFormat",
    keyword,
  ),
  vllmPriority: numeric,
  chatTemplateKwargs: templateArgs,
  chatTemplateArgs: templateArgs,
};
const compat = (value: unknown) => selectedFields(value, compatFields);
const modelFields = {
  ...fieldReaders("id name description systemPromptUpdate toolUpdate", primitive),
  ...fieldReaders("contextWindow maxTokens imageMaxBytes", numeric),
  imagePixelBudget: (value: unknown) => (value === "low" ? value : numeric(value)),
  input: names,
  inputModalities: names,
  compat,
  reasoningEfforts: (value: unknown) =>
    value === false
      ? false
      : selectedFields(
          value,
          fieldReaders(levels, (item) => (item === null ? null : keyword(item))),
        ),
};
const model = (value: unknown) => selectedFields(value, modelFields);

const routeFields = {
  ...fieldReaders(
    "api displayName reasoning thinking reasoningEffort cacheRetention transport",
    primitive,
  ),
  ...fieldReaders(
    "defaultContextWindow defaultMaxTokens maxTokens timeoutMs websocketConnectTimeoutMs streamIdleTimeoutMs maxRequestImageBytes maxRequestImages imageOffloadCountQuantum requestImagePixelBudget requestImageMaxBytes maxRequestFilesBytes maxInlineRequestImageBytes maxImagesPerRequest imageOffloadByteQuantum inlineImageOffloadByteQuantum filesApiTimeoutMs fileExpiresAfterSeconds fileRefreshMarginSeconds fileQuotaCleanupBatch modelsTimeoutMs modelsMaxAgeMs",
    numeric,
  ),
  baseURL: endpoint,
  apiKeyEnv: (value: unknown) =>
    typeof value === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(value) ? value : fail(),
  headers: emptyHeaders,
  models: (value: unknown) =>
    Array.isArray(value)
      ? value.map((item) => (typeof item === "string" ? item : model(item)))
      : fail(),
  modelOverrides: (value: unknown) => dictionary(value, model),
  compat,
  defaultInput: names,
  thinkingBudgets: (value: unknown) => selectedFields(value, fieldReaders(levels, numeric)),
  retryPolicy: (value: unknown) => selectedFields(value, { mode: keyword, maxRetries: numeric }),
};

interface ModelPatch {
  id: string;
  config: Record<string, unknown>;
}
function modelRows(patches: ReadonlyArray<unknown>) {
  const rows: Array<ModelPatch> = [];
  for (const patch of patches) {
    if (!isRecord(patch) || typeof patch.id !== "string" || !modelPatches.has(patch.id)) continue;
    if (patch.id === "llm" || patch.id === "acp") continue;
    if (patch.disabled === true) return fail();
    const config = record(patch.config);
    if (patch.id === "agent-default-model") {
      if (typeof config.provider !== "string" || typeof config.model !== "string") return fail();
      rows.push({ id: "acp", config: { provider: config.provider, model: config.model } });
    } else if (patch.id === "llm-pi-ai") {
      const providers = selectedFields(config, {
        providers: (value) => dictionary(value, (item) => selectedFields(item, routeFields)),
      });
      if (isRecord(providers.providers) && Object.keys(providers.providers).length)
        rows.push({ id: patch.id, config: providers });
    } else if (Object.keys(config).length) {
      rows.push({ id: patch.id, config: selectedFields(config, routeFields) });
    }
  }
  return rows;
}

// Only DSH's known plugin config rows enter the ACP composition. Unrelated plugins,
// permissions, commands and expression tags from Desktop or Web must stay there.
function extractPatches(text: string, native: boolean): ReadonlyArray<unknown> {
  const doc = parseDocument(text, { logLevel: "silent", prettyErrors: false });
  if (doc.errors.length || (doc.contents && !isSeq(doc.contents)))
    throw new DshModelProfileError({ detail: unreadable });
  if (!isSeq(doc.contents)) return [];
  const rows: Array<unknown> = [];
  for (const row of doc.contents.items) {
    if (!isMap(row)) {
      if (native) return [true];
      continue;
    }
    const id = row.get("id");
    if (native && (row.has("insert") || typeof id !== "string" || modelPatches.has(id)))
      return [true];
    if (typeof id !== "string" || !modelPatches.has(id)) continue;
    visit(row, {
      Node: (_key, node) => {
        if (isAlias(node) || node.tag) return fail();
      },
    });
    rows.push(row.toJS(doc, { maxAliasCount: 0 }));
  }
  return rows;
}

export const makeDshModelProfile = Effect.fn("DshModelProfile.make")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const defaultHome = yield* HostProcess.HomeDirectory;
  const overlayArgs = Effect.fn("DshModelProfile.overlayArgs")(function* (
    args: ReadonlyArray<string>,
    rows: ReadonlyArray<unknown>,
  ) {
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "weave-dsh-models-" });
    const overlay = path.join(directory, "models.json");
    yield* fs.writeFileString(overlay, yield* encodeJson(rows), { flag: "wx", mode: 0o600 });
    return [...args, "--patch", overlay];
  });
  const read = Effect.fn("DshModelProfile.read")(function* (file: string, native: boolean) {
    const stat = yield* fs.stat(file).pipe(Effect.result);
    if (stat._tag === "Failure") {
      if (stat.failure.reason._tag === "NotFound") return [];
      return yield* new DshModelProfileError({ detail: unreadable });
    }
    if (stat.success.type !== "File" || stat.success.size > 2 * 1024 * 1024)
      return yield* new DshModelProfileError({ detail: unreadable });
    const contents = yield* fs
      .readFileString(file)
      .pipe(Effect.mapError(() => new DshModelProfileError({ detail: unreadable })));
    return yield* Effect.try({
      try: () => extractPatches(contents, native),
      catch: (e) =>
        isDshModelProfileError(e) ? e : new DshModelProfileError({ detail: unreadable }),
    });
  });
  return Effect.fn("DshModelProfile.launchArgs")(function* (input: {
    readonly configured: string;
    readonly command: string;
    readonly args: ReadonlyArray<string>;
    readonly env: NodeJS.ProcessEnv;
    readonly cwd: string;
    readonly gateway?: WeaveGatewaySettings | undefined;
  }) {
    const args = input.args;
    if (
      !isDshCommand(input.configured) ||
      !(
        (args.length === 2 && args[0] === "--profile" && args[1] === "acp") ||
        (args.length === 1 && (args[0] === "acp" || args[0] === "--profile=acp"))
      )
    ) {
      if (input.gateway)
        return yield* new DshModelProfileError({
          detail: "A custom model gateway requires DeepSeek Harness with the ACP profile.",
        });
      return args;
    }
    if (input.gateway) {
      const { api, baseUrl, models } = input.gateway;
      return yield* overlayArgs(args, [
        { id: "llm-deepseek", disabled: true },
        {
          id: "llm-pi-ai",
          config: {
            providers: {
              [WEAVE_GATEWAY_ROUTE]: {
                api,
                baseURL: baseUrl,
                apiKeyEnv: WEAVE_GATEWAY_API_KEY,
                models: models.map(({ id, name, reasoningLevels }) => ({
                  id,
                  name: name ?? id,
                  ...(reasoningLevels?.length
                    ? {
                        reasoningEfforts: Object.fromEntries(
                          reasoningLevels.map((level) => [level, level]),
                        ),
                        ...(api === "openai-completions"
                          ? { compat: { supportsReasoningEffort: true, thinkingFormat: "openai" } }
                          : {}),
                      }
                    : {}),
                })),
              },
            },
          },
        },
        { id: "acp", config: { provider: WEAVE_GATEWAY_ROUTE, model: models[0].id } },
      ]);
    }
    const osHome = (platform === "win32" ? input.env.USERPROFILE : input.env.HOME) || defaultHome;
    const configuredHome = input.env.DSH_HOME?.trim();
    const home = configuredHome
      ? path.resolve(
          input.cwd,
          configuredHome.replace(/^~(?=$|[\\/])/u, () => osHome),
        )
      : path.join(osHome, ".dsh");
    for (const file of [
      path.join(home, "profiles", "acp", "cordis.patch.yml"),
      path.join(home, "cordis.patch.yml"),
    ]) {
      // A bespoke or nonstandard native ACP configuration belongs entirely to DSH.
      const existing = yield* read(file, true).pipe(Effect.orElseSucceed(() => [true]));
      if (existing.length) return args;
    }
    const desktop =
      /(?:^|[\\/])DeepSeek Harness(?:\.exe)?$/iu.test(input.command) ||
      /[\\/]resources[\\/]runtime[\\/]cli[\\/]bin[\\/]dsh$/iu.test(input.command);
    for (const profile of desktop ? ["desktop", "web"] : ["web", "desktop"]) {
      const patches = yield* read(path.join(home, "profiles", profile, "cordis.patch.yml"), false);
      const rows = yield* Effect.try({
        try: () => modelRows(patches),
        catch: () => new DshModelProfileError({ detail: unsupported }),
      });
      if (!rows.length) continue;
      return yield* overlayArgs(args, rows);
    }
    return args;
  });
});
