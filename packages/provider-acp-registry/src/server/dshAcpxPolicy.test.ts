import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { dshAcpxPolicyKey, inspectDshAcpxSandbox, prepareDshAcpxPolicy } from "./dshAcpxPolicy.ts";

const decodePatch = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));
const composed = `- id: sandbox-policy
  name: '@deepseek-ai/dsh-sandbox-policy'
  config:
    mode: !!js process.env.DSH_PERMISSION_MODE ?? 'workspace-write'
- id: approval
  name: '@deepseek-ai/dsh-user-approval'
  config:
    policy: !!js >-
      (process.env.DSH_PERMISSION_MODE ?? 'workspace-write') ===
      'danger-full-access' ? 'never' : 'ask'
- id: permission
  name: '@deepseek-ai/dsh-permission-presets'
  config:
    presets:
      restricted: { sandbox: read-only, approval: never }
`;

it("recognizes the desktop ACP dump and preserves a narrower native preset", () => {
  expect(inspectDshAcpxSandbox(composed, undefined)).toEqual({
    mode: "workspace-write",
    approval: "ask",
  });
  expect(inspectDshAcpxSandbox(composed, "read-only").mode).toBe("read-only");
  expect(inspectDshAcpxSandbox(composed + "    defaultPreset: restricted\n", undefined)).toEqual({
    mode: "read-only",
    approval: "never",
  });
  expect(() =>
    inspectDshAcpxSandbox(
      composed.replace("process.env.DSH_PERMISSION_MODE", "process.env.ARBITRARY_MODE"),
      undefined,
    ),
  ).toThrow("无法核实");
});

it.layer(NodeServices.layer)("DSH acpx launch", (it) => {
  it.effect("pins native permissions in the last CLI overlay and retains the gateway", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const cwd = yield* fs.makeTempDirectoryScoped();
      const fixture = path.join(cwd, "fixture.cjs");
      yield* fs.writeFileString(
        fixture,
        "if(process.argv.at(-1)!=='--dump-config')process.exit(2);process.stdout.write(process.env.FIXTURE_DUMP)",
      );
      const command = {
        file: process.execPath,
        args: [fixture, "--profile", "acp", "--patch", "gateway.yml"],
      };
      const env = { FIXTURE_DUMP: composed, WEAVE_GATEWAY_API_KEY: "fixture" };
      const policy = { interactionMode: "plan", runtimeMode: "full-access", cwd } as const;
      const prepared = yield* prepareDshAcpxPolicy(command, env, cwd, policy);
      expect(prepared.scope).toBe("read-only-never");
      expect(prepared.command.args.slice(0, -1)).toEqual([...command.args, "--patch"]);
      expect(prepared.env.WEAVE_GATEWAY_API_KEY).toBe("fixture");
      const json = yield* fs.readFileString(prepared.command.args.at(-1)!);
      const rows = yield* decodePatch(json);
      expect(rows).toEqual([
        { id: "sandbox-policy", config: { mode: "read-only", workspaceRoot: cwd } },
        { id: "approval", config: { policy: "never" } },
        {
          id: "permission",
          config: {
            presets: { weave: { sandbox: "read-only", approval: "never" } },
            defaultPreset: "weave",
          },
        },
      ]);
      expect(dshAcpxPolicyKey(policy)).not.toBe(
        dshAcpxPolicyKey({ ...policy, interactionMode: "default" }),
      );
      const native = yield* prepareDshAcpxPolicy(command, env, cwd, {
        ...policy,
        interactionMode: "default",
      });
      expect(native.command).toBe(command);
    }),
  );
});
