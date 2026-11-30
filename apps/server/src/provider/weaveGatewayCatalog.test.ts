import { it } from "@effect/vitest";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { expect, vi } from "vite-plus/test";

import * as ServerSettings from "../serverSettings.ts";
import { listWeaveGatewayModels } from "./weaveGatewayCatalog.ts";

const instanceId = ProviderInstanceId.make("ds");
const baseUrl = "http://example.test/team-a/v1";
const layer = Layer.mergeAll(
  FetchHttpClient.layer,
  Layer.mock(SecretResolver.SecretResolver)({ read: () => Effect.succeed([]) }),
  ServerSettings.layerTest({
    providerInstances: {
      [instanceId]: {
        driver: ProviderDriverKind.make("acpRegistry"),
        enabled: true,
        config: { gateway: { baseUrl, api: "openai-responses", models: [{ id: "deepseek-pro" }] } },
        environment: [
          { name: "WEAVE_GATEWAY_API_KEY", value: "saved-test-value", sensitive: true },
        ],
      },
    },
  }),
);

it.effect(
  "loads the gateway model IDs with its saved credential, without following redirects",
  () =>
    Effect.gen(function* () {
      const upstream = vi.fn<typeof fetch>(async (url, init) => {
        expect(String(url)).toBe(baseUrl + "/models");
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer saved-test-value");
        expect(init?.redirect).toBe("error");
        return Response.json({
          data: [{ id: "deepseek-pro" }, { id: "deepseek-flash" }, { id: "deepseek-pro" }],
        });
      });
      const result = yield* listWeaveGatewayModels({ instanceId, baseUrl: baseUrl + "/" }).pipe(
        Effect.provide(layer),
        Effect.provideService(FetchHttpClient.Fetch, upstream),
      );
      expect(result.models).toEqual(["deepseek-flash", "deepseek-pro"]);
    }),
);

it.effect("does not send an instance's saved credential to another route on the same host", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>();
    const err = yield* listWeaveGatewayModels({
      instanceId,
      baseUrl: baseUrl.replace("team-a", "team-b"),
    }).pipe(
      Effect.flip,
      Effect.provide(layer),
      Effect.provideService(FetchHttpClient.Fetch, upstream),
    );
    expect(err.reason).toBe("saved_key_mismatch");
    expect(upstream).not.toHaveBeenCalled();
  }),
);

it.effect("returns the HTTP status without copying a gateway's error body or key to the UI", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>(async (_url, init) => {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer entered-test-value");
      return Response.json({ error: { message: "invalid entered-test-value" } }, { status: 401 });
    });
    const err = yield* listWeaveGatewayModels({ baseUrl, apiKey: "entered-test-value" }).pipe(
      Effect.flip,
      Effect.provide(layer),
      Effect.provideService(FetchHttpClient.Fetch, upstream),
    );
    expect(err).toMatchObject({ reason: "catalog_failed", status: 401 });
    expect(JSON.stringify(err)).not.toContain("entered-test-value");
  }),
);
