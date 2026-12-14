# ShellCraft 审计修复记录

## 0.6.2 复审回归与界面排版修复

### 回归修复

- **主机指纹**　`profiles.rs` 按规范地址分组。相同指纹合并，不同指纹保留原始键供核对。仅冲突目标的连接返回 `PIN_CONFLICT`，显式确认也不能绕过。移除后重新归一化，确保列表显示的剩余键可继续移除。
- **SFTP 权限**　`sftp/mod.rs` 对可读文件仍验证句柄后执行 `fsetstat`。只有只读打开返回 `PermissionDenied` 时才再做 `lstat`，大小、修改时间、权限、属主或属组变化时返回 `FILE_CHANGED`，一致时才调用 `setstat`。路径检查与更新之间仍有竞争窗口。H-5 的编辑器校验保持不变。
- **编辑器初始主题**　`Editor.tsx` 在文件和语法加载完成时读取最新主题，用相应扩展创建 CodeMirror。主题切换时更新现有编辑器，保留草稿。
- **凭据日志**　`workspace.ts` 仅在 Linux 显示本地保险库状态。macOS 和 Windows 分别显示 Keychain 与 Credential Manager。

### 布局与实测

全高侧栏和实底工作区独立分栏。侧栏展开时红绿灯安全区在左栏，收起时移到标签栏。顶部高度为 42 个逻辑像素。当前 Tauri 窗口参数是留白，实测 `(14, 21)` 的按钮中心在 `y=19`。校准为 `(14, 23)` 后，AppKit 测得三个按钮中心均为 `y=21`，与折叠钮和标签中心一致。

- 在独立 macOS Tauri 测试窗口打开 5 个页签，包括真实回环 SSH 会话。通过原生鼠标事件将侧栏从 246 拖至 330 像素，标签区与底栏始终从侧栏右边缘开始。
- 1210×790 和 960×790 各覆盖三主题、五强调色、毛玻璃开关及侧栏展开和收起，共 120 组。工作区保持不透明，窄窗横向滚动可查看各页签名称。检查了欢迎页导入卡和快捷键悬停时的边缘、活动日志版本和 Keychain 文案。
- 820×540 中通过 SFTP 打开 YAML，观察 CodeMirror 首次插入时已加载暗色主题，随后切换浅色。测试辅助代码隔离于正式应用之外。

### 验证命令与结果

| 命令 | 结果 |
|---|---|
| `pnpm typecheck`、`pnpm test`、`pnpm build` | 严格类型检查和生产构建通过，Vitest 56 项通过 |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | 通过 |
| `cargo check --locked --manifest-path src-tauri/Cargo.toml` | 通过，锁文件只更新 ShellCraft 自身版本 |
| `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | 通过。另对 Windows MSVC x64 和 Linux GNU x64 运行锁定依赖的 `check --tests` 与 Clippy，均通过 |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | 39 项通过，4 项外部测试另行执行 |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml native_ -- --ignored` | Agent 和 Keychain 临时条目两项通过 |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml --test loopback -- --ignored` | OpenSSH 回环连接、指纹核查、双 PTY 和重连通过 |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml docker_stack -- --ignored --nocapture` | 隔离 Linux 虚拟机内的 Compose 三容器通过。确认 `0000`、`0200` 时只读打开被拒，所有者可分别恢复到 `0600`、`0640`。后续原子编辑与转发测试通过 |
| `APPLE_SIGNING_IDENTITY=- pnpm tauri build --bundles app` | 生成 arm64 应用。两个包版本字段均为 0.6.2，`codesign --verify --deep --strict` 通过。覆盖安装后可执行文件摘要一致，启动成功 |

## 0.6.1 初审修复

按 0.6.0 审计报告的 28 个编号逐项处理。H-1 至 H-6、M-1 至 M-14、L-1 至 L-7 已完成代码修复或兼容性处理。L-8 已补齐许可证和发布检查，正式签名与其余平台的原生验证仍待完成。

## 升级注意事项

- 升级前请退出旧版并备份应用数据目录。保险库沿用原文件名，读取旧版 v1，下一次更新写为 v2。模型配置可读取旧数组，更新时改为包含清理记录的对象。旧版程序不能直接读取这两种新格式。备份配置文件不会备份系统凭据库。
- 保留原文件权限优先。服务器不能确认属主、属组或权限时，编辑器拒绝替换，保留草稿和原文件。
- 非 macOS 系统中，终端聚焦时使用 Ctrl+Shift+K、B、J、I 操作工作区。原 Ctrl 组合发给远端。终端之外的快捷键保持不变。

## 高优先级

| 编号 | 处理与验证 |
| --- | --- |
| H-1 | 停止远程转发时，先从活动表移除并取消已有桥接，再等服务端确认。超时或拒绝时隔离端口，界面提示断开连接。已测拒绝分支，以及真实三种转发的停止和复用。 |
| H-2 | 每个分屏都申请 Agent 转发。同一连接先前已有成功确认时，兼容 OpenSSH 对重复请求的拒绝，首次失败仍报错。原版在本机 OpenSSH 上未复现失效。改后用独立 Agent 和临时密钥验证双分屏，并在首屏关闭后再次验证第二屏。兼容逻辑参考 [OpenSSH 会话代码](https://github.com/openssh/openssh-portable/blob/master/session.c)。 |
| H-3 | 删除、清除或替换 Vault 密钥前检查锁状态。旧引用随配置原子落盘，删除成功才移出清理队列。读取配置或解锁后重试，不删除仍被引用的密钥。测试覆盖旧数组、锁定时拒绝和解锁后清理。 |
| H-4 | 通过阻塞线程池查询跳板、读取及写入指纹、加载凭据和记录最近使用。最近使用记录写入失败不会中断已认证连接。双跳容器和原生登录测试通过。 |
| H-5 | 先写同目录临时文件，核对属主、属组和模式后再替换。无法保留属主或组时返回 `FILE_OWNER`。单测覆盖权限与冲突，容器实测 0640 权限、属主、属组和过期摘要拒绝。 |
| H-6 | 终端键盘处理和工作区分派使用相同的焦点规则。三个系统的快捷键单测通过。 |

## 中优先级

| 编号 | 处理与验证 |
| --- | --- |
| M-1 | 统一到单一 aes-gcm 0.11，启用 zeroize，并检查传递到 AES 的特性。Vault v2 认证版本和盐，读写限制为 16 MiB。测试覆盖旧版、篡改、容量和口令。 |
| M-2 | 终端上下文先脱敏，再转义标签字符。增加 AWS、PGP、命令行密码和 JSON 转义处理，以及报告列举的危险操作变体。已覆盖恶意闭合标签和规则样例。规则不能保证识别所有秘密或命令风险。 |
| M-3 | 粘贴与链接确认共用可见字符转换，覆盖 C0、C1、双向、零宽和行分隔符。测试验证字符显示和普通文本。 |
| M-4 | API Key 改用非受控输入框，提交、切换、关闭和重置时清除。原生 WebView 实测改变协议后清空输入。 |
| M-5 | 主机字段拒绝方括号。指纹键统一 IP、域名大小写和尾点。老键按规范地址读取，冲突时拒绝自动选择。已测旧键迁移和指纹变化。 |
| M-6 | 本机上传通过打开标志阻止跟随末段符号链接，检查已打开句柄及 Windows 重解析属性。远端读取和下载前后比对路径与句柄，普通文件改权限使用句柄，目录操作前复查。Unix 上传链接拒绝测试通过。SFTP v3 仍无法原子禁止全部路径替换。同元数据替换、父目录变化和最后检查到改名之间仍有竞争窗口。 |
| M-7 | 服务返回 `error: null` 时继续解析。直连和可选系统代理分别复用客户端，使用系统证书，回环直连，禁用重定向。已测 HTTP 状态映射和流事件，企业代理环境未实测。 |
| M-8 | 区分提示词占位符、目录示例、短模型名与密钥。可疑配置返回单独提示。单测和原生设置保存验证通过。 |
| M-9 | 列表、链接解析、元数据修改、编辑和传输统一回收超时或 I/O 失效的 SFTP 通道，只清理原实例。编码和解码统一返回大小错误。 |
| M-10 | 解析配置只消费关键字分隔符，保留路径里的等号，忽略 None 大小写，单遍展开 %h、%n、%r、%d 和 %%。 |
| M-11 | 共享互斥锁遇到中毒时恢复或返回错误，SSH 断开按目标到跳板的逆序执行，每个句柄限时两秒。 |
| M-12 | 本地保险库表单仅在 Linux 显示。macOS 和 Windows 展示各自系统凭据服务。 |
| M-13 | 重连采用当前会话配置，目标或认证方式变化时先显示登录框。转发使用稳定标识。取消任务前检查最新状态，上传与目录刷新并发时补刷。已测过期事件、分屏替换、目录竞争和断线重连。 |
| M-14 | 内联追问进入右侧解释模式。设置成功与错误分别显示，协议切换保留自定义字段并遵守温度范围。同类弹窗重新初始化。双击软链接会显示实际目标，确认后才能进入、编辑或下载。 |

## 工程改进

| 编号 | 处理与验证 |
| --- | --- |
| L-1 | Windows Agent 管道忙时有限退避重试。Windows 目标编译检查通过。 |
| L-2 | 监控失败后加倍间隔，最多 60 秒，成功后恢复。通过 sh -s 输入脚本。进程身份变化和发送信号失败分别报错。已在容器读取真实指标。 |
| L-3 | PTY 早期输出也按 64 KiB 分块。输入以 32 KiB 原始字节顺序发送，原生 WebView 和 SSH 双向回显通过。 |
| L-4 | 连接和传输前等待所需订阅。失败可重试。测试验证并发去重及重试。 |
| L-5 | 模型保存返回 savedId，更新不改变顺序。会话页标识统一解析，两处 datalist 使用不同 ID。原生实测编辑第一项后仍选中第一项。 |
| L-6 | Windows 和 Linux 提供八个窗口边缘与角落调整手柄。Wayland 合成器上的交互仍需原生验收。 |
| L-7 | 新增组件和状态测试，以及 Rust 流式错误、转发拒绝、文件冲突和权限等回归用例。 |
| L-8 | 采用 [MIT](../LICENSE)，两个项目清单已同步。标签构建增加证书、签名、公证、安装启动和卸载检查。其余验证见下文。 |

## 0.6.1 验证记录

- 32 项 Vitest 和 38 项 Rust 常规测试通过。4 个默认跳过的集成用例另行运行通过，包括 macOS Keychain 临时凭据、Agent 端点、OpenSSH 回环、隔离 Alpine 虚拟机内的 Docker Compose 三容器。
- macOS arm64 完成 TypeScript 严格检查、Vite 构建、Rust 格式、检查、Clippy 和打包。Windows x64 MSVC 和 Linux x64 GNU 完成 cargo check --tests 与 Clippy。两个 GitHub Actions 工作流通过 actionlint。
- 在隔离的原生测试窗口中验证模型设置、SSH 逐跳信任、二进制 PTY、分屏、三类转发及重连。未向付费模型发送请求。该窗口使用独立应用标识，测试辅助命令未编入正式源码和安装包。

- 安装包校验通过。只读挂载后确认版本 0.6.1、arm64 和临时签名，包内可执行文件与已签名的应用构建产物逐字节一致。

## 发布要求

[构建工作流](../.github/workflows/release.yml) 允许在普通分支手动构建预览包。标签的 macOS 和 Windows 任务缺少签名材料时会失败。构建仅上传工作流产物，不自动公开发布。

- macOS 使用 APPLE_CERTIFICATE、APPLE_CERTIFICATE_PASSWORD、APPLE_SIGNING_IDENTITY、APPLE_ID、APPLE_PASSWORD、APPLE_TEAM_ID。校验安装包内应用的签名、公证票据和系统评估结果。参见 [Tauri macOS 签名](https://v2.tauri.app/distribute/sign/macos/)。
- Windows 使用 WINDOWS_PFX_BASE64 和 WINDOWS_PFX_PASSWORD，构建后核实应用、MSI 和 NSIS 的签名及时间戳。参见 [Tauri Windows 签名](https://v2.tauri.app/distribute/sign/windows/)。证书和密码仅放入受保护的 CI Secrets。
- 本地构建仅使用 Apple Silicon 临时签名，未执行 Apple 公证、Windows 签名或其他桌面平台的原生验收。新增任务在 macOS 临时目录、Windows NSIS 和 Linux DEB 中测试安装、进程存活及移除，并另测凭据库和 Agent 端点。还需在目标桌面确认窗口交互、实际 Agent 登录、Wayland 拖边及其他包格式。
