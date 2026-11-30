import { WeaveGatewayCatalogError, type WeaveGatewayCatalogInput } from "@t3tools/contracts";
import {
  WEAVE_GATEWAY_API_KEY,
  WeaveGatewaySettings,
} from "@t3tools/provider-acp-registry/settings";
import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ServerSettings from "../serverSettings.ts";
import { TEXT_GENERATOR_DRIVERS } from "../textGeneration/textGeneratorDrivers.ts";

const decodeSavedGateway = Schema.decodeUnknownOption(
  Schema.Struct({ gateway: WeaveGatewaySettings }),
);
const decodeBaseUrl = Schema.decodeUnknownOption(WeaveGatewaySettings.fields.baseUrl);
const canonicalBase = (url: string) => new URL(url).href.replace(/\/+$/, "");

export const listWeaveGatewayModels = Effect.fn("WeaveGateway.listModels")(function* (
  input: WeaveGatewayCatalogInput,
) {
  const base = decodeBaseUrl(input.baseUrl);
  if (Option.isNone(base)) {
    return yield* new WeaveGatewayCatalogError({
      reason: "invalid_url",
      message: "Enter a valid HTTP or HTTPS API base URL.",
    });
  }
  const baseUrl = canonicalBase(base.value);
  let apiKey = input.apiKey?.trim() ?? "";
  if (input.instanceId !== undefined && input.apiKey === undefined) {
    const store = yield* ServerSettings.ServerSettingsService;
    const settings = yield* store.getSettings.pipe(
      Effect.mapError(
        () =>
          new WeaveGatewayCatalogError({
            reason: "key_unavailable",
            message: "The saved gateway credential could not be read.",
          }),
      ),
    );
    const instance = settings.providerInstances[input.instanceId];
    const saved = decodeSavedGateway(instance?.config);
    // Pair the saved credential with its original base URL, including its path on multi-tenant relays.
    if (
      instance?.driver !== "acpRegistry" ||
      Option.isNone(saved) ||
      canonicalBase(saved.value.gateway.baseUrl) !== baseUrl
    ) {
      return yield* new WeaveGatewayCatalogError({
        reason: "saved_key_mismatch",
        message: "Enter a credential for the new gateway address, or connect without a key.",
      });
    }
    const variable = instance.environment?.find((item) => item.name === WEAVE_GATEWAY_API_KEY);
    if (variable) {
      const value =
        typeof variable.value === "string"
          ? variable.value
          : (yield* (yield* SecretResolver.SecretResolver).read([variable.value]))[0];
      if (!value?.trim() && (typeof variable.value !== "string" || variable.valueRedacted)) {
        return yield* new WeaveGatewayCatalogError({
          reason: "key_unavailable",
          message: "The saved gateway credential could not be read.",
        });
      }
      apiKey = value?.trim() ?? "";
    }
  }
  const catalog = yield* TEXT_GENERATOR_DRIVERS.openaiCompatible
    .listModels({
      baseUrl,
      apiKey,
      label: "Model service",
    })
    .pipe(
      Effect.withTracerEnabled(false),
      // A gateway's error body may include part of the submitted credential.
      Effect.mapError(
        (error) =>
          new WeaveGatewayCatalogError({
            reason: "catalog_failed",
            message: "Could not read the model service catalog. You can enter a model ID manually.",
            ...(error.status === undefined ? {} : { status: error.status }),
          }),
      ),
    );
  return { models: [...new Set(catalog.map((model) => model.id))] };
});
