import {
  CustomModelSetting,
  TrimmedNonEmptyString,
  TrimmedString,
  makeProviderSettingsSchema,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const AcpRegistryDistributionPreference = Schema.Literals(["auto", "binary", "npx", "uvx"]);
export type AcpRegistryDistributionPreference = typeof AcpRegistryDistributionPreference.Type;

export const WEAVE_GATEWAY_API_KEY = "WEAVE_GATEWAY_API_KEY";
export const WEAVE_GATEWAY_ROUTE = "weave-gateway";

export const WeaveGatewayReasoningLevel = Schema.Literals([
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
]);
export type WeaveGatewayReasoningLevel = typeof WeaveGatewayReasoningLevel.Type;
export const WeaveGatewayModel = Schema.Struct({
  // ACP's catalog accepts opaque IDs up to 128 characters, including the route name.
  id: TrimmedNonEmptyString.check(
    Schema.makeFilter(
      (id) =>
        JSON.stringify([WEAVE_GATEWAY_ROUTE, id]).length <= 128 ||
        "The model ID is too long for ACP.",
    ),
  ),
  name: Schema.optionalKey(TrimmedNonEmptyString),
  reasoningLevels: Schema.optionalKey(Schema.Array(WeaveGatewayReasoningLevel)),
});
export type WeaveGatewayModel = typeof WeaveGatewayModel.Type;
export const WeaveGatewaySettings = Schema.Struct({
  baseUrl: TrimmedNonEmptyString.check(
    Schema.makeFilter((value) => {
      const url = URL.parse(value);
      return (
        (url !== null &&
          (url.protocol === "https:" || url.protocol === "http:") &&
          !url.username &&
          !url.password &&
          !url.hash &&
          !url.search) ||
        "Use an HTTP or HTTPS API base URL without credentials, query or fragment."
      );
    }),
  ),
  api: Schema.Literals(["openai-responses", "openai-completions"]),
  models: Schema.NonEmptyArray(WeaveGatewayModel).check(
    Schema.isMaxLength(256),
    Schema.makeFilter(
      (models) =>
        new Set(models.map((model) => model.id)).size === models.length ||
        "Use each model ID only once in a gateway.",
    ),
  ),
});
export type WeaveGatewaySettings = typeof WeaveGatewaySettings.Type;

export const AcpRegistrySettings = makeProviderSettingsSchema(
  {
    source: Schema.Literals(["registry", "local"]).pipe(
      Schema.withDecodingDefault(Effect.succeed("registry")),
      Schema.annotateKey({
        title: "ACP source",
        providerSettingsForm: {
          control: "select",
          options: [
            { value: "registry", label: "ACP Registry" },
            { value: "local", label: "Local command" },
          ],
        },
      }),
    ),
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    agentId: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Registry agent ID",
        description: "Agent identifier from the official ACP Registry, for example 'devin'.",
        providerSettingsForm: { placeholder: "devin", clearWhenEmpty: "persist" },
      }),
    ),
    commandPath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Executable override",
        description:
          "Executable on this environment. For registry agents, this overrides the distribution executable while keeping its arguments and environment.",
        providerSettingsForm: { placeholder: "Registry default", clearWhenEmpty: "omit" },
      }),
    ),
    commandArgs: Schema.Array(Schema.String).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    authMethodId: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Authentication method",
        description:
          "Optional ACP authentication method ID. By default, the first agent-managed method is selected.",
        providerSettingsForm: { placeholder: "auto", clearWhenEmpty: "omit" },
      }),
    ),
    distribution: AcpRegistryDistributionPreference.pipe(
      Schema.withDecodingDefault(Effect.succeed("auto")),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    gateway: Schema.optionalKey(WeaveGatewaySettings).pipe(
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    customModels: Schema.Array(CustomModelSetting).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  {
    order: ["source", "agentId", "commandPath", "authMethodId"],
  },
);
export type AcpRegistrySettings = typeof AcpRegistrySettings.Type;
