using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class DesktopWindow : Form {
    readonly string profile;
    readonly Panel loading = new Panel();
    readonly Label message = new Label();
    readonly Button retry = new Button();
    WebView2 view;
    static bool loaderConfigured;
    internal bool HasSession { get; private set; }

    internal DesktopWindow(string data, Action reconnect) {
        profile = Path.Combine(data, "webview2");
        Text = "Lemon Studio";
        StartPosition = FormStartPosition.CenterScreen;
        var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min(1280, screen.Width), Math.Min(860, screen.Height));
        MinimumSize = new Size(640, 480);
        Font = SystemFonts.MessageBoxFont;
        loading.Dock = DockStyle.Fill;
        loading.BackColor = Color.White;
        message.Dock = DockStyle.Fill;
        message.TextAlign = ContentAlignment.MiddleCenter;
        message.Text = "正在启动本地协作服务…";
        retry.Text = "重试";
        retry.Dock = DockStyle.Bottom;
        retry.Height = 40;
        retry.Visible = false;
        retry.Click += delegate { reconnect(); };
        loading.Controls.Add(message);
        loading.Controls.Add(retry);
        Controls.Add(loading);
        FormClosing += delegate(object sender, FormClosingEventArgs e) {
            if (e.CloseReason == CloseReason.UserClosing) {
                e.Cancel = true;
                Hide();
            }
        };
    }

    internal void RestoreWindow() {
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    internal async void NavigateLocal(Uri uri) {
        if (IsDisposed || HasSession || !WeaveStudio.IsLocal(uri)) return;
        HasSession = true;
        retry.Visible = false;
        message.Text = "正在打开协作画布…";
        try {
            if (!loaderConfigured) {
                CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "webview2"));
                loaderConfigured = true;
            }
            if (!RuntimeAvailable()) {
                message.Text = "正在从 Microsoft 下载并安装 WebView2 运行时…";
                await Task.Run((Action)InstallRuntime);
                if (IsDisposed) return;
            }
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            view = new WebView2 { Dock = DockStyle.Fill };
            Controls.Add(view);
            loading.BringToFront();
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e) {
                Uri target;
                if (Uri.TryCreate(e.Uri, UriKind.Absolute, out target) && WeaveStudio.IsLocal(target)) return;
                e.Cancel = true;
                if (e.IsUserInitiated && !e.IsRedirected) OpenExternal(target);
            };
            core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e) {
                e.Handled = true;
                Uri target;
                if (!e.IsUserInitiated || !Uri.TryCreate(e.Uri, UriKind.Absolute, out target)) return;
                if (WeaveStudio.IsLocal(target)) core.Navigate(target.AbsoluteUri);
                else OpenExternal(target);
            };
            core.LaunchingExternalUriScheme += delegate(object sender, CoreWebView2LaunchingExternalUriSchemeEventArgs e) { e.Cancel = true; };
            core.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs e) {
                if (e.IsSuccess) { loading.Hide(); if (Visible) view.Focus(); }
                else if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) {
                    BeginInvoke((Action)delegate { ShowError("无法连接本地协作服务。"); });
                }
            };
            core.ProcessFailed += delegate(object sender, CoreWebView2ProcessFailedEventArgs e) {
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                    BeginInvoke((Action)delegate { ShowError("桌面视图意外关闭。"); });
            };
            core.Navigate(uri.AbsoluteUri);
        } catch (Exception ex) { if (!IsDisposed) ShowError("无法打开桌面视图。\n" + ex.Message); }
    }

    static bool RuntimeAvailable() {
        try { return !String.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString()); }
        catch (WebView2RuntimeNotFoundException) { return false; }
    }

    static void InstallRuntime() {
        string setup = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "webview2", "MicrosoftEdgeWebview2Setup.exe");
        using (var child = Process.Start(new ProcessStartInfo(setup, "/silent /install") {
            UseShellExecute = false, CreateNoWindow = true
        })) { child.WaitForExit(); }
        if (!RuntimeAvailable()) {
            throw new InvalidOperationException("请检查网络连接后重试，或安装 Microsoft Edge WebView2 Evergreen 运行时。");
        }
    }

    void OpenExternal(Uri target) {
        if (target == null || target.UserInfo.Length != 0 || (target.Scheme != "https" && target.Scheme != "http")) return;
        try { Process.Start(new ProcessStartInfo(target.AbsoluteUri) { UseShellExecute = true }); }
        catch (Exception) { MessageBox.Show(this, "无法打开所选的网页链接。", Text); }
    }

    void ShowError(string text) {
        if (IsDisposed) return;
        HasSession = false;
        if (view != null) { view.Dispose(); view = null; }
        message.Text = text;
        retry.Visible = true;
        loading.Show();
        loading.BringToFront();
    }
}
