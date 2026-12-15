# ShellCraft Privacy Policy

Applies to the ShellCraft 0.6.3 desktop app on macOS, Windows and Linux. Updated 15 December 2026. [中文说明](#中文说明)

ShellCraft does not require a ShellCraft account. The app does not send usage analytics, crash reports, SSH credentials or terminal sessions to the project maintainers. Your network destinations depend on the connections and services you choose.

## On your device

- **Connection settings.** The app stores saved profiles and trusted host fingerprints in `profiles.v1.json`. This can include hostnames, usernames, ports, jump hosts and private key paths. Model settings in `providers.v1.json` can include endpoint addresses and custom system prompts. These files are in the local app data directory.
- **Secrets.** The app uses the system credential store for saved SSH passwords, key passphrases and AI API keys. On Linux, an encrypted local vault (`vault.v1.json`) is available when the native service is unavailable. Keep your vault password safe.
- **Preferences and content.** The app stores preferences, bookmarked remote paths and command snippets locally. Snippets are plain text. Keep secrets out of snippets and system prompts. Terminal scrollback, activity messages and AI chats are held in memory during use. Copying text, including through optional copy-on-select, places it on the system clipboard.

## Network connections

**SSH and SFTP.** Testing or opening a connection contacts the hosts you configure. SSH servers process authentication requests and receive commands. SFTP operations can transmit paths and file contents. Monitoring runs queries on the connected host. Forwarding routes traffic to the configured destinations. Remote systems may retain their own logs, files and shell history.

**Optional AI assistant.** Testing a provider sends a short request without terminal output. When you send a question, the selected endpoint receives your prompt, model settings, applicable instructions and authentication information. Available remote OS and kernel details are included by default and can be turned off. The assistant can include selected text, the current directory, recent terminal output and prior exchanges. Check the send scope first. Automatic redaction can miss sensitive data.

You choose the endpoint. A local service may itself contact a cloud provider. Check your provider's retention and data use terms, including those of any proxy or custom endpoint. See [Ollama](https://ollama.com/privacy), [OpenAI API](https://developers.openai.com/api/docs/guides/your-data), [Anthropic](https://privacy.anthropic.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data) and [Google Gemini API](https://ai.google.dev/gemini-api/terms) as applicable.

## Controls and questions

You can delete saved sessions, remove trusted hosts, clear saved credentials, remove model configurations and delete snippets and bookmarks in the app. Clear a chat or close its session to discard local chat history. Local deletion does not remove downloaded files, clipboard history, backups or records held by other systems.

[GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) covers repository visits, downloads and issue submissions. For general privacy questions, use [GitHub Issues](https://github.com/skylink9119/ShellCraft/issues). Issues are public. Omit secrets, server addresses, session logs and other private details.

## 中文说明

适用于 macOS、Windows 和 Linux 的 ShellCraft 0.6.3 桌面客户端，更新于 2026 年 12 月 15 日。

使用 ShellCraft 无需注册账户。客户端不会向项目维护者发送使用统计、崩溃报告、SSH 凭据或终端会话。网络通信取决于你选择的连接和服务。

### 本机数据

- 应用在本地数据目录的 `profiles.v1.json` 中保存会话配置和受信任的主机指纹，可能包含主机名、用户名、端口、跳板机及私钥路径。`providers.v1.json` 保存模型服务地址、自定义系统提示词等配置。
- 已保存的 SSH 密码、私钥口令和 AI API 密钥使用系统凭据库。Linux 原生凭据服务不可用时，可使用本地加密保险库 `vault.v1.json`。请妥善保管主密码。
- 偏好设置、收藏的远程路径和快捷命令保存在本机。快捷命令以明文保存，请勿在命令模板或系统提示词中写入机密。终端回滚内容、活动日志和 AI 对话在使用期间保留于内存中。复制操作会将文本放入系统剪贴板，启用选中即复制后也会如此。

### 网络通信与清除方式

测试或建立 SSH 连接会访问你配置的主机。服务器处理身份验证并接收命令。SFTP 操作可能传输路径和文件内容。监控功能在远程主机上执行查询，端口转发会将流量转到指定目标。远端系统可能保存日志、文件和命令历史。

AI 助手由你选择使用。测试模型服务时会发送简短请求，不附加终端输出。提问时，所选服务会收到问题、模型设置、相关指令及认证信息。默认附加可用的远端系统和内核信息，可手动关闭。请求还可能包含选区、当前目录、最近的终端输出和之前的对话。自动脱敏可能漏检，请在发送前核对范围。本地模型服务也可能调用云端服务，请查阅上文列出的服务商政策以及你使用的代理或自定义服务的条款。

你可以在应用中删除会话、移除受信任的主机、清除凭据、移除模型配置、删除快捷命令及路径收藏。清空对话或关闭相应会话可清除本机对话记录。这些操作不会删除已下载的文件、剪贴板历史、备份或其他系统保留的数据。

访问仓库、下载和提交问题适用 [GitHub 隐私声明](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)。一般隐私问题可通过 [GitHub Issues](https://github.com/skylink9119/ShellCraft/issues) 反馈。该页面公开可见，请勿提交凭据、服务器地址、会话日志或其他隐私信息。
