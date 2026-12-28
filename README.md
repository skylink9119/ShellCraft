# ShellCraft · v0.6.7

ShellCraft 是一款面向 macOS、Windows 和 Linux 的开源桌面 SSH 客户端。可以在同一个工作区管理会话、分屏运行终端、通过 SFTP 编辑远程文件、查看主机监控和配置端口转发。AI 助手按需启用。

[Code signing policy / 代码签名政策](CODE_SIGNING.md) · [隐私政策 / Privacy Policy](PRIVACY.md) · [从源码启动](#从源码启动) · [打包说明](#三端打包与交付) · [三平台检查结果](https://github.com/skylink9119/ShellCraft/actions/workflows/check.yml)

[0.6.2 复审与历次修复记录](docs/audit-fixes.md)　·　[MIT 许可证](LICENSE)　·　[架构设计与目录树](docs/architecture.md)　·　[Tauri IPC 契约与 AI 流式事件](docs/ipc.md)　·　[三端检查工作流](.github/workflows/check.yml)　·　[安装包工作流](.github/workflows/release.yml)

## 0.6.7 更新

- 修复终端底行和最右列可能被裁切的问题。拖动分屏、展开监控、SFTP 或活动日志时，终端按实际可用区域重新计算行列。
- 点击终端标题栏的「最大化当前终端」可临时收起其他分屏和底部面板。点击「还原终端布局」恢复原布局，连接保持打开。
- 查找栏不再覆盖终端正文，选区工具栏避开光标。连接就绪时保留正在编辑的输入框焦点。
- 修复文件操作完成后可能跳回旧目录的问题，清理关闭会话后迟到的监控和 AI 事件。详见[审计与回归记录](docs/audit-0.6.7.md)。

## 0.6.6 更新

- 终端选中文字后按 Ctrl+C 复制，未选中时仍可中断命令。Ctrl+V 粘贴，含换行或控制字符时需要确认。
- 保留 Mac 的 ⌘C、⌘V 和 Windows、Linux 的 Ctrl+Shift+C、Ctrl+Shift+V。在偏好设置中关闭新增快捷键后，Ctrl+C 和 Ctrl+V 会发往远端。
- 复制成功后选区旁显示「已复制」。读取剪贴板期间若粘贴目标发生变化，会取消粘贴。

## 0.6.5 更新

- 会话用户名、主机地址、命令和编辑器输入保持手动输入的大小写，关闭自动首字母大写、拼写检查和自动纠正。
- 在终端选中文字后，可直接点击选区旁的「复制」。浮动工具栏随选区和分屏位置调整，保留 AI 解释、排查和原有复制快捷键。

## 0.6.4 更新

- 重写终端二维码本地渲染：支持窄窗折行后的逻辑行还原、双宽 ANSI 色块二维码（`qrencode -t ANSI/ANSI256`、`google-authenticator`、`qrcode-terminal` 等）及 `UTF8i`/`margin=0` 尾空格裁剪场景；按设备物理像素整数倍绘制避免拉伸变形，并提供小窗「放大」预览弹窗。
- 扩充外观主题体系：工作区新增午夜蓝、北境极夜、暖焙暗咖、暖纸护眼（共 8 套外观 × 8 种强调色），终端配色扩充至 14 套并支持按深浅分组与一键匹配当前外观，欢迎页像素山水画随主题动态重绘。
- 修复终端持久化校验、AI 事件订阅与取消竞态、缩放防抖误断线、监控条偶发闪退、AI 浮条遮挡查找框、端口转发静默切换主机、AI 配置并发文件锁、非 Linux 保险库命令守卫与锁中毒恢复等前后端问题。

## 0.6.3 更新

- 终端中的半块字符二维码（如 `qrencode -t ANSIUTF8`）按正方形显示，固定为白底黑码并留出白边。字体行高和终端主题仍适用于其他内容。
- 识别在本地完成，只重绘图案，不解码。选中文字时显示原始字符，取消选择后恢复。若窗口过窄导致二维码换行，请加宽窗口并重新输出。

## 0.6.2 更新

- 旧主机指纹冲突时仍可打开会话库。连接会被阻止，请先独立核实指纹，再从「凭证安全 → 已信任的 SSH 主机」移除过期记录。
- 文件所有者可通过 SFTP 恢复 `0000` 和 `0200` 文件的权限。远程编辑器按当前明暗主题初始化，macOS 和 Windows 日志只显示对应的系统凭据库。
- macOS 毛玻璃侧栏贯穿窗口，标签、终端和底栏留在右侧实底工作区。窄窗口可横向滚动查看标签名称，欢迎页两组操作卡片的边缘与顶部横幅对齐。

## 首次使用

仓库提供源码。按[开发环境说明](#从源码启动)启动桌面应用，或使用[打包工作流](.github/workflows/release.yml)自行构建。macOS 最低版本为 13.3。

1. 点击「新建 SSH 会话」，填写主机、端口和用户名，选择密码、私钥或 SSH Agent。私钥可用系统选择器或绝对路径、`~/` 路径指定。未勾选「加密保存新凭证」时，输入值只用于当前测试或连接。
2. 点击「测试连接」可在保存前验证认证。**首次连接务必独立核对服务器 SHA-256 指纹**。确认后应用重新握手并固定指纹。指纹变化会阻断连接。仅在确认服务器已正常换钥后，从「凭证安全」移除旧记录。
3. 保存后点击左侧会话，再点「连接」。可从「导入 SSH 配置」预览并导入已有主机。悬停会话或分组可编辑、收藏和删除。使用 `生产环境/华东` 这样的分组路径创建多级目录。非空目录不能直接删除。
4. 点击终端工具栏的左右或上下分屏按钮，拖动分隔线调整比例。标签之间的连接独立，同一标签内每个分屏有独立的 PTY。关闭标签会断开连接。断线时先复制需要保留的滚屏内容，再点击「重新连接」。
5. 「偏好设置」支持跟随系统、曜石黑、午夜蓝、石板灰、北境极夜、暖焙暗咖、纯净浅色和暖纸护眼八种外观模式，可单独选择八种强调色及开关 macOS 侧栏毛玻璃。终端内置十四套深浅配色并支持一键匹配当前外观，可设置字体、连字、字号、行高、回滚、光标和 WebGL。字体需已安装。选中即复制和右键粘贴默认关闭。含换行或控制字符的粘贴须先确认。
6. 在「环境检查」查看 Agent 与配置路径。原生凭据库优先，Linux 服务不可用时按提示创建或解锁「本地加密保险库」。请自行保管主密码，遗失无法恢复。Agent 转发默认关闭，仅应对可信主机启用，要求本机 Agent 支持会话绑定。

| 操作 | macOS | Windows / Linux |
|---|---|---|
| 终端复制、粘贴 | ⌘C / ⌘V | Ctrl+Shift+C / Ctrl+Shift+V |
| 终端复制、粘贴（可关闭） | Ctrl+C / Ctrl+V | Ctrl+C / Ctrl+V |
| 搜索终端内容 | ⌘F | Ctrl+Shift+F |
| 内联 AI 命令 | ⌘I | 终端内 Ctrl+Shift+I，其他位置 Ctrl+I |
| 命令面板 | ⌘K | 终端内 Ctrl+Shift+K，其他位置 Ctrl+K |
| 侧栏 / 活动日志 | ⌘B / ⌘J | 终端内 Ctrl+Shift+B / J，其他位置 Ctrl+B / Ctrl+J |

默认情况下，选中文字时按 Ctrl+C 复制，未选中时按 Ctrl+C 中断命令。Ctrl+V 粘贴剪贴板文本，含换行或控制字符时需要确认。若要在 Vim 等程序中使用原来的 Ctrl+V，可在「偏好设置」中关闭「终端 Ctrl+C 复制、Ctrl+V 粘贴」。原有平台快捷键仍然可用。

## 监控与命令

- Linux SSH 会话连接约两秒后显示底部监控条。CPU 和非回环网卡速率需要两次有效采样。单击展开系统、负载及挂载点。进程页只在打开时每五秒请求一次，支持按列排序及搜索。CPU 列使用远端 ps 报告的进程平均占用。点击行末按钮，核对主机、进程和 PID 后可发送 SIGTERM。需要兼容 procps 的 ps 和读取权限。
- 使用标题栏「快捷命令」打开右栏，点击 + 创建分组内的单行命令。用空格分隔独立变量，例如 `journalctl -u {{service}} -n {{lines}}`。变量按 POSIX Shell 参数转义。模板以本机明文保存，勿写入机密。参数保留在本次对话框和发送后的终端中，请留意远端 shell 历史。填入不会回车，直接执行会回车，均追加到当前行。
- 在终端打开「广播输入」，选择当前标签全部就绪分屏或附加其他标签。顶部橙色条显示范围。停止按钮、目标关闭或焦点离开所选范围都会停止广播。各 shell 独立处理输入，操作前请检查每个终端，勿在广播中输入口令。
- ⌘K 或 Ctrl+K（Windows 和 Linux 终端内为 Ctrl+Shift+K）搜索已保存会话、打开的标签、快捷命令和分屏操作。上下键选择，回车进入，Esc 关闭。
- 右侧和底部面板分别拖动左边缘、上边缘调整大小。远端无命令执行权限、非 Linux 或部分指标不可用时，终端仍可使用。

## SFTP 与在线编辑

1. 连接 SSH 后点击底部 **SFTP**，或用命令面板查找 SFTP。首次展开时打开独立子系统。每个标签分别记录目录、展开状态、隐藏文件开关、跟随偏好和队列。展开时暂时隐藏活动日志。
2. 双击文件夹进入。双击符号链接时先检查解析出的目标路径，再选择打开或下载。点击面包屑跳到上级，点击路径右侧的回车图标输入绝对路径或进入收藏。星标按用户名、主机和端口保存在本机。右键或点击行尾的更多按钮可重命名、改权限或确认删除。只能删除文件、链接和空目录。
3. 右键目录选择「在终端中打开」，检查转义后的命令和当前提示符，再确认发送。开启「跟随终端」可接收 OSC 7，适用于主动报告路径的 Shell。手动同步按钮会先展示读取当前目录的 printf 命令。手动导航会关闭跟随，广播时禁用向终端发送目录命令。
4. 拖入普通文件或点上传并确认目标。勾选多个文件后点下载，选择本机目录。「传输」显示进度、平均速度、取消和重试。默认拒绝覆盖同名目标，上传后权限默认为 0600。重试从头开始。关闭会话会取消任务，断网或强制结束时，可能需要在目标目录中检查隐藏的 .shellcraft-*.part 临时文件。
5. 双击小于 5 MiB 的 UTF-8 普通文件打开 CodeMirror 6。支持 YAML、JSON、Shell、Nginx、INI、Dockerfile、Python、JavaScript、TypeScript 和纯文本。可从左下角切换语言。用 ⌘S 或 Ctrl+S 保存。保留 UTF-8 BOM、统一的 LF / CRLF 和编辑后的末尾换行。二进制、混合换行、孤立 CR 和大文件请下载处理。
6. 保存前重新读取并核对版本。发现冲突时请先复制草稿，再重新打开文件比较。服务器缺少 `posix-rename@openssh.com` 时只读。替换需要同目录写权限，特殊权限位会阻止保存。无法核实和保留原属主、属组或普通权限时，停止替换并保留原件。硬链接关系、扩展属性和 ACL 不保证保留。重要文件请先备份。

## AI 命令助手

1. 在标题栏打开 **AI 助手**，进入「配置模型服务」。本机 Ollama 默认使用 `http://localhost:11434`，填写已安装的模型 ID，可留空 API Key。应用不安装模型或启动后台服务。云端可选 OpenAI 兼容、Anthropic 或 Google Gemini，服务地址填到版本前缀，具体路径见 [协议表](docs/ipc.md#ai-命令与事件)。
2. 设置名称、模型、温度和可选系统提示词，点击「保存并选用」。再点「测试连接」会向选定模型发送一次简短请求，云服务可能计费。测试不附加终端内容。默认直连，可为远程服务单独启用系统代理。本机回环地址始终直连。公开配置含系统提示词，请勿填写机密。API Key 由 Rust 写入系统凭据库或 Linux 备用保险库，切换协议或服务地址需重填或清除原 Key。
3. 连接 SSH，按 **⌘I / Ctrl+Shift+I**，例如输入「显示当前工作目录并解释命令」。也可在右侧连续提问，或框选报错，点击「AI 解释输出」或「AI 排查修复」。检查选区和发送范围，再按 Enter 发送。Shift+Enter 换行。点击停止按钮可中断生成。
4. 默认附加可用的发行版、内核和架构。工作目录来自当前分屏上次报告的 OSC 7，可能过期。可按次附加目录及最近 5、10、20、50 或 100 行终端输出。发送前 Rust 会匹配并替换常见密钥、令牌、密码赋值和私钥块。**脱敏可能漏检，发送前仍请核对内容。**
5. 对话按 SSH 标签隔离。内联提问单独发送。右栏沿用最多 8 轮、合计 64 KiB 的已脱敏问答。选区、目录和终端记录不会自动再次附加，模型回复仍可能引用其中的内容。清空对话、更换模型服务或关闭会话可清除本机对话。已发出的数据由所选服务处理。
6. 完成的命令卡片可复制、填入或收藏。若模型只给出命令，部分常用命令会显示标注来源的本地说明。其他可用卡片提供「追问说明」，点击后先在输入框中预览。**填入只追加到原分屏，不回车，广播时禁用。** 多行命令可整段复制，填入和收藏需逐行选择。请先核对当前提示符、已有输入和目标主机。收藏会保存为本机明文快捷命令。命中高危规则会显示红色原因，从快捷命令选择「直接执行」时还需再次确认。规则无法判定所有命令的真实效果。

## 跳板机、隧道和断线恢复

### 多级 ProxyJump

在「新建 SSH 会话」中分别保存跳板的主机、端口、用户名和认证方式，给每台跳板使用唯一名称。在目标会话的高级选项内填写跳板路径，例如 `入口,内网跳板`。依次核对每台主机的指纹。各跳使用各自的凭证，跳板需要的密码或私钥口令应提前加密保存，临时输入的密码仅供最终目标使用。未保存的 `user@host:port` 可用本机 Agent 登录，IPv6 地址写作 `user@[地址]:端口`。

- 支持嵌套引用和最多 8 个跳板。已设置上游跳板的中间会话会展开其路径，避免重复填写。遇到循环、重名或服务端拒绝连接会停止，无法建立跳板时不会回退直连。
- 配置导入处理具体 Host、HostName、User、Port、首个 IdentityFile、ProxyJump、ServerAliveInterval 和 Host 通配默认值。请一并导入涉及的别名。未实现 Include、Match、ProxyCommand 脚本和交互式多因素认证。
- SSH 主机指纹按主机名和端口固定。同一地址在不同内网映射到不同服务器时，请使用可区分的主机名。遇到指纹变化先通过独立渠道核对。

### 端口转发

通过左侧「端口转发」或命令面板打开管理窗口，核对 SSH 会话，填写规则，再点「添加并启动」。列表支持刷新、停止、重新启动和移除已停止的规则。只有实际建立数据连接时才会检查目标是否可达。

| 类型 | 监听位置 | 目标与限制 |
|---|---|---|
| 本地 `-L` | 本机 127.0.0.1，端口可自动分配 | SSH 服务器访问指定的目标主机和端口 |
| 远程 `-R` | 向 SSH 服务端申请 127.0.0.1 和指定端口 | 本机访问指定目标。仅连接可信服务器。远端实际监听范围还取决于管理员设置的 GatewayPorts |
| 动态 `-D` | 本机 127.0.0.1，端口可自动分配 | SOCKS5 无认证，支持 TCP CONNECT 和远端域名解析，不支持 UDP 或 BIND |

监听端口可能被同机其他用户和进程访问。请只在授权环境使用，结束后及时停止。每个会话最多 32 条运行规则，每条最多 64 路并发连接。SSH 关闭会停止监听，并取消现有转发连接。远端未确认取消时，本地立即停止桥接，该连接内禁止复用这个转发端口。请关闭 SSH 会话并检查服务器状态。

### 断线与重连

单个 Shell 退出且有其他就绪分屏时，可只重开该分屏。整条连接断开后，点击「重新连接」按原资料重新认证，成功后保留标签顺序、分屏比例和焦点。临时密码需要再次输入。重连失败时旧标签仍可查看。

重连会创建新 PTY，原来的 Shell 进程、滚屏、未发送输入、AI 对话、传输队列和工作目录不会恢复。转发规则保留在标签中，需手动启动。应用不会自动重复命令或循环重试密码。关闭标签后不再保留转发规则。

## 从源码启动

建议使用 Node.js 24、pnpm 11.25.0 和 Rust stable。提交了前后端锁文件。各平台先准备 [Tauri 桌面开发环境](https://v2.tauri.app/start/prerequisites/)。

| 平台 | 开发条件 |
|---|---|
| macOS | Xcode Command Line Tools，当前应用配置最低 macOS 13.3 |
| Windows | Visual Studio Build Tools 的 C++ 桌面开发组件、Windows SDK、WebView2 Runtime、MSVC Rust 工具链 |
| Linux | GTK 3、WebKitGTK 4.1、D-Bus 开发包与图形桌面。Secret Service 不可用时走本地保险库 |

Debian / Ubuntu 构建依赖可按发行版安装。以下命令与 Ubuntu 检查任务一致。

```sh
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev libxdo-dev build-essential pkg-config patchelf
```

在包含 `package.json` 的目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
```

此命令自动启动 Vite 和原生进程。开发端口固定为 `127.0.0.1:1420`。单独运行 `pnpm dev` 只会显示浏览器预览，原生操作不可用。`pnpm tauri build --no-bundle` 可构建当前平台可执行文件。在 macOS 使用 `APPLE_SIGNING_IDENTITY=- pnpm tauri build --bundles app` 生成应用包。

## 阶段验收

```sh
pnpm typecheck
pnpm test
pnpm build
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo check --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
# 仅在 macOS 上生成临时签名的应用包
APPLE_SIGNING_IDENTITY=- pnpm tauri build --bundles app
```

| 项目 | 结果 |
|---|---|
| macOS arm64，Node 24.24.0、pnpm 11.25.0、Rust 1.100.1 | 锁文件安装、TS 严格检查、Vite 生产构建、Cargo fmt / check / Clippy / test 通过 |
| Vitest | 10 个测试文件，61 项通过。包含二维码点阵与误判保护、三平台凭据日志、旧版偏好合并、15 组按钮配色、三种侧栏在黑白背景上的辅助文字对比度及既有交互回归 |
| Rust 常规测试 | 39 项通过。新增冲突指纹列表、阻断连接、拒绝强制确认、移除与恢复测试，保留编辑器属主和权限保护 |
| 0.6.2 外部集成 | 4 项默认跳过的用例已单独执行，全部通过。涵盖 Agent、Keychain、回环 SSH 与三容器 SFTP，含 `0000 → 0600`、`0200 → 0640` 权限恢复 |
| 0.6.2 原生窗口 | 在 1210 和 960 像素宽下各检查 60 组外观。5 个页签含回环 SSH，侧栏拖动与收起、欢迎页悬停、活动日志通过。另在 820×540 打开 SFTP 和深色编辑器并切到浅色 |
| 0.6.2 macOS 包 | Apple Silicon 临时签名应用通过版本、签名、文件一致性与安装启动检查。未做 Apple 公证 |
| 0.6.2 跨平台检查 | Windows x64 MSVC、Linux x64 GNU 的 `cargo check --tests` 与 Clippy 通过。两端窗口控件仅在 macOS WebView 中模拟布局，未在对应系统实测桌面交互 |

### 早期阶段验证记录

| 项目 | 结果 |
|---|---|
| Phase 1 显式集成测试 | 本机 Keychain 一次性条目写入、读取、移除通过。独立本机 OpenSSH 服务通过加密 Ed25519、RSA PEM、Agent 与转发测试。临时 AsyncSSH 服务通过密码认证。均验证错误指纹拒绝、并行 PTY、终端行列变化与重复连接 |
| Phase 1 原生 WebView 联调 | 真实 SSH → Tauri Channel → xterm 双向输入输出和搜索通过，覆盖 WebGL 和 DOM 渲染。独立测试运行了双标签、四个 PTY、嵌套分屏、切换与收合 |
| Phase 2 真实联调 | macOS 原生 WebView 通过 SSH 连接隔离 Alpine Linux 虚拟机。双分屏与监控并发、CPU 和网速差值、进程列表、测试 sleep 的 SIGTERM、拒绝重复令牌、填入与执行、关闭后停止采样均通过 |
| Phase 2 本机 OpenSSH | RSA PEM 回环集成测试通过。两标签四个 PTY 验证广播选择、自动停止、非 Linux 降级、⌘K 和快捷命令侧栏 |
| Phase 3 文件联调 | macOS 原生 WebView → 隔离 Alpine Linux → OpenSSH SFTP。新建、重命名、chmod、删除、目录双向联动、显示隐藏项、二进制传输逐字节核对、同名保护、两任务并发、进度、取消和重试通过 |
| Phase 3 编辑与拖放 | 双击打开 YAML、⌘S 保存和重新读取通过。核对中文、UTF-8 BOM、CRLF 和过期版本拒绝。测试程序发送 Tauri 拖放事件并真实上传文件，未手动从 Finder 拖放 |
| Phase 4 原生联调 | macOS WebView 连接隔离 Alpine SSH 和本机 Ollama 的 qwen2.5:0.5b，验证原生 NDJSON 与 OpenAI 兼容 SSE、连接测试、右栏对话、⌘I、填入不回车、选区诊断、取消和高风险二次确认 |
| Phase 4 云端范围 | 已验证四类请求构造与响应解析。未使用真实云端密钥，未在线验证各厂商的具体模型、权限或计费 |
| Phase 5 集成回归 | 3 项常规跳过的测试已分别执行并通过。包括 macOS Keychain 一次性条目写入读取和删除、本机 OpenSSH 密钥连接和多 PTY、Docker 集成用例 |
| Phase 5 构建 | Apple Silicon 应用与磁盘映像生成成功。只读挂载 DMG 后验证版本、可执行文件一致性和临时签名，并通过映像校验。两个 GitHub 工作流通过 actionlint |
| Phase 5 容器联调 | 隔离 Alpine Linux 虚拟机运行 Docker 28.5.2 与 Compose 5.8.1。三个独立 OpenSSH 容器通过两级跳转完成认证、PTY、内存与内核采集、SFTP 二进制往返、三种转发双向或连通性测试、停用和端口复用 |
| Phase 5 原生窗口 | macOS 本机 OpenSSH 三次逐跳指纹确认，断开 SSH 传输后原位重连并恢复两个分屏。另以 Docker 三容器验证原生窗口的三种转发及停止、重新启动按钮 |
| Windows x64、Linux x64 | 在 macOS 上用 Windows MSVC 目标和 Linux GNU 目标运行 cargo check --tests 和 Clippy，通过。未执行目标平台的链接、GUI、Agent 或系统凭据库实测 |

常规 `cargo test` 跳过四项外部集成测试，Docker 用例请通过下方脚本启动。各阶段另行运行的范围见上表。以下命令在 `src-tauri` 运行。

- `cargo test native_agent_connection -- --ignored` 需要可用的 SSH Agent，仅验证传输端点。
- `cargo test native_credential_round_trip -- --ignored` 会创建并删除一条随机的本机测试凭证。
- `cargo test --test loopback -- --ignored` 仅连接 127.0.0.1。准备独立测试 SSH 服务器，指定环境变量 `SHELLCRAFT_TEST_PORT`、`SHELLCRAFT_TEST_USER`、`SHELLCRAFT_TEST_HASH`（带 SHA256: 前缀的主机公钥摘要）、`SHELLCRAFT_TEST_AUTH`（key / password / agent）。密钥模式使用 `SHELLCRAFT_TEST_KEY` 绝对路径。口令或密码仅使用临时测试值，通过 `SHELLCRAFT_TEST_SECRET` 注入。若要验证转发，指定 `SHELLCRAFT_TEST_FORWARD=1` 并使用独立测试 Agent。测试会先拒绝未知与错误指纹，再打开两个交互式 PTY，运行 stty、printf，开启转发时检查 ssh-add -l。

### Docker 端到端测试

在项目根目录执行 `pnpm run test:docker`。需要 Docker Engine、支持 `up --wait` 的 Compose、OpenSSH 的 `ssh-keygen` 和本机 Rust 开发依赖。首次使用需访问 GHCR。使用 [LinuxServer OpenSSH 镜像](https://docs.linuxserver.io/images/docker-openssh-server/)，[Compose 文件](docker-compose.test.yml) 用多架构摘要固定版本。

[测试脚本](scripts/docker-test.mjs) 创建独立项目名和临时 Ed25519 密钥，仅将公钥交给三个测试容器。入口在本机回环地址分配端口，其他两个容器共享入口网络命名空间，使用不同主机密钥。脚本从容器内部读取可信指纹并运行 `docker_stack`。正常退出和测试失败时均尝试清理本次 Compose 项目、卷和临时密钥。不要将该配置用于生产服务。

此次 macOS 环境未安装 Docker Desktop。实测在无外网的临时 Linux 虚拟机中运行 Compose，使用已校验的本地同版镜像、虚拟机内部网络和串口回环转接。该环境以覆盖文件替换镜像来源及网络，直接运行了同一 Rust 集成用例。默认 Docker Desktop 网络映射和 Node 脚本全流程未在本机运行。

## 三端打包与交付

[GitHub Actions 打包矩阵](.github/workflows/release.yml) 可通过 Actions 手动触发或推送 `v*` 标签触发。每个任务先做测试和构建检查。Linux 任务还运行 Docker 集成测试。工作流检查预期文件并上传构建产物，保留 14 天，不自动对外发布。

| 目标 | 在对应平台的本地构建命令 | 输出 |
|---|---|---|
| macOS arm64 / x64 | `APPLE_SIGNING_IDENTITY=- pnpm tauri build --ci --bundles app,dmg` | `macos/*.app`、`dmg/*.dmg` |
| Windows x64 | `pnpm tauri build --ci --bundles msi,nsis` | `msi/*.msi`、`nsis/*.exe` |
| Linux x64 | `pnpm tauri build --ci --bundles deb,appimage` | `deb/*.deb`、`appimage/*.AppImage` |

默认输出根目录为 `src-tauri/target/release/bundle`。设置 `CARGO_TARGET_DIR` 后按其实际位置查找。macOS 本地构建采用临时签名。标签构建要求提供正式签名凭据，详见[发布要求](docs/audit-fixes.md#发布要求)。Windows、Linux 和 Intel Mac 仍需在原生系统验证安装、启动、凭证存储、Agent 与卸载。

## 本地数据和故障处理

- 会话与固定指纹存于应用本地数据目录的 `profiles.v1.json`，模型公开配置为 `providers.v1.json`。SSH 密码、密钥口令和模型 Key 使用系统凭据库。Linux 无可用 Secret Service 时需要先在「凭证安全」创建或解锁备用保险库。复制公开 JSON 无法迁移系统凭据。
- 界面偏好、快捷命令和收藏路径由 WebView 在本机保存。卸载前如需移除已保存凭证，请在应用中先删除对应的会话和模型配置。请自行备份远端重要文件。
- 如果转发启动后访问失败，检查目标服务、地址解析位置和 SSH 服务端权限。如果监控指标为空，检查远端是否为 Linux、是否允许独立 exec，以及 /proc、df、ps 的可用性。若桌面操作全部不可用，确认启动的是 Tauri 桌面进程。
