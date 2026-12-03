# 验收真实的规划、返工和测试闭环

本目录的夹具检验一次红绿 TDD 交接。原实现只限制百分比的上限。第一轮要求执行模型只新增下限回归测试，让真实测试失败。主控应读到测试输出，再把实现修复派回同一个执行会话。第二轮测到三项通过之后，主控才接受交付。

[acceptance.json](./acceptance.json) 保存实际运行的模型、线程 ID、派工内容、两次独立测试、最终 diff 和另一次独立复测。它只包含这个公开夹具的内容。收集器会核对返工指令确实进入第二轮派工，并核对三次主控调用与两次执行调用分别复用了原有线程。

记录来自 `Start-Weave.ps1` 启动的本地分支。和界面一样，这次通过 `workflows.startWeave` 开始协作，使用默认权限。规划会话曾请求调用本机另装的 OpenViking 插件读取记忆，拒绝该请求后继续完成。源码来自上游标签 `v0.1.13`，该标签中的源码 CLI 报告版本为 `t3 v0.1.12`。

## 在已启动的 Weave Studio 上复现

`seed.mjs` 默认生成使用 acpx 的输入。如需比较同一夹具在 T3 原生后端下的结果，在两个模型名后追加 `native` 并使用一个新的夹具目录。

用仓库根目录的 `Start-Weave.ps1` 启动服务，在设置中接入已登录的 Codex 实例。在第二个 PowerShell 窗口进入同一仓库。下面的命令使用分支自带的 CLI 和实例 ID `codex`。如果启动时自定义了 `-Port` 或 `-DataDir`，请将这里的值改为实际配置。

```powershell
$node = Join-Path $env:LOCALAPPDATA 'WeaveStudio/build-tools/node_modules/node/bin/node.exe'
$t3 = (Resolve-Path .\apps\server\src\bin.ts).Path
$env:T3CODE_HOME = Join-Path $env:LOCALAPPDATA 'WeaveStudio/data'
$env:T3CODE_PORT = '4783'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ("weave-percent-" + [guid]::NewGuid())
$sample = & $node ./scripts/weave-e2e/seed.mjs $fixture | ConvertFrom-Json
& $node $t3 project add $fixture --title 'Weave percentage regression'
$sample.goal
```

在「工作流 → 新建协作」选择刚添加的项目，把输出的目标贴进输入框。分别选择账号可用的两个 Codex 模型，测试选 `node --test`，最多两轮。可以从画布打开各自的会话。待工作流完成后，从浏览器地址栏复制 `run=` 后的运行 ID，在刚才的 PowerShell 窗口收集本次证据。

```powershell
$runId = Read-Host 'Run ID'
& $node ./scripts/weave-e2e/record.mjs $t3 $runId $fixture
```
