import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { WindowsShellEnvironment } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { makeWindowsDshResolver } from "./windowsDsh.ts";

it.layer(NodeServices.layer)("Windows DeepSeek Harness", (it) => {
  it.effect.each(["default", "exe", "wrapper", "protocol"] as const)(
    "uses Desktop's bundled CLI in %s mode",
    (mode) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const directory = yield* fs.makeTempDirectoryScoped();
        const base =
          mode === "default"
            ? path.join(directory, "Programs", "DeepSeek Harness")
            : path.join(directory, "自定义 DSH");
        const exe = path.join(base, "DeepSeek Harness.exe");
        const bin = path.join(base, "resources", "runtime", "cli", "bin");
        const wrapper = path.join(bin, "dsh.cmd");
        const asar = path.join(base, "resources", "app.asar");
        const env = { LOCALAPPDATA: directory, ELECTRON_RUN_AS_NODE: "0" };
        yield* fs.makeDirectory(bin, { recursive: true });
        for (const file of [wrapper, asar, exe]) yield* fs.writeFileString(file, "");
        const resolve = yield* makeWindowsDshResolver({
          hostEnvironment: env,
          resolveExecutable: (name) =>
            Effect.succeed([exe, wrapper].includes(name) ? name : undefined),
          npmEntry: () => Effect.undefined,
          npmPrefix: () => Effect.die("unexpected npm lookup"),
          registeredDesktops:
            mode === "protocol" ? Effect.succeed([exe]) : Effect.die("unexpected registry lookup"),
        });
        const requested = mode === "wrapper" ? wrapper : mode === "exe" ? '"' + exe + '"' : "dsh";
        expect(yield* resolve(requested, env)).toEqual({
          command: exe,
          args: [
            "--expose-internals",
            path.join(
              asar,
              "dsh",
              "node_modules",
              "@deepseek-ai",
              "dsh-desktop-host",
              "lib",
              "cli.js",
            ),
          ],
          env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
        });
        expect(env.ELECTRON_RUN_AS_NODE).toBe("0");
      }),
  );
  it.effect(
    "keeps a working PATH command ahead of Desktop and never substitutes an explicit missing path",
    () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const directory = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();
        const exe = path.join(directory, "dsh.exe");
        const env = { PATH: directory };
        const resolve = yield* makeWindowsDshResolver({
          hostEnvironment: env,
          resolveExecutable: (name) => Effect.succeed(name === "dsh" ? exe : undefined),
          npmEntry: () => Effect.die("unexpected npm lookup"),
          npmPrefix: () => Effect.die("unexpected npm lookup"),
          registeredDesktops: Effect.die("unexpected Desktop lookup"),
        });
        expect(yield* resolve("dsh", env)).toEqual({ command: exe, args: [], env });
        expect(
          yield* resolve(path.join(directory, "missing", "DeepSeek Harness.exe"), env),
        ).toBeUndefined();
      }),
  );
  it.effect(
    "resolves a pnpm shim to the installed package entry through a refreshed Windows PATH",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const directory = yield* fs.makeTempDirectoryScoped();
        const bin = path.join(directory, "pnpm");
        const pkg = path.join(directory, "global", "5", "node_modules", "@deepseek-ai", "dsh");
        const shim = path.join(bin, "dsh.cmd");
        const script = path.join(pkg, "lib", "bin.js");
        const node = path.join(directory, "node.exe");
        yield* fs.makeDirectory(bin);
        yield* fs.writeFileString(
          shim,
          '  node  "%~dp0\\..\\global\\5\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js" %*\r\n',
        );
        const env = { PATH: "C:\\Windows" };
        const resolve = yield* makeWindowsDshResolver({
          hostEnvironment: env,
          resolveExecutable: (name, environment) =>
            Effect.succeed(
              name === "node.exe"
                ? node
                : name === "dsh" && environment.PATH?.includes(bin)
                  ? shim
                  : undefined,
            ),
          npmEntry: (name) => Effect.succeed(name === pkg ? script : undefined),
          npmPrefix: () => Effect.die("unexpected npm lookup"),
          registeredDesktops: Effect.succeed([]),
        }).pipe(
          Effect.provideService(WindowsShellEnvironment, () => Effect.succeed({ PATH: bin })),
        );
        expect(yield* resolve("dsh", env)).toEqual({
          command: node,
          args: [script],
          env: { PATH: env.PATH + ";" + bin },
        });
        expect(env.PATH).toBe("C:\\Windows");
      }),
  );
});
