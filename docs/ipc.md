# Tauri IPC 契约

[架构与目录树](architecture.md) · [前端类型](../src/types/ipc.ts) · [Rust 注册入口](../src-tauri/src/lib.rs)

## 0.6.3 已注册命令

除终端二进制写入外，前端通过 `src/utils/ipc.ts` 的 `call` 调用。命令名使用 snake_case，参数和返回字段使用 camelCase。返回 Promise 成功时直接解包数据，失败时拒绝并返回错误码字符串。实时监控和文件传输通过 monitor:sample 与 sftp:progress 推送。窗口最小化、最大化、关闭、拖动及尺寸监听走 Tauri 原生 API。

| 命令 | 参数 | 成功结果 | 副作用 |
|---|---|---|---|
| `environment` | 无 | `Environment` | 读取本机环境、配置文件元数据和 Vault 状态，尝试打开并立即关闭 Agent 传输连接 |
| `credential_probe` | 无 | `"native"` 或 `"vault"` | 查询系统库的保留探测项，不创建条目。Linux 访问失败时返回备用后端，其他系统报错 |
| `vault_unlock` | `{password: string, create: boolean}` | `"unlocked"` | create 为真时只允许新建；为假时只允许打开已有文件。持有密钥和互斥锁直到锁定或退出 |
| `vault_lock` | 无 | `"locked"` 或 `"absent"` | 释放内存密钥和锁，不删除文件 |

```ts
type Environment = {
  os: 'macos' | 'windows' | 'linux'
  arch: string
  version: string
  sshConfig: string | null
  configExists: boolean | null
  agent: 'reachable' | 'unconfigured' | 'unavailable'
  vault: 'absent' | 'locked' | 'unlocked'
}
```

`configExists = false` 表示缺失或非普通文件，`null` 表示无法判断。`reachable` 只表示 Agent 传输层可打开。`unconfigured` 表示 Unix 环境变量缺失或为空。`unavailable` 包括端点不可用、拒绝访问和超时。

| 错误码 | 调用者处理 |
|---|---|
| `IO` / `BUSY` | 检查本机权限或等待另一实例释放 |
| `WEAK_PASSWORD` / `ALREADY_EXISTS` | 提示主密码最短长度，或刷新并改用打开模式 |
| `INVALID_VAULT` / `AUTHENTICATION` | 保留原文件，请用户检查备份或口令；禁止自动新建覆盖 |
| `NATIVE_UNAVAILABLE` / `LOCKED` | 提示检查系统库或解锁备用 Vault |
| `INTERNAL` | 显示通用错误，不向界面暴露内部错误、路径或密钥材料 |
| `NO_DESKTOP` | 浏览器预览时由 TS 包装器直接拒绝，未进入 Rust |

## 已注册的 SSH 与终端接口

参数类型以 [Commands](../src/types/ipc.ts) 和 [Profile、Edit、Book](../src/types/session.ts) 为准。仅主窗口可操作连接。凭证通过表单短暂进入 IPC，不进入公开 Profile。

| 命令 | 参数 | 返回与约束 |
|---|---|---|
| `profiles` | `{edit}` | 返回公开 Book。edit.op 支持 list、group、save、favorite、delete、import、forget。group 的 old 为空表示创建，new 为空表示删除空组。save 的 secret 为可选新凭证，clear 指示清除旧引用。 |
| `ssh_import` | 无 | 返回 Profile 数组，仅预览本机配置，不执行配置中的命令 |
| `ssh_connect` | `{request:{profile,secret,trust,testOnly}}` | secret、trust 可为 null。认证成功返回新的 sessionId。testOnly 为真时断开并返回空字符串。建连超时 35 秒 |
| `ssh_disconnect` | `{sessionId}` | 移除会话并释放其所有 PTY，重复关闭安全 |
| `pty_open` | `{sessionId,cols,rows,output}` | output 为 JS Channel&lt;ArrayBuffer&gt;，先注册回调。远端接受 PTY 和 shell 后返回 paneId，超时 15 秒 |
| `pty_write` | `Uint8Array` 原始请求体和 `x-pane-id` 请求头 | 单包上限 64 KiB，前端每 32 KiB 切片并按序等待发送 |
| `pty_resize` | `{paneId,cols,rows}` | SSH window-change，最小 2 列 1 行 |
| `pty_ack` | `{paneId,bytes}` | xterm 写入回调累计至少 64 KiB 后返还接收额度 |
| `pty_close` | `{paneId}` | 只关闭该 PTY，重复关闭安全 |

**指纹确认**　未信任主机返回 `UNTRUSTED|SHA256:…`。前端核对后以该摘要作为 trust 重试。已知密钥发生变化返回 `HOST_CHANGED|SHA256:…`，不提供就地跳过选项。旧库同一规范地址存在多个指纹时，连接返回 `PIN_CONFLICT`，会话库仍可列出原始记录。明确核实后可在凭证安全页移除旧记录。多级连接的指纹错误按 `错误码|SHA256摘要|[host]:port` 返回。确认时传回摘要和端点两段，用竖线分隔。只接受与当前跳端点一致的确认。不可把原始口令、密钥或完整 IPC 参数写入日志。

**流控与退出**　每个 PTY 有一个 2 MiB 额度窗口，普通输出以不超过 64 KiB 的非空二进制片段发送。启动期间先到的数据最多缓存 1 MiB。额度不足时等候 ack，输入和窗口调整使用独立的 64 项队列。空 ArrayBuffer 表示终端流已结束，分屏不再发输入。当前未启用额外 PTY Event。应用打开映射、退出、断线都使用独立的随机 ID 隔离新旧通道。

## 实时监控与进程管理

| 命令 | 参数 | 结果 |
|---|---|---|
| `process_list` | {sessionId} | ProcessRow[]，包含 pid、user、cpu、mem、rssKb、name |
| `process_prepare` | {sessionId,pid} | {name,token}，每连接仅保留最近一次，30 秒有效 |
| `process_signal` | {sessionId,token} | 消耗一次性令牌，复核启动时间后发送 SIGTERM。返回成功表示已发送，进程可能自行处理该信号 |

事件 `monitor:sample` 只发往 main 窗口。负载为 `{sessionId,seq,atMs,stats}`，以随机会话 ID 隔离连接，序号单调增长。Stats 及字段可空，缺失时隐藏。类型和单位见 [Sample 与 Stats](../src/types/ipc.ts)，rxBps 和 txBps 单位为字节每秒。关闭会话即丢弃缓存。进程错误使用 MONITOR_UNAVAILABLE、PROCESS_CHANGED、PROCESS_DENIED。

模板管理仅使用本地 UI 存储。填入和广播复用 pty_write，不接受通用远端 exec 字符串。

## SFTP 与编辑器

| 命令 | 参数 | 结果与行为 |
|---|---|---|
| `sftp_list` | {sessionId,path} | 空串或 ~ 请求主目录。返回规范化 path、entries、skipped |
| `sftp_resolve` | {sessionId,path} | 返回规范目标的 Entry，仅允许普通文件和目录。用户确认后才操作目标 |
| `sftp_modify` | {sessionId,path,changeRequest} | 操作为 mkdir、touch、rename、chmod 或 delete。传入单段 name，重命名传 to，权限为 0 至 511 的整数 mode，删除时核对完整路径 confirmed |
| `transfer_start` | {job} | job 含 sessionId、transferId、upload、local、remote。上传时指定本地文件和远端目录，下载时指定本机目录和远端文件。任务提交完成才返回成功 |
| `transfer_cancel` | {sessionId,transferId} | 请求取消。实际终态由 transfer_start 的 Promise 决定。重试分配新 ID |
| `file_read` | {sessionId,path} | 返回 text、revision、endings、bom、atomic。text 使用 LF，revision 为原始字节的 SHA-256 |
| `file_save` | {sessionId,path,text,revision} | 传入 LF 文本，返回新摘要。过期时返回 FILE_CHANGED，未支持原子替换返回 ATOMIC_REQUIRED |

`FILE_OWNER` 表示无法保留原属主或属组，`FILE_CHANGED` 表示文件或元数据已变更，`FILE_LIMIT` 表示已达大小限制。写入遇到这些错误时保留原文件。

`sftp:progress` 仅推送给 main。字段为 sessionId、transferId、bytes、total、bytesPerSec。文件内容不进入进度事件或活动日志。任务列表仅在会话内保留。详见[文件类型](../src/types/files.ts)。

## AI 命令与事件

[TypeScript 请求与事件](../src/types/ai.ts) 和 [Rust 入口](../src-tauri/src/ai/mod.rs) 使用同一组字段。请求发自 main 窗口，响应通过 Tauri Event 返回。

| 已注册命令 | 参数 | 结果 |
|---|---|---|
| `ai_config` | `{edit}`。操作为 `{op:'list'}`、`{op:'save',spec,key,clear}` 或 `{op:'delete',id}` | 返回 `{providers,savedId,cleanupPending}`。只有保存操作返回非空 savedId，列表顺序稳定。Provider 含 hasKey 和 systemProxy，不含密钥或凭证引用。cleanupPending 表示有待清理的旧凭证。新建时 spec.id 为空。修改时 key 为 null 且 clear 为 false 表示保留，换地址或协议必须重新提交或清除 |
| `ai_start` | `{request:{sessionId,requestId,providerId,threadId,mode,prompt,os,cwd,selection,history}}` | 受理后返回空，后续走事件。mode 为 chat、inline、explain、fix 或 test。上下文各项为字符串或 null。测试以 `sessionId='test'` 运行，只发送固定连通性提示，不发送终端数据 |
| `ai_cancel` | `{sessionId,requestId}` | 取消匹配的请求，重复调用无副作用 |
| `ai_reset` | `{sessionId}` | 取消会话请求并移除历史 |
| `ai_review` | `{code}` | 本地返回 `{code,reasons,blocked}`，快捷命令在变量展开后调用 |

### 协议适配

Base URL 禁止包含账号、密码、查询串和片段。远端要求 HTTPS，localhost、127.0.0.1、[::1] 可用 HTTP。请求禁用重定向。systemProxy 默认关闭，回环服务始终直连。服务预设见 [utils/ai.ts](../src/utils/ai.ts)。

| 服务协议 | 在 Base URL 后追加 | 鉴权与帧 |
|---|---|---|
| [OpenAI 兼容](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | `/chat/completions` | Bearer，SSE。兼容服务需支持 Chat Completions 和流式文本 |
| [Anthropic](https://platform.claude.com/docs/en/build-with-claude/streaming) | `/messages` | x-api-key，Messages SSE |
| [Gemini](https://ai.google.dev/api/generate-content) | `/models/{model}:streamGenerateContent?alt=sse` | x-goog-api-key，SSE |
| [Ollama](https://docs.ollama.com/api/chat) | `/api/chat` | 本地默认无需 Key，NDJSON |

### 事件顺序

公共字段为 `{sessionId,requestId,seq}`。前端先注册监听，用请求 ID 和单调递增的序号忽略过期包。接受前的错误直接拒绝调用。接受后由 done 或 error 结束。

| 事件 | 附加字段 |
|---|---|
| `ai:delta` | `text` 为纯文本增量。Rust 先按字节组帧再解码 UTF-8，处理多行 data、注释、空行和终止帧。短时间内的小块合并发送 |
| `ai:risk` | `blockId`、`advice:{code,reasons,blocked}`。最多提取 16 个完整块。空原因表示未匹配已知风险 |
| `ai:done` | `reason` 为 stop、cancelled 或 limit。仅 stop 后开放命令操作 |
| `ai:error` | `code` 和 `retryable`。不返回服务端原始错误内容 |

提示、系统信息、目录、选区、终端输出和后续使用的历史问答均通过 Rust 脱敏。对话上限和风险处理见 [架构说明](architecture.md#ai-与会话隔离)。遇到 `AI_REKEY` 需重新填写或清除原 Key。遇到 `SECRET_CLEANUP` 表示公开配置已提交，但旧密钥移除失败，需要检查系统凭据库或备用保险库。


## 连接恢复与端口转发

| 命令 | 参数 | 结果 |
|---|---|---|
| `forward_start` | `{sessionId,spec:{kind,port,host,targetPort}}` | 返回 `{id,kind,port,host,targetPort}`。kind 为 local、remote 或 dynamic。port 为监听端口，local 和 dynamic 可传 0 自动分配，dynamic 忽略目标字段 |
| `forward_list` | `{sessionId}` | 返回运行中的规则。停止的配置由标签临时保留 |
| `forward_stop` | `{sessionId,forwardId}` | 停止规则并取消数据流。已停止的 ID 允许重复提交。FORWARD_STOP 表示本地已停止、远端释放尚未确认 |

监听地址固定请求 127.0.0.1。每会话最多 32 条运行规则，每条最多 64 路并发。握手或目标拨号超时为 12 秒。目标错误、端口冲突、远端拒绝、远端未确认停止及数量超限分别返回 FORWARD_TARGET、FORWARD_BUSY、FORWARD_REFUSED、FORWARD_STOP、FORWARD_LIMIT。

操作前等待事件订阅就绪。EVENTS 表示订阅失败，后续操作可以重试。

事件 `ssh:closed` 仅向 main 投递断开的 sessionId 字符串。单个 PTY 的终止仍通过 Channel 的空帧通知。整条连接恢复由前端复用 `ssh_connect`，新连接和 PTY 使用全新 ID。只有认证成功后才替换标签和清理旧连接。重连不重放历史输入，不复用旧的 AI、SFTP 和广播状态。跳板错误包括 JUMP_FORMAT、JUMP_CYCLE、JUMP_AMBIGUOUS、JUMP_MISSING、JUMP_SECRET 和 JUMP_REFUSED。
