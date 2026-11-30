import {
  type ProviderInstanceConfig,
  type ProviderInstanceEnvironmentVariable,
  ProviderDriverKind,
} from "@t3tools/contracts";
import {
  WEAVE_GATEWAY_API_KEY,
  WeaveGatewaySettings,
} from "@t3tools/provider-acp-registry/settings";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export const gatewayDriver = ProviderDriverKind.make("acpRegistry");
const gatewayKey = WEAVE_GATEWAY_API_KEY;
export const reasoningLevels = ["minimal", "low", "medium", "high", "xhigh"] as const;
const decodeGateway = Schema.decodeUnknownOption(WeaveGatewaySettings);

export function readGateway(instance: ProviderInstanceConfig | undefined) {
  const config = instance?.config;
  if (
    instance?.driver !== gatewayDriver ||
    !config ||
    typeof config !== "object" ||
    !("gateway" in config)
  )
    return;
  return Option.getOrUndefined(decodeGateway(config.gateway));
}

export function normalizedGatewayUrl(input: string) {
  try {
    const url = new URL(input.trim());
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    return url.href.replace(/\/+$/u, "");
  } catch {
    return null;
  }
}

/** Changing the endpoint never forwards the previously stored key to another destination. */
export function gatewayCredentials(
  instance: ProviderInstanceConfig | undefined,
  url: string,
  replacement: string,
  useWithoutKey: boolean,
) {
  const stored = instance?.environment?.find((variable) => variable.name === gatewayKey);
  const original = readGateway(instance);
  const hasStoredKey =
    !!stored &&
    (stored.valueRedacted === true || typeof stored.value !== "string" || stored.value.length > 0);
  const reuse =
    hasStoredKey &&
    !replacement &&
    !useWithoutKey &&
    original !== undefined &&
    normalizedGatewayUrl(original.baseUrl) === url;
  const valid = !hasStoredKey || !!replacement || useWithoutKey || reuse;
  const environment: ProviderInstanceEnvironmentVariable[] = (instance?.environment ?? []).filter(
    (variable) => variable.name !== gatewayKey,
  );
  if (!useWithoutKey && replacement)
    environment.push({ name: gatewayKey, value: replacement, sensitive: true });
  else if (reuse && stored) environment.push(stored);
  return { hasStoredKey, reuse, valid, environment };
}
