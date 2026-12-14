# Prism 界面包发布指南

## 适用范围

仅当本版界面能在已发行的 Prism 守护进程和原配置格式上独立运行时才提供界面包。签名附件只允许包含 `src/runtime/bundle-compiler.mjs` 中 `UI_PARTS` 列出的文件。先对比上一版完整安装包，检查文件清单、守护进程、依赖、桌面入口、图片视频资源和签名公钥。如果新版依赖这些部件的变化或必须改写旧版配置结构，请发布完整版本并省略界面附件。

v0.2.1 的完整包增加了可选配置字段。签名界面在 v0.2.0 上通过 `runtime-entry.js` 的 `viewPreferences` 补齐默认值，只把旧版支持的设置发给后台。新增选项与拆分后的冬装和落雪开关通过 `codex-prism:view-v1` 在本机同源窗口同步。此键仅允许布尔值、标题栏样式和预设伙伴列表。完整包首次保存设置时迁移，重置界面时清除。回退到旧版时保持原冬装开关。

发布前用上个正式版 Windows 包校验 SHA-256 并解压，把 `PRISM_PREVIOUS_DIR` 设为其中包含 `package.json` 的目录，再运行 `npm.cmd run test:renderer`。这会使用原版编译器和配置模块验证启动、跨窗口同步、回退及完整包迁移。最后用原版更新器验签实际附件，检查重启后的缓存和离线回退。只有依赖当前后台的测试通过，无法证明旧版兼容。

## 签名及验证

1. 在专用 Windows 发布账号下检查 `npm run update:key` 的公钥指纹。该命令读取当前用户的 CNG 密钥。首次初始化在没有现有公钥的维护者工作区进行，创建不可导出的 P-256 密钥，只将公钥写到 `src/updates/publisher.pub`。其他用户无需执行。更换密钥需重新分发完整安装包并公布新指纹。
2. 确认 `package.json` 使用本次正式版本号，例如 `0.2.1`。运行 `npm test`、`npm run test:gates` 和 `npm run test:renderer`，核对签名范围、GPL 声明和两种语言的说明。
3. 运行 `npm run update:pack`。工具会读取清单中的源文件、检查隐私门禁、通过本机密钥签名并再次验签和解析，在 `dist/v0.2.1/codex-prism-ui.json` 输出本地附件。默认拒绝覆盖同名文件。工具不会上传、推送或创建 Release。
4. 经维护者批准后，在 [GitHub Releases](https://github.com/XiGuaOhh/codex-prism/releases) 创建版本标签匹配的正式版本，例如 `v0.2.1`，将该文件原名附加到同一版本并提供对应源码。禁止用相同版本号替换已发出的包。仅推送分支不会触发用户更新。

## 验收与恢复

在旧版测试环境中手动检查、取消、确认、重启 Prism 和离线回退。验证主窗口、独立对话窗口、中文输入、壁纸和面板。旧安装仅接受严格递增的正式版本号、相同协议、完全匹配的文件清单和有效发布签名。传输限制为 3 MiB。缓存原子写入，保留上一代。若已发布版本出现问题，请暂停分发有问题的附件并发布更高版本的修复包，提醒用户使用面板回退或 `npm run update:reset`。

检查使用 [GitHub 最新正式版接口](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)，确认后通过 [GitHub 发布附件接口](https://docs.github.com/en/rest/releases/assets#get-a-release-asset) 获取签名文件。签名覆盖 UTF-8 编码的原始 payload 字符串，使用 SHA-256 与 ECDSA P-256，编码为 IEEE P1363。
