import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import { mergePathValues, setWindowsPath, WindowsShellEnvironment } from "@t3tools/shared/shell";

const desktopExe = "DeepSeek Harness.exe";
export const missingDsh =
  "DeepSeek Harness was not found. Install DeepSeek Harness Desktop or run npm install -g @deepseek-ai/dsh in this environment. For a custom installation, select DeepSeek Harness.exe or dsh.cmd.";
const unquotePath = (command: string) => command.trim().replace(/^"([^"\r\n]+)"$/u, "$1");
export const isDshCommand = (command: string) =>
  /(?:^|[\\/])(?:dsh(?:\.cmd|\.exe)?|DeepSeek Harness\.exe)$/iu.test(unquotePath(command));

// Desktop registers the URL protocol on first run. The install location also covers a fresh NSIS installation.
export const windowsDshRegistryQuery = [
  "$ErrorActionPreference='SilentlyContinue'",
  "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",
  "$owner=(Get-ItemProperty -LiteralPath 'HKCU:\\Software\\DeepSeekHarness\\Command').Directory",
  "if ($owner) { [IO.Path]::GetFullPath([IO.Path]::Combine($owner,'..\\..\\..\\..\\DeepSeek Harness.exe')) }",
  "$protocol=[Microsoft.Win32.Registry]::GetValue('HKEY_CURRENT_USER\\Software\\Classes\\dsh\\shell\\open\\command','','')",
  'if ($protocol -match \'^"([^"]+DeepSeek Harness\\.exe)"\\s+"%1"$\') { $matches[1] }',
  "$uninstall='Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'",
  "Get-ItemProperty -Path ('HKCU:\\'+$uninstall),('HKLM:\\'+$uninstall) | Where-Object { $_.DisplayName -eq 'DeepSeek Harness' -and $_.InstallLocation } | ForEach-Object { [IO.Path]::Combine($_.InstallLocation,'DeepSeek Harness.exe') }",
  "exit 0",
].join("; ");

type Launch = {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly env: NodeJS.ProcessEnv;
};

export const makeWindowsDshResolver = Effect.fn("WindowsDsh.makeResolver")(function* (options: {
  readonly resolveExecutable: (
    command: string,
    env: NodeJS.ProcessEnv,
  ) => Effect.Effect<string | undefined>;
  readonly npmEntry: (root: string) => Effect.Effect<string | undefined>;
  readonly registeredDesktops: Effect.Effect<ReadonlyArray<string>>;
  readonly npmPrefix: (env: NodeJS.ProcessEnv) => Effect.Effect<string | undefined>;
  readonly hostEnvironment: NodeJS.ProcessEnv;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const isFile = (file: string) =>
    fs.stat(file).pipe(
      Effect.option,
      Effect.map((s) => Option.isSome(s) && s.value.type === "File"),
    );
  const registeredDesktops = yield* Effect.cachedWithTTL(options.registeredDesktops, "10 seconds");
  const windowsEnvironment = yield* WindowsShellEnvironment;
  const updatedPath = yield* Effect.cachedWithTTL(
    windowsEnvironment(["PATH"], { loadProfile: false }),
    "10 seconds",
  );
  const desktop = Effect.fn("WindowsDsh.desktop")(function* (root: string, env: NodeJS.ProcessEnv) {
    const exe = path.join(root, desktopExe);
    const archive = path.join(root, "resources", "app.asar");
    const shim = path.join(root, "resources", "runtime", "cli", "bin", "dsh.cmd");
    if (!(yield* isFile(exe)) || !(yield* isFile(archive)) || !(yield* isFile(shim)))
      return undefined;
    // This is the official Desktop dsh.cmd invocation. Only Electron can open paths inside app.asar.
    return {
      command: exe,
      args: [
        "--expose-internals",
        path.join(
          archive,
          "dsh",
          "node_modules",
          "@deepseek-ai",
          "dsh-desktop-host",
          "lib",
          "cli.js",
        ),
      ],
      env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
    } satisfies Launch;
  });
  const cli = Effect.fn("WindowsDsh.cli")(function* (command: string, env: NodeJS.ProcessEnv) {
    const file = path.basename(command).toLowerCase();
    if (file === "dsh.exe") return { command, args: [], env } satisfies Launch;
    if (file === desktopExe.toLowerCase()) return yield* desktop(path.dirname(command), env);
    if (file !== "dsh.cmd") return undefined;
    const bin = path.dirname(command);
    if (/[\\/]resources[\\/]runtime[\\/]cli[\\/]bin$/iu.test(bin)) {
      return yield* desktop(path.resolve(bin, "..", "..", "..", ".."), env);
    }
    let script = yield* options.npmEntry(path.join(bin, "node_modules", "@deepseek-ai", "dsh"));
    if (!script) {
      // pnpm's global command directory and its virtual store can be on different paths.
      const shim = yield* fs.readFileString(command).pipe(Effect.option);
      const run =
        Option.isSome(shim) &&
        /^\s*(?:"%~dp0\\node\.exe"|@?node(?:\.exe)?)\s+"([^"\r\n]+)"\s+%\*\s*$/imu.exec(shim.value);
      if (run) {
        const target = run[1]!
          .replace(/^%~dp0[\\/]/iu, () => bin + path.sep)
          .replace(/[\\/]/gu, path.sep);
        if (path.isAbsolute(target) && !target.includes("%")) {
          const entry = path.normalize(target);
          const root = /^(.*[\\/]node_modules[\\/]@deepseek-ai[\\/]dsh)[\\/]/iu.exec(entry)?.[1];
          if (root && (yield* options.npmEntry(root))?.toLowerCase() === entry.toLowerCase())
            script = entry;
        }
      }
    }
    if (!script) return undefined;
    const node =
      (yield* options.resolveExecutable(path.join(bin, "node.exe"), env)) ??
      (yield* options.resolveExecutable("node.exe", env));
    return node ? ({ command: node, args: [script], env } satisfies Launch) : undefined;
  });
  return Effect.fn("WindowsDsh.resolve")(function* (configured: string, env: NodeJS.ProcessEnv) {
    const requested = unquotePath(configured);
    const command = yield* options.resolveExecutable(requested, env);
    if (command) {
      const launch = yield* cli(command, env);
      if (launch) return launch;
    }
    if (/^dsh(?:\.cmd|\.exe)?$/iu.test(requested)) {
      for (const base of [
        env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs"),
        env.ProgramFiles,
      ]) {
        if (base && path.isAbsolute(base)) {
          const launch = yield* desktop(path.join(base, "DeepSeek Harness"), env);
          if (launch) return launch;
        }
      }
      for (const registered of yield* registeredDesktops) {
        if (
          !path.isAbsolute(registered) ||
          path.basename(registered).toLowerCase() !== desktopExe.toLowerCase()
        )
          continue;
        const launch = yield* desktop(path.dirname(registered), env);
        if (launch) return launch;
      }
      const previousPath = env.PATH ?? env.Path ?? env.path;
      const hostPath =
        options.hostEnvironment.PATH ??
        options.hostEnvironment.Path ??
        options.hostEnvironment.path;
      if (previousPath && previousPath === hostPath) {
        const merged = mergePathValues(previousPath, (yield* updatedPath).PATH, "win32");
        if (merged && merged !== previousPath) {
          const updated = { ...env };
          setWindowsPath(updated, merged);
          const fresh = yield* options.resolveExecutable(requested, updated);
          if (fresh) {
            const launch = yield* cli(fresh, updated);
            if (launch) return launch;
          }
        }
      }
      const directories = [env.npm_config_prefix ?? env.NPM_CONFIG_PREFIX, env.PNPM_HOME];
      const appData = env.APPDATA ?? env.AppData;
      if (appData) directories.push(path.join(appData, "npm"));
      if (env.LOCALAPPDATA) {
        directories.push(
          path.join(env.LOCALAPPDATA, "pnpm"),
          path.join(env.LOCALAPPDATA, "pnpm", "bin"),
        );
      }
      if (env.PNPM_HOME) directories.push(path.join(env.PNPM_HOME, "bin"));
      for (const directory of directories) {
        if (!directory || !path.isAbsolute(directory)) continue;
        const wrapper = yield* options.resolveExecutable(path.join(directory, "dsh.cmd"), env);
        if (wrapper && wrapper !== command) {
          const launch = yield* cli(wrapper, env);
          if (launch) return launch;
        }
      }
      const prefix = yield* options.npmPrefix(env);
      if (prefix && path.isAbsolute(prefix)) {
        const wrapper = yield* options.resolveExecutable(path.join(prefix, "dsh.cmd"), env);
        if (wrapper && wrapper !== command) {
          const launch = yield* cli(wrapper, env);
          if (launch) return launch;
        }
      }
    }
    if (command)
      return yield* Effect.fail(
        "DeepSeek Harness was not found. The selected launcher could not be resolved. Select DeepSeek Harness.exe from a complete Desktop installation or the official npm/pnpm dsh.cmd with node.exe available.",
      );
    return undefined;
  });
});
