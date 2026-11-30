import { sha256 } from "@noble/hashes/sha2";
import type { ProviderInstanceEnvironment, ProviderInstanceId } from "@t3tools/contracts";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as Path from "effect/Path";
import { WEAVE_GATEWAY_API_KEY, type AcpRegistrySettings } from "../settings.ts";

/** Use the same credentials and DSH session home for probes, tools and real agent turns. */
export const acpRegistryInstanceEnvironment = Effect.fn("AcpRegistry.instanceEnvironment")(
  function* (
    input: {
      readonly instanceId: ProviderInstanceId;
      readonly config: AcpRegistrySettings;
      readonly environment: ProviderInstanceEnvironment;
    },
    hostEnvironment: NodeJS.ProcessEnv,
  ) {
    const merged = yield* mergeProviderInstanceEnvironment(input.environment, hostEnvironment);
    if (!input.config.gateway) return merged;
    const host = yield* ProviderHost.ProviderHost;
    const path = yield* Path.Path;
    const directory = Hex.encode(sha256(new TextEncoder().encode(input.instanceId)));
    const key = input.environment.find(
      (variable) => variable.name === WEAVE_GATEWAY_API_KEY,
    )?.value;
    // pi-ai's OpenAI transports require a bearer string even on a keyless local server.
    // Never let a host/global key, or a key in the user's DSH credential store, fill that slot.
    const env = Object.fromEntries(
      Object.entries(merged).filter(
        ([name]) =>
          name.toUpperCase() !== WEAVE_GATEWAY_API_KEY && name.toUpperCase() !== "DSH_HOME",
      ),
    );
    return {
      ...env,
      DSH_HOME: path.join(host.paths.stateDir, "gateway-harnesses", directory),
      [WEAVE_GATEWAY_API_KEY]: typeof key === "string" && key.length > 0 ? key : "weave-keyless",
    };
  },
);
