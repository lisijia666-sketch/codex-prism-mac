# 更新日志 · Changelog

## [v0.2.1](https://github.com/XiGuaOhh/codex-prism/releases/tag/v0.2.1) · 2026-12-14

**正在用 v0.2.0？** 按 **Alt + Shift + P → 系统 → 界面热更新 → 检查更新**，选择 **更新到 v0.2.1** 并确认。看到界面版本 **v0.2.1** 就完成了。无需重装、退出 Codex 或手动下载 JSON。

首次安装、v0.1.x 及更早版本，或面板没有「界面热更新」时，请下载 [Windows 完整包](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.1/Codex-Prism-v0.2.1-Windows.zip)。适用于 Windows 版 Codex Desktop（MSIX），完整安装需要 Node.js 22 或更高版本。

### 这次更新了什么

- **Dot 背景适配**　修复深浅色主题下聊天区盖住壁纸、头像下方出现黑色渐变、输入框底部出现实色横条的问题。保留底部 16 像素间距，头像名牌改用半透明主题色。Dot 与主聊天区共用壁纸，不会多开一路视频。
- **沉浸式标题栏**　在「外观」中选择通透、磨砂或沉浸。沉浸模式下菜单常驻，鼠标移入或键盘聚焦时提亮。磨砂只处理菜单区域，开启轻量模式时停用这层模糊。开启「失焦自动节能」后，切到其他窗口时也会暂停模糊。
- **桌宠自由编队**　在「伙伴」里点头像任选 1～4 只。拖动名字或用左右方向键调整出场顺序，点名字设为领队。领队负责任务动作，互动图鉴显示它的经验。可以只选紫猫和小龙，也可以让蓝鲸单独出场。关闭后恢复原来的单只、双宠或全员预设。
- **全员冬装**　紫猫有粉色耳罩，小龙有金色风镜和绿色围巾，蓝鲸有针织帽，Clawd 保留红色套装。可逐只选择冬装。「打字落雪」独立开关，关掉落雪也能穿冬装。

「外观」里的 Dot 背景适配和沉浸式标题栏默认开启，均可单独关闭。不会自动打开壁纸或更换原有阵容。自由编队默认关闭。旧版已开启「冬装与打字落雪」的用户会保留两项效果。

### v0.2.0 如何热更新与回退

1. 先完成正在进行的壁纸导入。只有手动点击「检查更新」才会访问 GitHub。确认后，Prism 会下载签名界面包，核对版本、文件清单和维护者签名，再切换已连接的主窗口和独立对话窗口。壁纸可能短暂重新加载。
2. 在「系统 → 界面热更新」查看 **v0.2.1**。热更新只替换界面，安装目录和后台仍显示 **v0.2.0** 属于正常现象。原有主题、壁纸和常规设置保留。新增外观、编队和冬装选项由 Prism 在本机窗口存储中保存，回退后不影响旧版的冬装开关。以后改用 v0.2.1 完整包，在面板首次保存设置时会一并迁入本机配置。
3. 想恢复旧界面，可在同一位置点 **回退到 v0.2.0** 并确认，支持一次离线回退。面板无法打开时，在原安装目录运行 `npm.cmd run update:reset`，将更新缓存移到备份，恢复该安装包自带的界面。完整安装 v0.2.1 后，这条命令恢复的是 v0.2.1。
4. 如果 GitHub 暂时限流或下载失败，稍后再检查，或使用下方完整包。校验失败时请保留原版，勿手动替换缓存。

### 新装或从更早版本升级

**使用 ZIP**　将完整包解压到一个新的、长期保留的目录。在解压后的 `codex-prism` 文件夹中确认能看到 `package.json`，打开 PowerShell，依次运行以下命令。无需先卸载，也无需运行 `npm install`。

```powershell
npm.cmd run install:codex
npm.cmd run status
```

**使用 Git**　仅在原仓库的 `main` 分支且 `git status --short` 没有输出时使用以下方式。如有本地改动，保留原目录并使用 ZIP。若某一步失败，请停止后续步骤。

```powershell
git fetch origin tag v0.2.1
npm.cmd run stop
git merge --ff-only v0.2.1
npm.cmd run install:codex
npm.cmd run status
```

从开始菜单打开 **Codex (Prism)**，按 **Alt + Shift + P → 系统** 确认版本。若仍看不到面板，先保存工作，从系统托盘完全退出 Codex，再用此入口启动。仍有问题可在新安装目录运行 `npm.cmd run doctor`。

请保留新安装目录。升级前可备份 `%USERPROFILE%\.codex-prism\config.json` 和同目录下的 `wallpapers`。不要运行 `--purge` 或从旧目录再次卸载，以免清除数据或移除新的启动入口。

### 附件怎么选

| 文件 | 用途 |
| --- | --- |
| [Codex-Prism-v0.2.1-Windows.zip](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.1/Codex-Prism-v0.2.1-Windows.zip) | 完整安装，包含界面、后台和内置资源 |
| `codex-prism-ui.json` | 供面板自动下载并验签，普通用户无需手动打开或导入 |
| [SHA256SUMS.txt](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.1/SHA256SUMS.txt) | 完整包和签名界面包的 SHA-256 校验值 |

[中文使用说明](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.1/README.zh-CN.md) · [English guide](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.1/README.md) · [对比 v0.2.0](https://github.com/XiGuaOhh/codex-prism/compare/v0.2.0...v0.2.1)

### English

**On v0.2.0**, open **Alt + Shift + P → System → Live UI updates → Check for updates**. Choose **Install v0.2.1** and confirm. The UI version changes to v0.2.1 while the installed service stays at v0.2.0. Use **Restore v0.2.0** for one offline rollback. If the Dock fails to open, run `npm.cmd run update:reset` in your installation folder to restore the bundled UI.

This release fixes wallpaper coverage at the top and bottom of Dot, adds three title bar styles, lets you choose and reorder one to four pets, and adds individual winter outfits and a separate typing snow switch. Dot background and Immersive title bar start enabled. Your current lineup and winter preference are preserved. The v0.2.0 service keeps its existing configuration. New UI preferences stay in local window storage until your first settings save after a full v0.2.1 installation.

**New installations and v0.1.x or earlier** need the Windows ZIP and Node.js 22+. Extract it into a permanent folder, open PowerShell next to `package.json`, and run `npm.cmd run install:codex` followed by `npm.cmd run status`. Launch **Codex (Prism)** from Start. Keep the new folder. No uninstall or purge is needed.

## [v0.2.0](https://github.com/XiGuaOhh/codex-prism/releases/tag/v0.2.0) · 2026-12-14

**从 v0.1.x 或更早的源码版升级，请先完整安装一次。** 旧版没有新版更新器，无法从面板直接升级。已用 Git 安装的用户可以更新原目录。两种方式都保留原有配置和壁纸图库。

[下载 Windows 完整包](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.0/Codex-Prism-v0.2.0-Windows.zip) · [中文说明](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.0/README.zh-CN.md) · [English guide](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.0/README.md)

适用于 Windows 版 Codex Desktop（MSIX），需要 Node.js 22 或更高版本。安装无需额外执行 `npm install`。

### 本版更新

- **手动热更新与离线回退**。在「系统」里检查 GitHub 正式版，确认后下载。Prism 会核对发布签名、版本和文件清单，待各窗口通过检查后再保存。启动和空闲时不自动检查。
- **减少菜单开合时的停顿**。修复模型、完全访问和额度等菜单展开时，输入框、玻璃光效和桌宠可能被误判为已移除并反复重建的问题。鼠标移入菜单时，暂停背后的跟随绘制。
- **五项智能节能开关**。「动效 → 智能节能」新增按需渲染、智能视频降帧、滚动冻结壁纸、失焦自动节能和输入优先。默认开启，可分别关闭。内置「极光流光」静读时可切到 30 帧，交互后恢复 60 帧，播放速度不变。
- **原生主题导出**。在「外观 → 原生主题导出」复制配色。只想用配色也可以直接打开完整包中的 `native-themes.html`，离线选择主题，无需安装 Prism。
- **安装和恢复更稳妥**。改进中文路径兼容性，停止守护进程超时时中止操作，避免误关其他程序。加强本机连接校验，并跳过宠物和扩展子窗口。

### 旧用户怎么升级

先完成正在进行的壁纸导入。无需卸载旧版，也不用清空配置。建议先备份 `%USERPROFILE%\.codex-prism\config.json` 和同目录下的 `wallpapers` 文件夹。**请勿使用 `--purge`，它会清除本地数据。**

#### 方式一 · 之前下载了 ZIP，或不确定自己怎么安装的

1. 下载 [Codex-Prism-v0.2.0-Windows.zip](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.0/Codex-Prism-v0.2.0-Windows.zip)，完整解压到一个新的长期保留目录。首次安装也使用这套步骤。
2. 打开解压后的 `codex-prism` 文件夹，确认能看到 `package.json`，在这里打开 PowerShell。
3. 运行下方两条命令。第一条会停止旧版 Prism 后台并把启动入口指向新目录，第二条查看状态。

```powershell
npm.cmd run install:codex
npm.cmd run status
```

**请保留新目录。** 确认新版正常后再整理旧目录。此时无需从旧目录运行卸载命令，以免移除新版使用的启动入口。

#### 方式二 · 之前通过 Git 克隆了仓库

在原仓库打开 PowerShell，先确认 `git branch --show-current` 输出 `main`，且 `git status --short` 没有输出。若有本地改动、分支不同或下面的命令报错，请停止后续步骤，改用方式一并保留原目录。

```powershell
git fetch origin tag v0.2.0
git merge --ff-only v0.2.0
npm.cmd run install:codex
npm.cmd run status
```

### 怎么确认升级成功

- 从开始菜单打开 **Codex (Prism)**，按 **Alt + Shift + P → 系统**。看到「界面热更新」和 **v0.2.0** 即表示新版已加载。
- 如果状态是 `waiting-for-codex`，请从上述入口启动。如果状态是 `bare-codex-running` 或面板没有出现，请先保存工作，从系统托盘彻底退出 Codex，再从 **Codex (Prism)** 重开。仍有问题可在新目录运行 `npm.cmd run doctor`。

### 以后如何更新和回退

后续兼容的界面版本可在 **系统 → 界面热更新 → 检查更新** 中手动确认安装。首次成功热更新后才会出现回退按钮，可离线恢复上一版。涉及后台程序、配置格式或资源变更的版本仍需完整安装。

若后续热更新导致面板打不开，在安装目录运行 `npm.cmd run update:reset` 可恢复当前安装包自带的界面，并保留设置与壁纸。此命令不会将 v0.2.0 降级到 v0.1.x。

Codex Prism 是非官方扩展，完整版使用本机调试接口。手动检查和下载会访问 GitHub，更新请求不包含聊天内容、个人配置、壁纸文件或账户凭证。

<details>
<summary>English · What changed and how to upgrade</summary>

#### One full installation is required

This release introduces the updater. Existing installations need the complete v0.2.0 package once. It supports Codex Desktop for Windows (MSIX) and Node.js 22 or newer.

Download the [Windows ZIP](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.0/Codex-Prism-v0.2.0-Windows.zip), extract it into a new permanent folder, and open PowerShell in the `codex-prism` folder containing `package.json`. Run the following commands.

```powershell
npm.cmd run install:codex
npm.cmd run status
```

If you installed with Git, start in a clean `main` checkout. Run `git fetch origin tag v0.2.0` and `git merge --ff-only v0.2.0` before the two commands above. If your checkout has local changes or cannot fast-forward, keep it intact and use the ZIP in a separate folder.

Keep the new folder in place. The installer reuses your settings and wallpapers. Back up `config.json` and `wallpapers` under `%USERPROFILE%\.codex-prism` first. Skip the old uninstaller and avoid `--purge`.

Launch **Codex (Prism)** from Start and check **Alt + Shift + P → System → Live UI updates** for **v0.2.0**. If the dock is missing, save your work, quit Codex from the system tray and reopen it from that shortcut.

#### Highlights

- Manual GitHub checks, publisher signatures, multi-window health checks and one offline rollback after a successful live update.
- Fewer redraws when opening and closing model, permission and usage menus.
- Five independent power controls and a 30 fps reading mode for Prism Spectrum.
- Native theme export and an offline palette picker in `native-themes.html`.
- Safer service shutdown, stricter local endpoint checks and improved support for Chinese installation paths.

Future compatible UI releases can be installed from the dock. Changes to the daemon, assets or configuration format still require a full installation. If a live update breaks the dock, run `npm.cmd run update:reset` from the installation folder to restore its bundled interface. This does not downgrade the installation.

</details>
