import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts";
import * as TestProviderHost from "@t3tools/provider-testing/TestProviderHost";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { AcpRegistrySettings, WEAVE_GATEWAY_API_KEY, WeaveGatewaySettings } from "../settings.ts";
import { acpRegistryInstanceEnvironment } from "./gatewayEnvironment.ts";

const gateway = {
  baseUrl: "https://example.invalid/v1",
  api: "openai-responses",
  models: [{ id: "shared" }],
} satisfies WeaveGatewaySettings;
const nativeConfig = Schema.decodeSync(AcpRegistrySettings)({});
const config = Schema.decodeSync(AcpRegistrySettings)({
  source: "local",
  commandPath: "dsh",
  gateway,
});
const layer = TestProviderHost.layer().pipe(Layer.provideMerge(NodeServices.layer));

it.layer(layer)("managed gateway credentials", (it) => {
  it.effect("uses distinct DSH homes and only the selected instance's credentials", () =>
    Effect.gen(function* () {
      const host = {
        DSH_HOME: "original-home",
        weave_gateway_api_key: "ambient-key",
        OPENAI_API_KEY: "ambient-openai",
      };
      const first = {
        config,
        instanceId: ProviderInstanceId.make("acpRegistry_first"),
        environment: [
          { name: WEAVE_GATEWAY_API_KEY, value: "first-fixture-only", sensitive: true },
        ],
      };
      const privateEnv = yield* acpRegistryInstanceEnvironment(first, host);
      const keyless = yield* acpRegistryInstanceEnvironment(
        { ...first, instanceId: ProviderInstanceId.make("acpRegistry_second"), environment: [] },
        host,
      );
      expect(privateEnv[WEAVE_GATEWAY_API_KEY]).toBe("first-fixture-only");
      expect(keyless[WEAVE_GATEWAY_API_KEY]).toBe("weave-keyless");
      expect(privateEnv.DSH_HOME).not.toBe(host.DSH_HOME);
      expect(keyless.DSH_HOME).not.toBe(privateEnv.DSH_HOME);
      expect(privateEnv.DSH_HOME).toBe(
        (yield* acpRegistryInstanceEnvironment(first, host)).DSH_HOME,
      );
      expect(Object.keys(keyless)).not.toContain("weave_gateway_api_key");
      expect(
        (yield* acpRegistryInstanceEnvironment({ ...first, config: nativeConfig }, host)).DSH_HOME,
      ).toBe(host.DSH_HOME);
    }),
  );
});

it("validates routable HTTP addresses and unique model IDs before launching DSH", () => {
  const accepts = Schema.is(WeaveGatewaySettings);
  expect(accepts(gateway)).toBe(true);
  for (const baseUrl of [
    "file:///models",
    "http://name:pass@example.invalid/v1",
    "https://example.invalid/?api_key=private",
  ]) {
    expect(accepts({ ...gateway, baseUrl })).toBe(false);
  }
  for (const models of [
    [],
    [{ id: "same" }, { id: "same" }],
    [{ id: "a".repeat(128) }],
    [{ id: "a", reasoningLevels: ["unknown"] }],
  ]) {
    expect(accepts({ ...gateway, models })).toBe(false);
  }
});
