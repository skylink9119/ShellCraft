# Code signing policy

ShellCraft applied to the [SignPath Foundation](https://signpath.org/) for Windows code signing on 15 December 2026. **The application is pending. The Windows EXE and MSI for [ShellCraft 0.6.3](https://github.com/skylink9119/ShellCraft/releases/tag/0.6.3) are unsigned.** The macOS Apple Silicon release uses Apple Developer ID signing and Apple notarization.

The following attribution will apply only to releases signed through SignPath after approval.

> Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## Responsibilities

ShellCraft has one maintainer. The same person holds these roles.

| Role | Member | Responsibility |
| --- | --- | --- |
| Author and committer | [@skylink9119](https://github.com/skylink9119) | Maintain the source code and release workflow. |
| Reviewer | [@skylink9119](https://github.com/skylink9119) | Review contributions from other authors before merging. |
| Signing approver | [@skylink9119](https://github.com/skylink9119) | Check the release commit, build results and artifacts, then manually approve or reject each signing request. |

## Windows releases

Windows installers are built from the public repository with [GitHub Actions](https://github.com/skylink9119/ShellCraft/actions/workflows/release.yml). Only artifacts traceable to a reviewed release commit are eligible for signing. A successful build alone does not authorize signing. For signed releases, the maintainer verifies the signatures and timestamps before publishing the downloads and their SHA-256 checksums.

See the [Privacy Policy](PRIVACY.md) for details about local storage, network connections and optional AI services.

## 代码签名政策

ShellCraft 已于 2026 年 12 月 15 日向 SignPath Foundation 申请 Windows 代码签名服务，当前待审核。**0.6.3 的 Windows EXE 和 MSI 均未签名。** macOS Apple Silicon 版已使用 Apple Developer ID 签名并通过 Apple 公证。

项目由 [@skylink9119](https://github.com/skylink9119) 个人维护，负责提交代码、合并前审查外部贡献，并逐次核对发布提交、构建结果和待签名文件，手动批准或拒绝签名请求。仅可提交能追溯到已审查发布源码的构建产物。发布签名版本前，维护者会验证签名和时间戳，并提供安装包的 SHA-256 校验值。

数据处理方式见[隐私政策](PRIVACY.md)。
