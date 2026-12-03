using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

// Build with the Windows .NET Framework compiler. The tray owns the local server.
internal static class WeaveStudio {
    static readonly string install = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string app = "Lemon Studio";
    static string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WeaveStudio", "data");
    static int port = 4783;
    static bool noBrowser, stopping, ready, pairing;
    static Process server;
    static SafeFileHandle serverJob;
    static NotifyIcon tray;
    static Control ui;
    static DesktopWindow window;
    static string startupError;

    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        try {
            bool quit = false;
            for (int i = 0; i < args.Length; i++) {
                switch (args[i]) {
                    case "--quit": quit = true; break;
                    case "--no-browser": noBrowser = true; break;
                    case "--port":
                        if (++i >= args.Length || !int.TryParse(args[i], out port) || port < 1 || port > 65535) throw new ArgumentException("端口应为 1 至 65535 的整数。");
                        break;
                    case "--data-dir":
                        if (++i >= args.Length || !Path.IsPathRooted(args[i])) throw new ArgumentException("数据目录需要使用绝对路径。");
                        data = Path.GetFullPath(args[i]); break;
                    default: throw new ArgumentException("无法识别启动参数：" + args[i]);
                }
            }
            byte[] identity;
            using (var sha = SHA256.Create()) identity = sha.ComputeHash(Encoding.UTF8.GetBytes(install.ToUpperInvariant()));
            string name = @"Local\WeaveStudio-" + BitConverter.ToString(identity, 0, 12).Replace("-", "");
            bool owner;
            using (var mutex = new Mutex(true, name, out owner))
            using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-show"))
            using (var close = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-quit")) {
                if (!owner) {
                    if (!quit) { if (!noBrowser) show.Set(); return 0; }
                    close.Set();
                    try { if (!mutex.WaitOne(20000)) return 1; }
                    catch (AbandonedMutexException) { }
                    mutex.ReleaseMutex();
                    return 0;
                }
                if (quit) return 0;
                Directory.CreateDirectory(Path.Combine(data, "userdata"));
                string settings = Path.Combine(data, "userdata", "settings.json");
                if (!File.Exists(settings)) File.WriteAllText(settings, "{\"workflowsEnabled\":true}");
                using (ui = new Control())
                using (tray = new NotifyIcon())
                using (var menu = new ContextMenuStrip())
                using (var timer = new System.Windows.Forms.Timer()) {
                    ui.CreateControl();
                    tray.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                    tray.Text = app + " · 正在启动";
                    menu.Items.Add("打开协作画布", null, delegate { OpenCanvas(); });
                    menu.Items.Add("退出 Lemon Studio", null, delegate { Stop(); });
                    tray.ContextMenuStrip = menu;
                    tray.DoubleClick += delegate { OpenCanvas(); };
                    tray.Visible = true;
                    if (!noBrowser) OpenCanvas();
                    server = new Process { StartInfo = Node(Quote(ServerScript()) + " --host 127.0.0.1 --port " + port + " --base-dir " + Quote(data) + " --no-browser"), EnableRaisingEvents = true };
                    server.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) {
                        if (e.Data == null) return;
                        const string marker = "pairingUrl:";
                        string line = e.Data.Trim();
                        if (line.StartsWith(marker, StringComparison.OrdinalIgnoreCase)) {
                            Uri url;
                            if (LocalUrl(line.Substring(marker.Length).Trim(), out url))
                                Post(delegate {
                                    ready = true;
                                    tray.Text = app + " · 本地服务运行中";
                                    if (window != null) window.NavigateLocal(url);
                                });
                        }
                    };
                    server.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) {
                        if (e.Data != null && e.Data.IndexOf("EADDRINUSE", StringComparison.OrdinalIgnoreCase) >= 0)
                            startupError = "端口 " + port + " 已被占用。请关闭正在使用该端口的程序，或用 --port 指定其他端口。";
                    };
                    server.Exited += delegate { Post(delegate {
                        if (stopping) return;
                        MessageBox.Show(startupError ?? ("本地服务意外退出。可在以下目录检查日志：\n" + Path.Combine(data, "userdata", "logs")), app, MessageBoxButtons.OK, MessageBoxIcon.Error);
                        Stop();
                    }); };
                    server.Start();
                    serverJob = ServerJob.Bind(server);
                    server.BeginOutputReadLine();
                    server.BeginErrorReadLine();
                    timer.Interval = 250;
                    timer.Tick += delegate { if (close.WaitOne(0)) Stop(); else if (show.WaitOne(0)) OpenCanvas(); };
                    timer.Start();
                    try { Application.Run(); }
                    finally {
                        stopping = true;
                        if (window != null) window.Dispose();
                        StopServer();
                        tray.Visible = false;
                    }
                }
                mutex.ReleaseMutex();
            }
            return 0;
        } catch (Exception ex) {
            MessageBox.Show("启动失败。\n" + ex.Message, app, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static string ServerScript() { return Path.Combine(install, "server", "dist", "bin.mjs"); }
    // All paths are absolute Windows file names. Escape trailing backslashes before the closing quote.
    static string Quote(string path) { return "\"" + path + new string('\\', path.Length - path.TrimEnd('\\').Length) + "\""; }
    static ProcessStartInfo Node(string args) {
        string runtime = Path.Combine(install, "runtime");
        var start = new ProcessStartInfo(Path.Combine(runtime, "node.exe"), args) {
            WorkingDirectory = data, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        start.EnvironmentVariables["PATH"] = runtime + ";" + start.EnvironmentVariables["PATH"] + ";" + Path.Combine(install, "git", "cmd");
        start.EnvironmentVariables["T3CODE_WORKFLOWS"] = Path.Combine(install, "workflows");
        string acpx = Path.Combine(install, "server", "acpx");
        string modules = Path.Combine(acpx, "node_modules");
        start.EnvironmentVariables["WEAVE_ACPX_AGENT"] = Path.Combine(acpx, "agent.mjs");
        start.EnvironmentVariables["WEAVE_ACPX_CLI"] = Path.Combine(modules, "acpx", "dist", "cli.js");
        start.EnvironmentVariables["WEAVE_ACPX_RUNTIME"] = Path.Combine(modules, "acpx", "dist", "runtime.js");
        start.EnvironmentVariables["WEAVE_CODEX_ACP_CLI"] = Path.Combine(modules, "@agentclientprotocol", "codex-acp", "dist", "index.js");
        start.EnvironmentVariables["WEAVE_CLAUDE_ACP_CLI"] = Path.Combine(modules, "@agentclientprotocol", "claude-agent-acp", "dist", "index.js");
        // A launcher has no user-selected project. In particular, never register the data directory.
        start.EnvironmentVariables["T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD"] = "false";
        start.EnvironmentVariables["T3CODE_HOME"] = data;
        start.EnvironmentVariables["T3CODE_PORT"] = port.ToString();
        foreach (string key in new[] { "CODEX_WINDOWS_REGISTERED_CORE", "CODEX_APP_RUNTIME_CLI_PATH", "CODEX_APP_TOOLS_PIPE_PATH", "CODEX_WINDOWS_SANDBOX_PACKAGE_FAMILY" })
            start.EnvironmentVariables.Remove(key);
        return start;
    }
    static bool LocalUrl(string text, out Uri uri) {
        Uri candidate;
        uri = null;
        if (!Uri.TryCreate(text, UriKind.Absolute, out candidate) || !IsLocal(candidate)) return false;
        uri = candidate;
        return true;
    }
    internal static bool IsLocal(Uri uri) {
        return uri != null && uri.Scheme == "http" && uri.Host == "127.0.0.1" &&
            uri.Port == port && uri.UserInfo.Length == 0;
    }
    static void OpenCanvas() {
        if (stopping) return;
        if (window == null) {
            window = new DesktopWindow(data, PairWindow);
            window.Icon = tray.Icon;
        }
        window.RestoreWindow();
        PairWindow();
    }
    static void PairWindow() {
        if (!ready || pairing || stopping || window == null || window.HasSession) return;
        pairing = true;
        // A tray-only launch has no web profile until its window is requested.
        ThreadPool.QueueUserWorkItem(delegate {
            Uri target = null;
            try {
                using (var child = new Process { StartInfo = Node(Quote(ServerScript()) + " pair --base-dir " + Quote(data)) }) {
                    child.Start();
                    var result = child.StandardOutput.ReadToEndAsync();
                    var error = child.StandardError.ReadToEndAsync();
                    if (!child.WaitForExit(20000)) child.Kill();
                    else if (child.ExitCode == 0) {
                        foreach (string line in result.Result.Split('\n')) {
                            const string marker = "Pairing URL:";
                            if (line.StartsWith(marker, StringComparison.OrdinalIgnoreCase) && LocalUrl(line.Substring(marker.Length).Trim(), out target)) break;
                        }
                    }
                    error.Wait(1000);
                }
            } catch (Exception) { /* An already paired profile can reconnect at its local origin. */ }
            Post(delegate { pairing = false; window.NavigateLocal(target ?? new Uri("http://127.0.0.1:" + port + "/")); });
        });
    }
    static void Post(Action action) {
        if (stopping || ui == null || ui.IsDisposed) return;
        try { ui.BeginInvoke(action); } catch (InvalidOperationException) { }
    }
    static void Stop() { stopping = true; Application.ExitThread(); }
    static void StopServer() {
        if (server == null) return;
        try {
            if (serverJob != null) {
                serverJob.Dispose();
                server.WaitForExit(5000);
                return;
            }
            if (!server.HasExited) {
                // Terminate this instance's server and provider descendants only.
                using (var kill = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "taskkill.exe"), "/PID " + server.Id + " /T /F") { UseShellExecute = false, CreateNoWindow = true }))
                    kill.WaitForExit(10000);
                server.WaitForExit(5000);
            }
        } finally { server.Dispose(); }
    }
}

// Closing the launcher (even after a crash) releases its job and the owned child processes.
internal static class ServerJob {
    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits {
        public long PerProcessUserTime, PerJobUserTime;
        public uint Flags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits {
        public BasicLimits Basic;
        public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemory, PeakJobMemory;
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32.dll")]
    static extern bool SetInformationJobObject(SafeFileHandle job, int infoClass, ref ExtendedLimits info, uint length);
    [DllImport("kernel32.dll")]
    static extern bool AssignProcessToJobObject(SafeFileHandle job, IntPtr child);
    internal static SafeFileHandle Bind(Process child) {
        var job = CreateJobObject(IntPtr.Zero, null);
        var limits = new ExtendedLimits();
        limits.Basic.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (!job.IsInvalid && SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(ExtendedLimits))) && AssignProcessToJobObject(job, child.Handle)) return job;
        // Some enterprise parent jobs disallow nesting. Normal tray exit still stops the exact tree.
        job.Dispose();
        return null;
    }
}
