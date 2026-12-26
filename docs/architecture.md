# ShellCraft 架构设计与目录树

**版本 0.6.3**　[启动与验证](../README.md) · [Command、Channel 和 Event 契约](ipc.md)

当前版本提供本机环境检查、凭证管理、OpenSSH 配置导入、多级 SSH 连接、端口转发、原位重连、多分屏、实时监控、快捷命令、广播、SFTP、文件编辑和 AI 运维助手。只有明确点击导入时才读取配置正文。

```mermaid
flowchart TB
  UI["React 19 · 多页签工作区"] --> S["Zustand · 界面偏好与内存状态"]
  UI --> I["类型化 IPC · invoke"]
  I --> R["Tauri 2 · Rust 命令入口"]
  R --> P["platform · 窗口 / 本机路径 / Agent"]
  R --> C["Credentials · 原生系统库"]
  C --> V["Vault · Argon2id + AES-256-GCM"]
  R --> M["Connections · Tokio / russh"]
  R --> B["Library · 会话 / 分组 / 指纹 / 密钥引用"]
  B --> C
  M --> J["ProxyJump · 逐跳验证 / direct-tcpip"]
  M --> L["TCP 转发 · Local / Remote / Dynamic"]
  M --> T["PTY · xterm.js 每个分屏一个通道"]
  M --> F["SFTP · russh-sftp / CodeMirror 6"]
  M --> O["监控 · 独立 exec / 2 秒"]
  R --> A["AI · 脱敏 → reqwest / rustls → SSE / NDJSON → 风险检查"]
  M --> C
  A --> C
```

## 当前源码

```text
ShellCraft/
├── .github/workflows/                check.yml 检查，release.yml 三端打包
├── docker-compose.test.yml           三容器 SSH 集成环境
├── scripts/                          docker-test.mjs、forward.conf
├── package.json · pnpm-lock.yaml · pnpm-workspace.yaml
├── index.html · vite.config.ts · tsconfig.json
├── src/
│   ├── main.tsx                      工作区布局、可调分隔条、初始化
│   ├── components/
│   │   ├── Chrome.tsx                原生窗口控制、页签、导航、命令面板、日志
│   │   ├── Pages.tsx                 欢迎、环境、凭证、偏好与快捷键
│   │   ├── sessions/                 Tree 目录，Dialogs 编辑与指纹确认
│   │   ├── ai/                       Assistant 内联框和对话抽屉，Settings 模型配置
│   │   ├── files/                    Files、Queue、Change、Editor
│   │   ├── ops/                      监控条、进程、命令抽屉、广播、端口转发
│   │   ├── terminal/                 Terminals 分屏，engine 终端引擎，qr 二维码绘制，Appearance 偏好
│   │   └── Landscape.tsx             一次绘制的本地 Canvas 山景
│   ├── hooks/useWorkspace.ts         键盘事件与动作分发
│   ├── stores/workspace.ts           非敏感偏好、页签、检查结果和日志
│   ├── stores/ai.ts · types/ai.ts    对话状态、监听和请求契约
│   ├── themes/ai.css                 卡片、风险提示和内联框
│   ├── stores/files.ts               目录、收藏、分屏路径与队列状态
│   ├── themes/files.css              文件面板与编辑器
│   ├── types/files.ts                文件与传输契约
│   ├── stores/monitor.ts · ops.ts    采样窗口、广播目标和模板
│   ├── themes/ops.css                抽屉和响应式布局
│   ├── stores/sessions.ts            会话、连接和分屏树
│   ├── themes/terminal.ts            五种终端主题与独立偏好
│   ├── themes/sessions.css           会话树、表单、终端布局
│   ├── types/session.ts              Profile / Book / Session / Layout
│   ├── themes/workspace.css          Tailwind 4、窗口布局、字体和颜色
│   ├── types/ipc.ts                  Commands 与实时监控契约
│   └── utils/
│       ├── ai.ts · ai.test.ts        事件过滤、单行校验和服务预设
│       ├── files.ts · files.test.ts  OSC 7、路径引用、语言匹配
│       ├── snippets.ts · route.ts    参数展开、分发校验及 snippets.test.ts
│       ├── layout.ts · layout.test.ts  递归矩形分配、树变换与搜索
│       ├── ipc.ts                    Tauri 环境识别、类型化调用、错误翻译
│       └── shortcuts.ts · shortcuts.test.ts
├── src-tauri/
│   ├── Cargo.toml · Cargo.lock · build.rs
│   ├── tauri.conf.json               构建、资源、CSP 和打包目标
│   ├── capabilities/main.json        主窗口最小权限
│   ├── icons/                        SVG 源图与桌面图标
│   ├── tests/loopback.rs             本机真实 SSH 集成测试
│   └── src/
│       ├── main.rs · lib.rs          启动、共享状态与命令注册
│       ├── platform/
│       │   ├── mod.rs                本机 SSH 配置路径
│       │   ├── window.rs             OS 条件编译的原生窗口
│       │   ├── agent.rs              Unix socket / Windows named pipe
│       │   └── credentials.rs        系统凭据库与备用存储选择
│       ├── ssh/mod.rs · config.rs    指纹与认证、Agent 转发、配置解析器
│       ├── ssh/jump.rs · forward.rs  跳板解析、转发监听与生命周期
│       ├── ai/
│       │   ├── mod.rs                会话、令牌、上下文和事件
│       │   ├── config.rs             服务配置与凭证引用
│       │   ├── stream.rs             四类协议、分帧和流式解析
│       │   └── guard.rs              敏感信息与命令风险检查
│       ├── monitor/                  mod.rs、parser.rs、sample.sh
│       ├── pty/mod.rs                独立 PTY、输入与尺寸队列、流量控制
│       ├── storage/profiles.rs       会话 JSON、凭证索引、原子提交
│       ├── storage/mod.rs · vault.rs 加密文件、互斥与原子替换
│       └── sftp/
│           ├── docker.rs             多级 SSH 与文件系统集成测试
│           ├── mod.rs · path.rs      子系统、文件操作、POSIX 路径
│           ├── transfer.rs           分块读写、进度与取消
│           ├── editor.rs             版本校验与同目录替换
│           └── text.rs               编辑器换行符边界
└── docs/architecture.md · ipc.md
```

新增模块随功能落地。当前没有空的 SSH 服务、模拟会话、模拟遥测、虚构传输进度或 AI 返回值。

## 三端约束

| 边界 | macOS | Windows | Linux |
|---|---|---|---|
| WebView | WKWebView | WebView2 | WebKitGTK 4.1 |
| 窗口 | 全高 Sidebar 材质，展开时侧栏顶部预留 78 px，收起时由标签栏预留 | 无边框、自绘最小化 / 还原 / 关闭 | 同 Windows，窗口管理交给桌面环境 |
| 主修饰键 | ⌘ | Ctrl | Ctrl |
| 终端复制 / 粘贴 | ⌘C / ⌘V | Ctrl+Shift+C / V | Ctrl+Shift+C / V |
| 本地路径 | HOME 下的 .ssh/config | USERPROFILE 下的 .ssh\config | HOME 下的 .ssh/config |
| Agent | SSH_AUTH_SOCK | `\\.\pipe\openssh-ssh-agent` | SSH_AUTH_SOCK |
| 密钥存储 | Keychain | Credential Manager | Secret Service，不可用时使用 Vault |

- 标题栏空白处设置 `data-tauri-drag-region`。页签和控件可单独交互。Rust 创建唯一的 `main` 窗口，避免配置文件自动生成第二个窗口。启动时只探测 Agent 传输层，750 ms 超时，不发起签名或转发。
- 仅已接管的动作调用 `preventDefault`。IME 组合输入、已处理事件和 Ctrl+D/Z/R 透传。xterm 的 custom key handler 在终端焦点内处理剪贴板快捷键。默认 Ctrl+C 只在有选区时复制，Ctrl+V 粘贴，两者可在偏好设置中关闭。读取剪贴板前记录目标，读取后和确认时核对目标，多行粘贴先确认。
- 本机路径只由 Rust 的 `dirs`、Tauri 路径解析器和 `PathBuf` 构造。UI 接收的配置路径只用于展示。`RemotePath` 用绝对根、斜杠、词法折叠和单段文件名校验，拒绝 NUL、反斜杠以及非法子名称。此策略不支持名称含反斜杠的 POSIX 文件。词法规范化不解析符号链接，不能替代服务端权限判断。
- 编辑器工作文本统一用 LF。保存时按打开时记录的格式恢复 LF 或 CRLF，保留末尾空行；混合换行和孤立 CR 不自动重写。从 Tauri 原生拖放事件或原生对话框取得本机路径，用户确认后通过 Rust 本机文件句柄读写，远端文件名必须经过 `child` 校验。前端字体变量 `--mono` 包含指定的等宽及中日韩回退栈，具体字形依赖已安装字体。

## 保护凭证

**已实现的路径**　界面设置通过 Zustand 的白名单写入 WebView 本地 JSON，包含布局、主题、侧栏毛玻璃、强调色和两个粘贴 / 复制开关，终端外观独立存放。日志最多 100 条，留在内存。打开应用只检查保险库文件状态。用户点击检查时以保留探测 ID 查询系统库，无条目也表示接口有响应，不代表已经验证写权限。

Rust 的 `Credentials::insert` 接收新生成的唯一 ID 与字节串，优先调用原生 API。Linux 遇到服务失败或拒绝访问时使用已解锁 Vault，未解锁则返回 `LOCKED`，待创建或解锁后重试。已有 ID 的读取和删除严格按记录的 backend 路由，避免系统服务恢复后读错位置。应用不自动迁移已有条目。会话 JSON 仅保存 `{id, backend}` 引用，禁止把口令、私钥内容、令牌或 API Key 写进普通配置。

**保险库格式 v2**　`app_local_data_dir()/vault.v1.json` 仅包含 version、16 字节盐、12 字节 nonce 和带认证标签的密文。主密码至少 12 字符，Argon2id v1.3 参数固定为 64 MiB、3 次、1 路，派生 256 位密钥。AES-256-GCM 每次提交重新生成 nonce，附加认证数据绑定应用、格式版本和盐。仍可读旧版 v1，下次更新时转换为 v2。序列化后的文件上限为 16 MiB。密码错误或密文损坏时解密失败，不写回旧文件。锁文件负责单写者互斥。先加密，再写同目录临时文件，刷新并原子替换。创建时禁止覆盖。锁定或退出后释放派生密钥，敏感 Rust 缓冲区在释放时尽量清零。密钥链访问与密钥派生使用阻塞线程池，不占用界面线程。

**信任边界**　主密码在用户输入时短暂经过 WebView 和本机 IPC，不进入 Zustand、前端日志或持久化。此设计不防已攻陷的宿主系统、恶意输入法或进程内存读取。原生凭证没有前端读取命令。生产版 CSP 限制联网目标为本机 IPC，未授予通用 shell、文件系统或 HTTP 插件权限。主窗口另外获得文件选择器、纯文本剪贴板和 HTTP(S) 外部打开权限，链接操作须在应用内确认。请勿把第三方网页或脚本载入主窗口。

## 一条 SSH 连接的生命周期

1. 会话树使用 Rust 管理的 `profiles.v1.json`，以 / 表示分组层级。首次导入返回预览，提交时依据名称、主机、端口和用户组合去重。配置写入使用文件锁和同目录原子替换。旧凭证在配置提交后清理，失败的引用保留到下一次写入时重试。更改认证目标时需移除或替换原凭证。
2. `russh::client::Handler` 用公钥 SHA-256 指纹核对主机和端口。未登记的握手在认证前终止，确认后用指定摘要重新连接，验证成功再保存。指纹变化时拒绝。应用独立维护主机信任记录，不改系统 known_hosts。私钥只在 Rust 端读取，解密与原生凭据库访问交给阻塞线程。Agent 转发默认关闭，明确开启后要求 session-bind，OpenSSH 每条连接只请求一次转发。
3. 每个标签持有一个连接 ID。每个分屏单独申请 xterm-256color PTY。递归树计算矩形，再使用固定叶 ID 渲染同级 DOM，切换标签和重新分屏不卸载已有实例。关闭叶子回收通道，关闭最后一个叶子或标签后断开传输。网络断开时保留滚屏，成功重连会在原位置替换连接、重建分屏。
4. 按需加载 xterm，Fit 配合 ResizeObserver 合并尺寸变化。单分屏按需启用连字和 WebGL，初始化失败或丢失上下文时释放加速器，回到 DOM。输出直接进入 xterm，避免经过 React 全局状态。二进制通道有每个分屏独立的流量窗口，输入按序分块。详情见 [IPC 契约](ipc.md)。
5. 输入和粘贴分别处理。终端控制信号由 xterm 发送。粘贴时检测换行和控制字符，明确确认后交由终端的 paste API。选中即复制与右键粘贴默认关闭。WebLinks 只接受 HTTP(S)，确认后交给系统浏览器；终端输出不会当作 HTML 注入。

## 采集与输入边界

- 认证通过且至少一个 PTY 存活时，每连接共用一个两秒定时任务。独立 exec 不申请 PTY。串行采集，跳过积压周期，开通道和读响应各限时五秒，标准输出上限 1 MiB。测试连接不启动采样。非 Linux 停止轮询。
- Rust 根据 [Linux proc 文档](https://www.kernel.org/doc/html/latest/filesystems/proc.html) 处理首八项 CPU 计数器，idle 和 iowait 计入空闲。网速按同名非回环接口的字节差和单调时间计算，首样与计数器回退不显示。前端仅存最近 60 个 CPU 点。
- 进程表使用 comm，不请求命令行参数。终止操作核对 [进程启动时间](https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html)，禁止 PID 0 和 1，无提权。远端 shell 中复查和发信号仍是两步，存在极短的 PID 重用窗口。
- 模板以 shellcraft.snippets.v1 存在本机 WebView。广播对象为叶节点 ID 快照，键盘输入和各目标的独立粘贴走已有顺序队列。设备应答和鼠标事件留在原始终端。各主机发送结果独立，没有事务回滚。

## 文件数据流

- 首次浏览以当前 SSH 连接请求 SFTP 子系统，缓存独立 RawSftpSession。以绝对 POSIX 目录和单段文件名构造操作路径，不经 shell。目录列表以每次请求序号丢弃迟到响应，前端分批展示。单次目录上限 50,000 项或约 16 MiB 估算数据。控制字符、反斜杠和解码替代字符名称会被跳过。
- 每个分屏分别记录 OSC 7。默认关闭跟随，开启后仅焦点分屏的路径变化触发目录读取。手动同步使用专用主机标记保留字面百分号。上传确认固定原目标目录，不跟随后续工作目录变化。
- Rust 队列全局两个并发槽位，每个文件最多八个 32 KiB 块在途，最多注册 512 项。进度约每 160 毫秒上报。取消时排队者立即退出，运行中的任务完成当前 I/O 后清理。下载通过同目录临时文件和 persist_noclobber 提交，上传通过独占临时文件和标准 SFTP rename 提交。关闭连接时最多给取消清理两秒时间。
- 在线编辑懒加载 CodeMirror 及对应语法包。Rust 读取原始字节，计算 SHA-256 摘要，分离 BOM 和换行格式。保存时读取旧版本，复原字节格式后写入同目录临时文件，再复查内容摘要、权限和属主，最后请求 OpenSSH 原子替换。远端再次校验与替换之间仍可能发生并发修改，不能提供跨客户端锁。

## AI 与会话隔离

- `providers.v1.json` 原子保存公开配置与凭证引用。密钥引用绑定配置 ID、接口协议和 Base URL。模型选择仅记忆 ID。切换服务清空上下文，请求中禁止切换。
- 每个 SSH 会话最多运行一个请求。Rust 仅保留同一服务、同一对话最近 8 轮且不超过 64 KiB 的脱敏问答。选区和终端输出按次授权，内联模式不读写右侧历史。SSH 关闭时回收请求和记录。前端仅在内存保留当前会话最近 24 条问答及最新内联结果。
- HTTP 请求在 Rust 中组装，禁用重定向，使用系统信任根。默认直连，远程模型可选系统代理。两类请求分别复用连接池。连接限时 12 秒，总时限 240 秒，响应体最多 16 MiB，答案最多 128 KiB。原生窗口仅接收文本、命令检查结果和状态。
- 命令建议没有执行入口。完整输出先匹配风险规则，控制字符和方向控制符会阻止填入。每次填入重新确认焦点分屏、广播状态及行边界。快捷命令直接执行前检查变量展开后的最终文本，命中规则时再次显示目标、实际命令及原因。

## 跳板、转发与重连

- `jump::route` 在首次拨号前递归展开保存的跳板，检查重复端点、歧义和深度。第一跳通过 TCP 建连，后续以父连接的 direct-tcpip 作为 `connect_stream` 传输。最终连接持有全部跳板句柄，各跳有独立指纹、认证与保活。中间跳不申请 Agent 转发。
- 每条 SSH 连接独享转发注册表，启停操作串行。Local 和 Dynamic 在本机回环监听，Remote 使用 SSH 全局请求。收到 forwarded-tcpip 时只接受与已登记回环地址及端口匹配的通道。每条规则有并发上限和取消令牌，停止后等待本地监听端口释放。远端规则先撤销本地桥接，再等待取消确认，失败后隔离该端口至断开。
- 后端观察 SSH 传输关闭并通知主窗口，回收 AI、文件任务、转发和 PTY。重连复用认证流程，成功后用新随机 ID 替换原标签位置，分屏重新分配 ID。迟到数据仍绑定原 ID，旧广播和转发均不会自动接续。
- 发行矩阵、集成测试和当前平台覆盖范围见 [README](../README.md)。项目采用 [MIT](../LICENSE)，签名及平台验收状态见[审计记录](audit-fixes.md)。

## 设计参考

原生窗口和权限参考 [Tauri 窗口定制](https://v2.tauri.app/learn/window-customization/) 与 [Capabilities](https://v2.tauri.app/security/capabilities/)。密钥链使用 [keyring 3.6.3 的平台特性](https://docs.rs/crate/keyring/3.6.3/features)。密钥派生与认证加密参考 OWASP 的 [Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) 和 [Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)。

SSH 接口和终端边界可查阅 [russh Handler](https://docs.rs/russh/0.66.1/russh/client/trait.Handler.html)、[xterm.js 安全指南](https://xtermjs.org/docs/guides/security/) 和 [Tauri Channel](https://v2.tauri.app/develop/calling-frontend/)。
