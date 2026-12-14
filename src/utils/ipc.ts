import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Commands, OS } from '../types/ipc'

export const desktop = isTauri()
export const fallbackOS: OS = /mac/i.test(navigator.platform)
  ? 'macos'
  : /win/i.test(navigator.platform)
    ? 'windows'
    : 'linux'
export function call<K extends keyof Commands>(
  name: K,
  ...args: Commands[K][0] extends undefined ? [] : [Commands[K][0]]
): Promise<Commands[K][1]> {
  if (!desktop) return Promise.reject('NO_DESKTOP')
  return invoke<Commands[K][1]>(name, args[0])
}
const errors: Record<string, string> = {
  AI_EVENTS: '无法订阅模型事件，请重启应用',
  FILE_OWNER: '服务器无法保留原属主或属组，原文件未覆盖。请联系管理员。',
  PIN_CONFLICT: '同一主机存在冲突的指纹。请在「凭证安全」中核对已信任的 SSH 主机，确认后移除过期指纹。',
  EVENTS: '桌面事件订阅失败，操作未启动。请重试。',
  AI_SECRET: '配置中疑似包含凭证，请将密钥放入 API Key 输入框。',
  AI_CONFIG: '请检查模型、参数和服务地址。远端须用 HTTPS，配置字段不能包含密钥',
  AI_REKEY: '服务地址或协议已变化，请重新输入或移除原密钥',
  AI_INPUT: '问题或附加内容过长，请缩短后重试',
  AI_AUTH: '认证失败，请检查密钥和模型访问权限',
  AI_RATE: '服务限流或额度不足，请稍后重试',
  AI_REMOTE: '模型服务返回错误，请检查配置',
  AI_STREAM: '回复中断或格式不兼容，未完成的内容不能填入',
  AI_TIMEOUT: '模型请求超时，可稍后重试',
  AI_BUSY: '本会话已有请求，请先停止或等待完成',
  AI_ENDPOINT: '未找到接口或模型，请检查 Base URL 和模型 ID',
  AI_ARGUMENT: '服务拒绝请求参数，请检查模型和温度设置',
  AI_CONNECT: '无法连接模型服务，请检查地址、证书或本地进程',
  SFTP_UNAVAILABLE: '服务器未启用 SFTP 子系统',
  SFTP_IO: '文件操作失败，请检查连接、文件类型、同名目标或目录是否为空',
  REMOTE_PATH: '路径或文件名无效，或不兼容本机系统',
  TARGET_EXISTS: '目标已存在，已停止覆盖。请改名或选择其他目录',
  SFTP_DENIED: '远端拒绝访问，请检查读写权限',
  SFTP_MISSING: '文件或目录已不存在',
  DIRECTORY_LIMIT: '目录过大，请直接输入下级目录路径',
  FILE_LIMIT: '仅可在线编辑小于 5 MiB 的文件',
  FILE_CHANGED: '文件已被修改。请保留当前草稿并重新读取远端内容',
  FILE_FORMAT: '仅支持纯 UTF-8 文本和一致的 LF 或 CRLF 换行',
  SPECIAL_FILE: '文件含特殊权限位，已阻止替换',
  ATOMIC_REQUIRED: '服务器不支持原子替换，已切换为只读',
  LOCAL_FILE: '本机文件不可用。请选择普通文件或可写的下载目录',
  PROCESS_CHANGED: '进程已变化或确认已过期，请刷新列表',
  PROCESS_DENIED: '未能发送信号，请核对权限和进程状态后刷新',
  MONITOR_UNAVAILABLE: '当前主机未提供进程信息',
  INVALID_PROFILE: '请检查名称、主机、端口、用户名与密钥路径',
  INVALID_GROUP: '分组已存在或路径无效，最多支持 16 层',
  NOT_EMPTY: '请先移动或移除该分组下的所有会话和子分组',
  INVALID_BOOK: '会话文件格式有误，已停止写入以保护现有数据',
  NOT_FOUND: '所选会话已不存在，请刷新会话列表',
  SECRET_TARGET: '目标、用户或认证方式已改变，请清除或重新保存凭证',
  MISSING_SECRET: '请输入密码，或更新已保存的凭证',
  SECRET_CLEANUP: '会话已变更，但旧凭证清理失败，请检查凭据库',
  JUMP_FORMAT: '跳板格式无效。请用逗号分隔会话名称，暂不支持 ProxyCommand。',
  JUMP_MISSING: '找不到匹配的跳板会话，请先保存或导入。也可用 user@host:port 指定 Agent 登录。',
  JUMP_AMBIGUOUS: '多个会话匹配此跳板，请使用唯一会话名称。',
  JUMP_CYCLE: '跳板路径存在重复主机或超过 8 跳。',
  JUMP_REFUSED: '跳板无法建立下一跳，请检查目标地址及 SSH 服务的转发权限。',
  JUMP_SECRET: '跳板缺少认证信息。请先为跳板会话保存凭证，或配置密钥或 Agent。',
  FORWARD_BUSY: '监听端口已占用或不可用，请更换端口。',
  FORWARD_LIMIT: '每个会话最多同时运行 32 条转发。',
  FORWARD_REFUSED: '服务器拒绝远程监听，请检查端口是否可用以及转发权限。',
  FORWARD_STOP: '本地桥接已停止，服务器未确认释放端口。请关闭 SSH 会话。',
  FORWARD_TARGET: '请输入有效的主机名、IP 和端口。',
  KEY_PATH: '私钥不可读，请选择本机私钥文件或使用 ~/ 开头的路径',
  KEY_DECODE: '私钥格式无效或解密口令错误',
  AGENT_UNAVAILABLE: '无法连接本机 SSH Agent，请先启用并检查环境',
  AGENT_EMPTY: 'Agent 中没有可用身份，请先加载密钥',
  AGENT_BIND: '本机 Agent 不支持安全会话绑定，无法开启转发',
  AGENT_REFUSED: '远端拒绝 Agent 转发',
  AUTH_FAILED: 'SSH 认证失败，请检查用户名及认证凭证',
  HOST_CHANGED: '服务器指纹已变化，连接已阻止。请先通过可信渠道核实。',
  TIMEOUT: '连接超时，请检查网络和目标地址',
  CONNECT_FAILED: 'SSH 握手失败，请检查服务器地址、端口与网络',
  CONFIG_READ: '无法读取本机 ~/.ssh/config，请检查文件是否存在和可读',
  PTY_REFUSED: '远端未接受交互终端请求',
  CLOSED: '连接已关闭',
  INPUT_LIMIT: '输入超过单次大小限制',
  IO: '无法访问本地文件，请检查目录权限',
  BUSY: '保险库已打开或正被其他进程占用',
  LOCKED: '请先解锁保险库',
  INVALID_VAULT: '保险库格式无效，请检查备份',
  AUTHENTICATION: '密码错误或保险库已损坏',
  WEAK_PASSWORD: '主密码至少需要 12 个字符',
  ALREADY_EXISTS: '保险库已存在，请刷新状态',
  NATIVE_UNAVAILABLE: '系统凭据库不可用或未解锁',
  NO_DESKTOP: '请在桌面应用中使用此功能',
}
export function failure(e: unknown) {
  return typeof e === 'string' && Object.hasOwn(errors, e) ? errors[e]! : '操作失败，请重试'
}
