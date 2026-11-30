# ACP providers

T3 Code can run any coding agent from the official [ACP Registry](https://agentclientprotocol.com/get-started/registry) or any local ACP-compatible command. Built-in providers (Codex, Claude, Cursor, Grok, OpenCode, Pi, Antigravity) are enabled directly in **Settings → Providers** instead.

T3 Code negotiates ACP v2 preview when supported and falls back to ACP v1 automatically. For `claude-agent-acp`, set `CLAUDE_AGENT_ACP_EXPERIMENTAL_V2=0` in the instance's environment overrides if you need ACP v1.

## Add an agent

- **From the ACP Registry**: Open **Settings → Providers → Add provider → Show more**, search for an agent compatible with your server, click **Add**, and complete sign-in. Registry agents are third-party code—review an agent's source and license before adding it.
- **DeepSeek Harness**: Select **DeepSeek Harness (DSH)** in **Settings → Providers → Add provider**. Leave **DSH executable** on **Auto-detect** to use a working `dsh` command or a local DeepSeek Harness Desktop installation. On Windows, Weave Studio 0.1.4 can launch the official desktop app’s bundled ACP runtime with the desktop window closed. For custom installations, paste the full path to the installed `DeepSeek Harness.exe` or the `dsh` command. Existing instances accept the same path under **Runtime → Executable**. Configure the model and account in DSH on the computer running the project. [Official desktop documentation](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md)
- **Local ACP command**: Under **Show more → Local ACP command**, enter the executable path or name, literal arguments (one per row), and a display name.

## Installation and updates

Registry agents run on your T3 Code server (including when accessed remotely) and install under `<t3-home>/tools/<agent-id>/<version>/` with SHA-256 verification when provided. T3 Code checks for Registry updates in the background and installs them on the next provider refresh. Set **Executable override** to use your own local binary instead.

## Sign in

Open the agent's account section in **Settings → Providers** and click **Sign in** (choose an auth method if multiple are offered).

- **Browser sign-in**: Opens the auth URL on your device while the agent runs on the server.
- **Terminal sign-in**: Runs in an in-app terminal on the server (or uses a response field on mobile).
- **API keys**: Add required variables in the instance's **Environment** settings.

Credentials stay in the agent's own store; changing a shared login stops running threads for that agent on the server while keeping history.

## Models, commands, and native sessions

Weave Studio uses the models the agent advertises for the selected project in both the decision and execution pickers. After editing a native configuration, refresh the instance under **Settings → Providers** and reopen the picker.

### DeepSeek Harness model settings

In DeepSeek Harness Desktop, save your provider URL, model ID and credential in **Settings → Models**. The default Weave DSH launch uses the desktop model settings when it finds the desktop runtime. For a standalone DSH CLI it looks first in the web profile. If the preferred profile contains no model routes, it checks the other profile. DSH supplies the resulting model list and resolves its saved credential or the environment variable named in `apiKeyEnv` when it makes a request. [DSH provider configuration](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/providers.zh.md)

If you already configured model routes in DSH’s ACP or global profile, or set custom DSH launch arguments in Weave, DSH uses that configuration directly. For advanced configurations such as static authorization headers or a URL containing credentials or query parameters, configure the route in DSH’s ACP profile and refresh the provider in Weave.

### Other ACP features

- **Models & options**: Reported automatically by the agent in the model picker. Add unlisted model IDs under **Custom models**.
- **Commands & skills**: Agent slash commands appear under **Provider** in `/`; `$`-prefixed commands appear in the `$` skill menu.
- **Native sessions**: When supported by the agent, expand its provider card, choose a project, and select **List sessions** to import existing sessions into T3 Code threads.
- **Text generation**: Select an ACP model in **Settings → Threads → Text generation model** to generate titles, commit messages, and PR descriptions.

## Permissions and terminals

Registry agents enforce their own sandbox and approval rules (switchable via their mode picker in model options). When an agent asks for approval, T3 Code answers according to the thread's [permission mode](./permission-modes.md):

- **Supervised**: Shows approval requests in chat.
- **Auto-accept edits**: Auto-approves edits inside the thread's folders; asks for everything else.
- **Auto** and **Full access**: Approves automatically.

File reads and searches never wait for approval. Devin runs commands in T3 Code terminals; other agents run their own terminals and report output/exit status.

## Checkpoints

Checkpoint rollback restores workspace files as usual. Because ACP agents cannot rewind their own conversation, the next turn starts a fresh session with the kept conversation history.
