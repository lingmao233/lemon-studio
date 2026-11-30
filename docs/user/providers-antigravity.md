# Antigravity

T3 Code runs Google's official Antigravity ACP agent on your selected environment, with a T3-managed CLI installation and sign-in separate from your terminal or IDE.

## Set up Antigravity

1. Open **Settings → Providers** (web or desktop) and choose your environment. If **Antigravity** is already listed, enable it. Otherwise select **Add provider → Antigravity → Next → Next → Add instance**.
2. Install the managed runtime (requires 1.25+ GiB free disk space; supports macOS Apple Silicon/Intel, Linux x64/ARM64 glibc/musl, and Windows x64/ARM64).
3. Click **Sign in** and complete browser sign-in. Wait for T3 Code to confirm access and load models. (Once installed, you can also sign in from mobile.)

- **Remote sign-in**: Paste the temporary code (or full URL) from Google's completion page into T3 Code's code field.
- Set **Binary path** to the full path of your CLI to use a specific installation. With the field empty, Weave Studio checks its managed runtime, then `agy` on the selected environment's `PATH`. On Windows it also checks the official installer location, `%LOCALAPPDATA%\agy\bin\agy.exe`. [Google's CLI installation guide](https://antigravity.google/docs/getting-started?tab=cli)
- **Updates**: Click **Update Antigravity** in provider settings. T3 Code requires Antigravity **1.5.1+** (1.5.12+ recommended); running threads finish on their original runtime.

### Windows 上已装反重力，怎么选作执行智能体？

Weave Studio 通过 Antigravity CLI 的 `agy acp` 启动智能体。如果只装了桌面应用或 IDE，打开 **设置 → 智能体提供方**。列表里没有 Antigravity 时，点 **添加提供方 → Antigravity → 下一步 → 下一步 → 添加实例**。选中 Antigravity，在 **运行环境** 中点 **安装 Antigravity**。已有 CLI 的用户可以保留二进制路径为空，也可以粘贴 `agy.exe` 的完整路径来指定版本。[Google 的 ACP 说明](https://antigravity.google/docs/cli/acp)

安装期间会显示已下载的 MB 数，安装完成后即可登录。自 0.1.2 起，持续收到数据的下载可以超过 45 分钟；连续 45 分钟没有数据会提示重试。下载到本机的运行环境会经过 SHA-512 校验。

在运行工作流的 Windows 电脑上，以下 PowerShell 命令可以检查官方安装位置及 ACP 支持。

```powershell
& "$env:LOCALAPPDATA\agy\bin\agy.exe" acp --help
```

在提供方设置中完成登录并刷新状态。打开 **工作流 → 新建协作**，点 **编码与测试** 下的模型按钮，选择 **Antigravity** 及其模型。它的账号和模型由当前环境提供。

### Sign-in methods

Choose **Sign-in method** in the Antigravity instance settings:

| Method                         | Credentials                                                             |
| ------------------------------ | ----------------------------------------------------------------------- |
| **Google account**             | Personal Google browser sign-in                                         |
| **Gemini Enterprise**          | Browser sign-in, GCP project, and GCP location                          |
| **Gemini API key**             | API key (no browser required)                                           |
| **Agent Platform / Vertex AI** | API key, or GCP project + location with Application Default Credentials |

API keys are stored outside `settings.json`, and ambient `GEMINI_API_KEY` / Google env vars do not override the instance's configured method.

## Models, planning, and goals

- Models (including Claude and GPT when included in your plan) and thinking levels come from your Antigravity account.
- Use `/plan` for planning, `/compact` to summarize (if supported by your runtime), or `/clear` for a fresh session.
- **Edit from here** starts a fresh Antigravity session with the kept conversation history.
- **Native goals**: Send `/goal <objective>` when supported by your runtime. Use **Stop** to interrupt, then tell Antigravity to stop pursuing it before starting new work (`pause`/`resume`/`clear` are not supported).
- **Subagents**: Batched subagent activity is inspectable read-only via **Subagent work** (**Work** on mobile).
- Antigravity creates empty `.gemini/skills` and `.agents/skills` directories in workspaces on start (untracked by Git).

### Skills and attachments

- **Project skills**: Loaded in priority order from `.gemini/skills`, `.agents/skills`, then `.agent/skills`.
- **Global skills**: Loaded from `~/.gemini/config/skills` or `~/.gemini/antigravity-cli/skills` (list `~/.agents/skills` in `~/.gemini/config/skills.json` or `.agents/skills.json` to include it).
- **Attachments**: Images and audio go directly to the model; PDFs and text files load as documents; videos and other files pass a saved file path (supported videos go natively to Gemini models).

## Multiple accounts and removal

Add a separate Antigravity instance in **Settings → Providers** for each Google account (runtimes are shared on disk).

| Action                              | Effect                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------- |
| **Disable**                         | Stops sessions; keeps saved login and history.                          |
| **Sign out** (or `/logout` in chat) | Stops sessions and removes saved login; keeps history.                  |
| **Remove downloaded runtime**       | Deletes shared runtime after instances are disabled; keeps credentials. |

## Usage and troubleshooting

- T3 Code does not read your Google account's Antigravity allowances; **Usage** shows tokens and cost from Antigravity's local history.
- Use **Refresh provider status** (web/desktop) or **Refresh models** (mobile) to reload models and access.
- For `SUBSCRIPTION_REQUIRED` or account restriction errors, see [Google's account plans](https://antigravity.google/docs/plans).
