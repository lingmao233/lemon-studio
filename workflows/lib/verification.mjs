import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

export const suites = {
  auto: ["auto-detect", "(automatically select the matching test suite for this project)"],
  none: ["none", "(skip automated tests; verify by workspace diff and review only)"],
  "node-test-web": ["node", "--test", "--test-reporter=tap", "apps/web/test/**/*.test.mjs"],
  "node-test-apps": [
    "node",
    "--test",
    "--test-reporter=tap",
    "apps/web/test/**/*.test.mjs",
    "apps/server/src/**/*.test.mjs",
  ],
  "node-test": ["node", "--test", "--test-reporter=tap"],
  "npm-test": ["npm", "test"],
  "bun-test": ["bun", "test"],
  pytest: ["python", "-m", "pytest"],
  "cargo-test": ["cargo", "test"],
  "go-test": ["go", "test", "./..."],
  "dotnet-test": ["dotnet", "test"],
};

// oxlint-disable-next-line t3code/no-global-process-runtime -- This standalone Node verifier also runs outside the T3 Effect runtime.
const isWindows = process.platform === "win32";
const testTimeout = 600_000;

async function available(path) {
  return NodeFSP.access(path, NodeFS.constants.X_OK).then(
    () => true,
    () => false,
  );
}

async function executable(name) {
  const paths = (process.env.PATH ?? "").split(NodePath.delimiter).filter(NodePath.isAbsolute);
  for (const dir of paths) {
    const file = NodePath.join(dir, isWindows ? name + ".exe" : name);
    if (await available(file)) return file;
  }
  throw new Error(`在运行服务的电脑上找不到命令 ${name}。请安装对应工具并重新启动应用。`);
}

async function testCommand(preset) {
  if (!Object.hasOwn(suites, preset)) throw new Error("所选测试命令不在预设列表中。");
  const [name, ...args] = suites[preset];
  if (name === "npm") {
    const node = await executable("node");
    const paths = [
      NodePath.dirname(node),
      ...(process.env.PATH ?? "").split(NodePath.delimiter).filter(NodePath.isAbsolute),
    ];
    for (const dir of paths) {
      for (const script of [
        NodePath.join(dir, "node_modules/npm/bin/npm-cli.js"),
        NodePath.join(dir, "../lib/node_modules/npm/bin/npm-cli.js"),
      ]) {
        if (await available(script)) return [node, script, ...args];
      }
      if (!isWindows && (await available(NodePath.join(dir, "npm"))))
        return [NodePath.join(dir, "npm"), ...args];
    }
    throw new Error("在运行服务的电脑上找不到 npm。");
  }
  if (name === "python" && !isWindows) {
    return [await executable("python3").catch(() => executable("python")), ...args];
  }
  return [await executable(name), ...args];
}

// Keep both ends: test summaries are usually at the end, and a patch starts with its file names.
function bounded(limit) {
  let length = 0;
  let head = "";
  let tail = "";
  return {
    append(chunk) {
      length += chunk.length;
      head = (head + chunk).slice(0, limit / 2);
      tail = (tail + chunk).slice(-limit / 2);
    },
    get text() {
      if (length <= head.length) return head;
      return length > limit
        ? head + "\n… [output truncated] …\n" + tail
        : head + tail.slice(-(length - head.length));
    },
  };
}

function run(binary, args, cwd, { signal, env, timeout = 30_000, limit = 24_000 } = {}) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = NodeChildProcess.spawn(binary, args, {
      cwd,
      env: env ?? process.env,
      shell: false,
      windowsHide: true,
      detached: !isWindows,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout = bounded(limit);
    const output = bounded(limit);
    let timedOut = false;
    function kill() {
      if (!child.pid) return;
      if (isWindows) {
        const taskkill = NodePath.join(
          process.env.SystemRoot ?? "C:\\Windows",
          "System32",
          "taskkill.exe",
        );
        const killer = NodeChildProcess.spawn(taskkill, ["/PID", String(child.pid), "/T", "/F"], {
          windowsHide: true,
          stdio: "ignore",
          shell: false,
        });
        killer.on("error", () => child.kill());
      } else {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* already stopped */
        }
      }
      // A grandchild may retain a pipe after its parent exits, especially on Windows.
      child.stdout.destroy();
      child.stderr.destroy();
    }
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeout);
    signal?.addEventListener("abort", kill, { once: true });
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      stdout.append(chunk);
      output.append(chunk);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => output.append(chunk));
    child.once("error", reject);
    child.once("close", (exitCode, exitSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", kill);
      if (signal?.aborted) return reject(signal.reason ?? new Error("已取消"));
      resolve({ exitCode, timedOut, exitSignal, stdout: stdout.text, output: output.text });
    });
  });
}

async function git(cwd, args, { signal, adjust = {}, limit, allowed = [0] } = {}) {
  const env = { ...process.env };
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ]) {
    delete env[key];
  }
  Object.assign(env, adjust, { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" });
  const result = await run(
    await executable("git"),
    [
      "-c",
      `core.hooksPath=${isWindows ? "NUL" : "/dev/null"}`,
      "-c",
      "core.quotePath=false",
      ...args,
    ],
    cwd,
    { signal, env, limit, timeout: 120_000 },
  );
  if (result.timedOut || !allowed.includes(result.exitCode)) {
    throw new Error(`Git 命令 ${args[0]} 失败：${result.output.slice(-1500)}`);
  }
  return result;
}

// A private index captures existing edits, staged changes and untracked files, without touching the user's index.
export async function snapshot(project, signal) {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "weave-index-"));
  const options = { signal, adjust: { GIT_INDEX_FILE: NodePath.join(dir, "index") } };
  try {
    const index = await git(
      project,
      ["rev-parse", "--path-format=absolute", "--git-path", "index"],
      { signal },
    );
    try {
      await NodeFSP.copyFile(index.stdout.trim(), options.adjust.GIT_INDEX_FILE);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await git(project, ["read-tree", "--empty"], options);
    }
    await git(project, ["add", "--all", "--", "."], options);
    return (await git(project, ["write-tree"], options)).stdout.trim();
  } finally {
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
}

// Inspect the same Git tree that the verifier recorded, including uncommitted work.
// Never dereference a link, traverse outside the project, or dump file contents into the journal.
export async function snapshotContains(project, tree, file, quote, signal) {
  if (
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(tree) ||
    !file ||
    file.length > 1024 ||
    /[\\:\x00-\x1f]/.test(file) ||
    file
      .split("/")
      .some((part) => !part || part === "." || part === ".." || part.toLowerCase() === ".git")
  )
    return false;
  const info = await git(project, ["--literal-pathspecs", "ls-tree", "-z", tree, "--", file], {
    signal,
  });
  const [, oid] = /^100(?:644|755) blob ([0-9a-f]{40,64})\t/.exec(info.stdout) ?? [];
  if (!oid) return false;
  const size = Number((await git(project, ["cat-file", "-s", oid], { signal })).stdout.trim());
  if (!Number.isSafeInteger(size) || size > 1024 * 1024) return false;
  const blob = await git(project, ["cat-file", "blob", oid], { signal, limit: size + 1 });
  return !blob.stdout.includes("\0") && blob.stdout.replace(/\r\n/g, "\n").includes(quote);
}

function baselineRef(runId) {
  return (
    "refs/weave-studio/baselines/" + NodeCrypto.createHash("sha256").update(runId).digest("hex")
  );
}

export async function captureBaseline(project, runId, signal) {
  if (!NodePath.isAbsolute(project))
    throw new Error("请选择运行服务的电脑上的项目目录，并使用绝对路径。");
  const cwd = await NodeFSP.realpath(project);
  const ref = baselineRef(runId);
  const existing = await git(cwd, ["rev-parse", "--verify", "--quiet", ref], {
    signal,
    allowed: [0, 1],
  });
  if (existing.exitCode === 0) return existing.stdout.trim();
  const tree = await snapshot(cwd, signal);
  await git(cwd, ["update-ref", ref, tree, "0".repeat(tree.length)], { signal });
  return tree;
}

export async function releaseBaseline(project, runId) {
  if (!NodePath.isAbsolute(project)) return;
  // No resource was acquired if validation failed before a baseline could be written.
  const present = await git(project, ["rev-parse", "--verify", "--quiet", baselineRef(runId)], {
    allowed: [0, 1],
  }).catch(() => null);
  if (present?.exitCode === 0)
    await git(project, ["update-ref", "-d", baselineRef(runId), present.stdout.trim()]);
}

async function pathExists(filePath) {
  return NodeFSP.access(filePath).then(
    () => true,
    () => false,
  );
}

async function hasMatchingFile(dir, pattern, maxDepth = 4) {
  if (maxDepth < 0) return false;
  try {
    const entries = await NodeFSP.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && pattern.test(entry.name)) return true;
      if (entry.isDirectory() && entry.name !== "node_modules" && entry.name !== ".git") {
        if (await hasMatchingFile(NodePath.join(dir, entry.name), pattern, maxDepth - 1)) {
          return true;
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}

export async function resolveAutoPreset(project) {
  if (await hasMatchingFile(NodePath.join(project, "apps", "web", "test"), /\.test\.mjs$/)) {
    return "node-test-web";
  }
  if (await pathExists(NodePath.join(project, "Cargo.toml"))) return "cargo-test";
  if (await pathExists(NodePath.join(project, "go.mod"))) return "go-test";
  if (
    (await pathExists(NodePath.join(project, "bun.lock"))) ||
    (await pathExists(NodePath.join(project, "bun.lockb")))
  ) {
    return "bun-test";
  }
  try {
    const pkg = JSON.parse(await NodeFSP.readFile(NodePath.join(project, "package.json"), "utf8"));
    const script = typeof pkg?.scripts?.test === "string" ? pkg.scripts.test.trim() : "";
    if (script && !/no test specified/i.test(script)) return "npm-test";
  } catch {
    /* ignore */
  }
  for (const marker of ["pyproject.toml", "pytest.ini", "conftest.py"]) {
    if (await pathExists(NodePath.join(project, marker))) return "pytest";
  }
  try {
    const rootEntries = await NodeFSP.readdir(project);
    if (rootEntries.some((name) => /\.(?:csproj|sln)$/i.test(name))) return "dotnet-test";
    if (rootEntries.some((name) => /\.test\.m?js$/i.test(name))) return "node-test";
  } catch {
    /* ignore */
  }
  if (await hasMatchingFile(NodePath.join(project, "test"), /\.test\.m?js$/i)) return "node-test";
  if (await hasMatchingFile(NodePath.join(project, "tests"), /\.test\.m?js$/i)) return "node-test";
  return "none";
}

export async function verify(project, base, preset, signal) {
  if (!Object.hasOwn(suites, preset) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base))
    throw new Error("测试命令或基线版本无效。");
  const effectivePreset = preset === "auto" ? await resolveAutoPreset(project) : preset;
  const command =
    effectivePreset === "none"
      ? preset === "auto"
        ? "自动识别：未检测到测试套件，跳过测试仅做改动复核"
        : "无需运行测试（仅模型复核）"
      : (preset === "auto" ? `[auto → ${effectivePreset}] ` : "") +
        suites[effectivePreset].join(" ");
  let test;
  if (effectivePreset === "none") {
    test = {
      exitCode: 0,
      output: "未执行自动化测试命令，仅记录工作区改动供决策模型复核。",
      timedOut: false,
    };
  } else {
    try {
      const [bin, ...args] = await testCommand(effectivePreset);
      const env = { ...process.env };
      // Inherited test-runner IPC makes a nested node --test silently skip discovery.
      delete env.NODE_TEST_CONTEXT;
      test = await run(bin, args, project, { signal, env, timeout: testTimeout, limit: 16_000 });
    } catch (error) {
      signal?.throwIfAborted();
      test = { exitCode: null, output: String(error), timedOut: false };
    }
  }
  let diff = "";
  let changes = [];
  let diffError = "";
  let workspaceTree = "";
  try {
    workspaceTree = await snapshot(project, signal);
    const opts = ["--no-ext-diff", "--no-textconv", "--no-renames", "--no-color"];
    const scope = [base, workspaceTree, "--", "."];
    const [patch, names] = await Promise.all([
      git(project, ["diff", ...opts, ...scope], { signal, limit: 24_000 }),
      git(project, ["diff", "--relative", "--name-status", ...opts, ...scope], {
        signal,
        limit: 8_000,
      }),
    ]);
    diff = patch.stdout;
    changes = names.stdout.trimEnd().split(/\r?\n/).filter(Boolean);
  } catch (error) {
    signal?.throwIfAborted();
    diffError = "\n无法核对工作目录的代码差异：" + String(error);
  }
  const passMarkers = {
    "node-test": /^# pass [1-9]\d*\s*$/m,
    "node-test-web": /^# pass [1-9]\d*\s*$/m,
    "node-test-apps": /^# pass [1-9]\d*\s*$/m,
    "bun-test": /\b[1-9]\d* pass(?:ed)?\b/,
    pytest: /\b[1-9]\d* passed\b/,
    "cargo-test": /test result: ok\. [1-9]\d* passed/,
  };
  const noTests =
    effectivePreset !== "none" &&
    test.exitCode === 0 &&
    ((Object.hasOwn(passMarkers, effectivePreset) &&
      !passMarkers[effectivePreset].test(test.output)) ||
      (effectivePreset === "go-test" &&
        !test.output
          .split(/\r?\n/)
          .some((line) => /^ok\s/.test(line) && !/\[no tests to run\]/.test(line))) ||
      (["npm-test", "dotnet-test"].includes(effectivePreset) &&
        /^No tests? (?:were |was |is )?(?:found|available|discovered)\b/im.test(test.output)));
  return {
    command,
    testExecuted: effectivePreset !== "none",
    exitCode: test.exitCode,
    timedOut: test.timedOut,
    passed: test.exitCode === 0 && !test.timedOut && !noTests && !diffError,
    output:
      test.output +
      (noTests ? "\n测试命令没有报告任何通过的用例。" : "") +
      (test.timedOut ? "\n测试进程已超时。" : "") +
      diffError,
    diff,
    changes,
    workspaceTree,
  };
}

// T3's step-list projection converts values over 8,000 serialized characters into plain text.
export function presentEvidence(evidence) {
  const max = 7_500;
  const preview = { ...evidence, pages: 0 };
  const pages = [];
  if (JSON.stringify(preview).length <= max) return { preview, pages };
  for (const [field, value] of Object.entries({
    output: evidence.output,
    diff: evidence.diff,
    changes: evidence.changes.join("\n"),
  })) {
    let rest = value;
    while (rest.length) {
      let size = Math.min(rest.length, 6_000);
      while (JSON.stringify({ field, text: rest.slice(0, size) }).length > max)
        size = Math.floor(size / 2);
      if (size < rest.length && /[\uD800-\uDBFF]/.test(rest[size - 1])) size--;
      pages.push({ field, text: rest.slice(0, size) });
      rest = rest.slice(size);
    }
  }
  preview.pages = pages.length;
  let size = 2_200;
  const excerpt = (text) =>
    text.length <= size ? text : text.slice(0, size / 2) + "\n…\n" + text.slice(-size / 2);
  do {
    preview.output = excerpt(evidence.output);
    preview.diff = excerpt(evidence.diff);
    preview.changes = excerpt(evidence.changes.join("\n")).split("\n").filter(Boolean);
    size = Math.floor(size / 2);
  } while (JSON.stringify(preview).length > max);
  return { preview, pages };
}
