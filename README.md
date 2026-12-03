# Weave Studio · 协作画布

为规划和执行分别选择模型，在一张画布上跟踪它们的交接。规划端拆分任务、决定依赖并复核结果。执行端在你选的 Git 工作目录里改代码、跑测试。每轮结束后，工作流独立运行测试，把退出码、输出和代码差异交回规划端。规划端可以验收、要求同一执行会话返工、调整方案或停止。

这是基于 T3 Code v0.1.13 独立维护的本地应用，提供 Windows 桌面窗口和源码版 Web 客户端，与 T3 Tools 无隶属或背书关系。源码基线为 [bc0f04d](https://github.com/pingdotgg/t3code/commit/bc0f04da94f64b5e487c598761a43b4cf06b2ac9)，采用 [MIT 许可证](LICENSE)。

![本机 Codex 实跑画布，第一轮测试失败，规划端给出返工意见，第二轮测试通过并验收](docs/user/weave-canvas.png)

## Windows 中文安装包

1. 用有仓库访问权限的 GitHub 账号登录，下载 [Weave Studio 0.1.12 安装程序（Windows x64）](https://github.com/lingmao233/weave-studio/releases/download/weave-v0.1.12/Weave-Studio-0.1.12-windows-x64.exe) 并双击安装。[发布页和 SHA-256 校验值](https://github.com/lingmao233/weave-studio/releases/tag/weave-v0.1.12)
2. 从开始菜单打开 **Weave Studio**，或双击安装目录下的 `WeaveStudio.exe`。协作画布会在自己的桌面窗口中打开，首次默认使用简体中文。安装包内含 Node.js、npm 和 Git。桌面窗口使用 Microsoft WebView2，缺少该组件的电脑首次启动时需要联网安装。
3. 在 **设置 → 智能体提供方** 中配置打算使用的客户端，添加自己的 Git 项目。打开该项目的新会话，在输入框填写目标，分别选择 **决策模型** 和 **执行模型**，发送后即可在画布查看进度。模型账号在这台电脑上登录。项目使用的 Python、Go、.NET 等测试环境按项目需求安装。

关闭窗口后，协作任务会继续运行。再次双击 Weave Studio 或从通知区域选择 **打开协作画布** 即可返回。等当前任务结束后，选择 **退出 Weave Studio** 即可关闭本地服务。项目、运行记录和提供方设置沿用原有数据目录 `%LOCALAPPDATA%\WeaveStudio\data`。安装程序按当前 Windows 用户安装。

如果旧版安装器在写入 `LICENSE.txt` 时弹出“中止 / 重试 / 忽略”，请选择 **中止**。首次安装可在“选择安装位置”页使用当前账户可写的新空目录。默认位置是 `%LOCALAPPDATA%\Programs\Weave Studio`。覆盖升级请先从通知区域退出 Weave Studio，关闭占用旧安装文件的程序，再重新运行安装包。

## 选择协作运行后端

新建协作默认用 **acpx** 运行决策和执行模型。两个角色各自保留会话，返工会回到原来的执行会话。在新会话点输入框旁的协作设置按钮，或在「工作流 → 新建协作」里找到 **运行后端**，可以改选 **T3 Code**。已启动的协作沿用启动时的后端。画布中打开规划或执行节点，可以看到该会话的后端和模型。

acpx 复用已配置的 Codex、Claude Code、Antigravity 或 ACP Registry 实例（包括 DeepSeek Harness）。模型、第三方网关和思考强度仍在两个角色各自的选择器中设置。Windows 安装包包含 acpx 以及 Codex 和 Claude 的 ACP 适配器。账号登录、DSH 模型配置、Antigravity 运行环境由对应的提供方管理。测试和目标验收仍由 Weave 工作流执行。

使用源码开发时，在仓库根目录运行 `npm ci --prefix packaging/acpx --ignore-scripts` 安装锁定的 acpx 运行时。Windows 源码启动器会自动完成这一步。

## 使用自己的网关和模型

1. 在运行智能体的电脑上安装 DeepSeek Harness 桌面版或 CLI。在 Weave 的 **设置 → 智能体提供方** 中点 **添加自定义模型服务**。新会话的决策模型和执行模型菜单里也有这个入口。
2. 为服务起一个容易认出的名字，例如 `ds`。填入网关给你的 **API 地址**（通常以 `/v1` 结尾），选择 **OpenAI Responses** 或 **OpenAI Chat Completions**。需要鉴权就填这个网关的 API 密钥，允许免密的网关可以留空。
3. 点 **获取可用模型**，从 **发现的模型** 中逐个添加；网关没有提供模型列表时，点 **添加模型** 手填完整模型 ID，例如 `deepseek-flash` 或 `deepseek-pro`。显示名称可以自定。如果网关支持设置思考强度，勾选它为该模型支持的档位。
4. 点 **保存**，在新会话的 **决策模型** 和 **执行模型** 中分别选服务、模型和思考强度。不同服务可以使用相同的模型 ID。以后可在智能体提供方设置中选择该服务，再点 **编辑自定义模型服务**。

Weave 会为每个服务单独保存配置，通过 DeepSeek Harness 发送请求。你也可以继续使用已经在 DeepSeek Harness 桌面端配置好的模型。

## 从源码启动（Windows）

需要 Git、带 npm 的 Node.js 和至少一个已登录的编码客户端。首次构建会联网安装上游锁定的工具与依赖，请保留数 GB 可用空间。两个角色可以使用同一个 Codex，也可以分别选不同客户端。

```powershell
git clone https://github.com/lingmao233/weave-studio.git
cd weave-studio
powershell -ExecutionPolicy Bypass -File .\Start-Weave.ps1
```

启动器在本机安装项目指定版本的 Node 与 pnpm，构建画布，然后启动只监听回环地址的服务。用终端给出的配对链接打开浏览器，保留终端窗口。默认端口是 4783；可以传 `-Port 4784`。更新源码后重新运行脚本。要重编译未提交的本地改动，传 `-Rebuild`。

运行记录保存于 `%LOCALAPPDATA%\WeaveStudio\data`。启动器会为新数据目录开启工作流，已有数据目录可在 **设置 → 实验功能 → 工作流** 启用。工作流运行期间请保持本地服务在线。仓库里的工作流定义位于 [workflows](workflows/)，通过环境变量 `T3CODE_WORKFLOWS` 加载。

## 新建一次协作

1. 在 T3 项目列表中添加要修改的本地 Git 仓库。程序会实际修改这个目录，首次体验可以用下面的测试项目。
2. 在项目里打开新会话，填写目标。**决策模型** 负责出方案和验收，**执行模型** 负责改代码和跑测试。点各自的模型名称，按住鼠标左右拖动扇形卡组，松手后卡牌会停在中间。单击一张卡打开详情，再从卡片旁选择该服务的模型和思考强度。浏览卡片时，当前任务的模型保持原选择。自定义网关以各自保存的服务名称显示。
3. 在两个角色旁分别选择推理强度，也可以沿用提供方默认值。选择测试方式，设置最多执行轮数，或打开 **目标模式**。目标模式对决策和执行两个角色同时生效，可以一直返工到达到验收条件。也可以用 **Ctrl+K → 打开工作流 → 新建协作** 发起协作。
4. 发送后会打开本次运行的画布。点方案节点看依赖，点测试节点看退出码、输出和 Git diff，点复核节点看决策模型给出的理由。可以打开关联会话、停止运行，或回到运行列表。

**目标模式如何验收**。决策模型把原始需求拆成逐项可核对的清单。执行模型收到任务和清单，每轮结束后，后端按选定的方式独立验证工作区。最后，决策模型重新阅读原始需求，找出遗漏，并为已满足的每一项引用测试输出、代码差异或项目文件。后端核对引用，画布展示每项的结果和依据。发现缺口会继续派工。真正需要你提供账号权限、材料或外部环境时，运行会等待；处理后可在同一次协作里继续。目标模式没有固定轮数，运行期间会持续调用所选模型，你可以在画布中随时停止。

![新会话输入框中，决策模型选用 6.2 Sol，执行模型选用 6 Luna](docs/user/weave-new-thread.png)

模型请求工具权限时，点当前规划或执行节点里的「打开会话」处理。返回画布后可以继续跟踪同一轮。

在 **设置 → 智能体提供方 → 添加提供方** 中选择客户端。

![Windows 中文版的提供方列表，包含 DeepSeek Harness 和 Antigravity](docs/user/weave-providers.png)

| 想使用的客户端     | 在另一台电脑上的配置                                                                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex              | 在独立 Codex CLI 配好账号或自定义模型服务，启用并刷新 Codex。若自动检测失败，在提供方设置中指定 CLI 的可执行文件。                                                                |
| Claude Code        | 在 Claude Code 配好账号或自定义服务，启用并刷新 Claude，然后在角色选择器里选当前项目可用的模型。                                                                                  |
| DeepSeek Harness   | 已安装官方 **DeepSeek Harness 桌面版** 时，在 **设置 → 智能体提供方 → 添加提供方** 选 **DeepSeek Harness (DSH)**，可执行文件留在“自动检测”。已添加过的实例点 **刷新提供方状态**。 |
| Google Antigravity | 在同一页面选择 **Antigravity**。有 `agy.exe` 时可指定其完整路径；只有桌面 IDE 时，可在提供方设置中安装托管运行时，再按提示登录。                                                  |

例如，在新会话输入框的 **决策模型** 中选择 Claude 的 Opus，在 **执行模型** 中选择 DeepSeek Harness 返回的模型。两个角色也可以使用同一个提供方下的不同模型。

**在 DSH 使用第三方模型**。先在 DeepSeek Harness 桌面版的 **设置 → 模型** 中保存服务地址、模型 ID 和凭据。回到 Weave 的 **设置 → 智能体提供方**，刷新 DeepSeek Harness，再打开任一角色的模型选择器。选择 **DeepSeek Harness (DSH)** 后，可以按你在 DSH 配置的模型名称搜索。请求由 DSH 发往你配置的服务，凭据继续由 DSH 管理。独立 Codex CLI 的有效配置和 Claude Code 在当前项目报告的模型也会出现在两个角色的选择器中。使用固定鉴权请求头或带凭据的 URL 时，请在 DSH 的 ACP 配置中保存该路由，再刷新 Weave。[DSH 官方模型配置说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/providers.zh.md)

例如，名为 `ds` 的 OpenAI Responses 服务可以配置 `deepseek-flash`、`codex-auto-review`、`deepseek-pro` 三个模型。刷新后按这些名称选择即可。自定义模型的推理档位也由 DSH 提供。如果 Weave 提示该模型尚未报告档位，在 DSH 的 **设置 → 模型** 展开对应模型行右侧的箭头，设置网关支持的推理档位，保存后再刷新 Weave。

如果桌面版装在自定义目录且没有被找到，右键它的 Windows 快捷方式，打开 **属性** 并复制 **目标** 中的 `DeepSeek Harness.exe` 完整路径。在已有 DSH 实例的 **运行环境 → 可执行文件** 粘贴路径并刷新。Weave 会调用桌面版附带的命令行，DSH 桌面窗口可以保持关闭。账号和模型在 DSH 中配置。[DeepSeek 官方桌面版说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.zh.md)

如果更喜欢单独使用 CLI，可以在 PowerShell 中用 Weave 自带的 npm 安装到当前用户目录。

```powershell
$weaveDir = (Get-ItemProperty 'HKCU:\Software\Weave Studio').InstallDir
& "$weaveDir\runtime\npm.cmd" install --global --prefix "$env:APPDATA\npm" '@deepseek-ai/dsh'
```

[T3 的 ACP 设置](docs/user/providers-acp.md) · [DSH 的 ACP 启动命令](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cli-help.md) · [Antigravity 设置](docs/user/providers-antigravity.md)

## 复现「失败 → 返工 → 通过」

上方截图来自 Windows 中文安装版的真实运行。Codex 的 `gpt-6.2-sol` 负责规划，`gpt-6-luna` 负责执行。第一轮断言期望 0，实际得到 -1，测试退出码为 1。规划端据此派回修复。第二轮三项测试全部通过，退出码为 0，随后规划端验收。[查看安装版的两轮中文派工、测试输出和代码差异](scripts/weave-e2e/acceptance.windows-zh.json)。

在仓库根目录运行下面的命令。它会创建新的临时测试仓库，内含一个百分比函数和两项基线测试。它拒绝覆盖已有目录。

```powershell
$fixture = Join-Path $env:TEMP ("weave-percent-" + [guid]::NewGuid().ToString("N"))
$task = node .\scripts\weave-e2e\seed.mjs $fixture | ConvertFrom-Json
$task.goal
```

在界面里添加 `$fixture` 这个项目，把输出的目标贴到「新建协作」，两端选已登录的模型，测试选 `node --test`，最多两轮。第一轮添加回归断言并保留失败，第二轮由执行端依据规划端要求修复。应看到第一次退出码为 1、第二次为 0，以及规划端的两次复核。

## 上游与兼容范围

本分支沿用 T3 的账户接入、模型选择、会话、权限、事件订阅和 Labs Workflows。首版画布面向本地 Web 客户端，原生移动客户端可使用上游运行列表。Claude、DSH 与 Antigravity 的具体模型和权限受各自运行时与账号影响。上游文档见 [T3 Code](https://github.com/pingdotgg/t3code/tree/v0.1.13)，品牌说明见 [TRADEMARK.md](TRADEMARK.md)。
