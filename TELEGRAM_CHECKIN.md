# MADREEL Telegram 自动签到

公益站签到页中的 dian115 账号现在使用个人 Telegram 账号向 `@madowchat_bot` 签到。普通模式发送 `/qd`，运气模式发送 `/lqd`。不需要 MADREEL OpenAPI Key 或开发者 SDK。原有通知机器人的 Bot Token 和 Chat ID 仍用于发送签到汇总，不用于个人账号登录。

## 首次连接

1. 登录 [my.telegram.org](https://my.telegram.org/auth)，进入 **API development tools** 创建自己的应用，取得 `api_id` 与 `api_hash`。验证码通过 Telegram 官方会话发送。已有应用可直接复用，不需要另建机器人。
2. 确认此 Telegram 个人账号已绑定 MADREEL：在官方机器人私聊中使用 `/me` 检查；未绑定时按门户流程取得绑定码，发送 `/bind 6位码`。
3. 在工具箱的 **公益站签到 → dian115 → 编辑** 中填入 API 配置，选择签到模式和是否使用系统代理，点击 **保存**。保存不发送验证码。
4. 在 **连接个人 Telegram 账号** 中输入带国际区号的手机号，点击 **连接 Telegram**，再输入 Telegram 登录验证码。若启用了两步验证，继续输入对应密码。
5. 显示“已连接”后，点击 **检测连接**，确认能读取积分；再勾选 **启用自动签到** 并保存。

首次授权后无需每天重新登录。仅切换代理会保留会话和自动签到；更换应用凭据或已保存的手机号需要重新授权。每个 Telegram 账号只允许连接一个 dian115 签到账号，避免同一账号重复发送命令。

## 调度与结果确认

- 沿用工具箱现有固定或随机签到调度；MADREEL 的当日完成记录统一按北京时间计算。
- 手动签到、自动签到、资料查询和授权操作使用同一账号锁。已确认当天成功或已签到后，不重复发送命令。
- 命令发送前保存执行状态，发送后保存消息 ID；最多等待回复六十秒，并处理回复消息的编辑。奖励可为正数、零或负数，不用旧余额估算奖励。
- 登录阶段支持 Telegram 的数据中心跳转；此处理仅用于取得登录验证码，不开启签到命令的自动重发。
- 未绑定、授权失效、人工验证或未知回复会暂停自动签到。只有明确尚未发送命令的临时网络错误允许有限重试；Telegram 限流按返回等待时间执行。
- 超时后先到 Telegram 查看，再点击工具箱的 **签到** 核对先前回复；此时只读取回复，不重放旧命令。待确认期间资料查询和开启自动签到会被拒绝，以免干扰回复定位。
- 如果核对的是前一天的请求，会明确提示日期，不将旧奖励记入今天。确认旧请求后，再点击一次签到执行当天任务。
- 已联调运气签到的“大奖 8.1x，+32 积分（当前 2921，连续 2 天）”回复格式，倍率不作为奖励数值。其他无法识别的回复仍须通过脱敏样例补齐规则，不能把“操作成功”等泛化文本当作签到成功。

## 凭据与备份

`api_hash` 和 StringSession 授权会话使用项目现有加密机制保存在数据库中。管理员编辑弹窗会读取并直接展示已保存的 api_hash 和手机号，手机号也会保存到数据库；会话不通过接口返回明文。验证码、两步验证密码和临时登录状态仅用于内存中的登录流程；流程十分钟过期，服务重启后重新开始。凭据不进入子进程命令行或日志。

备份数据库时同步保留项目数据目录中的加密密钥，或保留配置的 `PUBLIC_CHECKIN_ENCRYPTION_KEY` / `ENCRYPTION_KEY`。**断开本地授权**只清除工具箱中的会话，不结束 Telegram 服务器端会话；若需撤销设备授权，在 Telegram **设置 → 设备**中结束对应会话。

迁移 `0029_dian115_telegram.sql` 保留原账号 ID、积分和历史日志，清空废弃 Cookie/密码并关闭旧账号的自动签到。恢复旧版需还原升级前的数据库备份，不能仅回退镜像后直接重用旧登录凭据。

## 本地开发

镜像已包含 Python 虚拟环境和固定版本的 Telethon / python-socks，不再安装 Camoufox 浏览器。

Windows 开发环境可执行：

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements-telegram.txt
$env:DIAN115_PYTHON = (Resolve-Path '.venv/Scripts/python.exe').Path
npm run dev:server
```

Linux 开发环境设置 `DIAN115_PYTHON` 为已安装这些依赖的 Python 路径即可。启用代理时，Telegram 支持带显式端口的 HTTP 或 SOCKS5 代理；不支持将 HTTPS 代理 URL 直接交给 Telethon。

验证命令：

```powershell
npm run test:checkin
python tests/telegram_checkin_test.py
npm run typecheck
npm run build
```

测试使用模拟账号和回复，不登录真实 Telegram，也不向官方机器人发送消息。上线按 `DEPLOY_LITE.md` 的固定 tag、审核和备份流程执行。
