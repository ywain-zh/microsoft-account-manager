"""Private JSON-lines bridge. Sessions and credentials only travel through stdin/stdout."""
import asyncio
import json
import re
import sys
import time
from urllib.parse import urlparse, unquote

BOT = 'madowchat_bot'
COMMANDS = {'/qd', '/lqd', '/me', '/balance', '/zp 20'}


def emit(value):
    print(json.dumps(value, ensure_ascii=False), flush=True)


async def boundary(value):
    emit(value)
    ack = await asyncio.to_thread(sys.stdin.readline)
    if not ack or not json.loads(ack).get('ack'):
        raise RuntimeError('ack_missing')


def proxy_config(value):
    if not value:
        return None
    import python_socks
    url = urlparse(value)
    types = {'http': python_socks.ProxyType.HTTP, 'socks5': python_socks.ProxyType.SOCKS5}
    if url.scheme not in types or not url.hostname or not url.port:
        raise ValueError('proxy_invalid')
    return {'proxy_type': types[url.scheme], 'addr': url.hostname, 'port': url.port,
            'username': unquote(url.username) if url.username else None,
            'password': unquote(url.password) if url.password else None, 'rdns': True}


async def main(data):
    from telethon import TelegramClient, errors, functions, types
    from telethon.sessions import StringSession
    session = StringSession(data.get('session') or '')
    client = TelegramClient(session, int(data['apiId']), data['apiHash'],
                            proxy=proxy_config(data.get('proxyUrl')),
                            connection_retries=0, request_retries=0, flood_sleep_threshold=0,
                            timeout=15, auto_reconnect=False, raise_last_call_error=True)
    send_started = False
    try:
        await client.connect()
        action = data['action']
        if action == 'login_start':
            # Telethon switches DC before raising a migration error when request_retries=0.
            # Continue only this pre-login redirect; never enable retries for bot commands.
            for redirect in range(3):
                try:
                    code = await client(functions.auth.SendCodeRequest(
                        data['phone'], int(data['apiId']), data['apiHash'], types.CodeSettings()))
                    break
                except (errors.PhoneMigrateError, errors.NetworkMigrateError):
                    if redirect == 2:
                        raise
            if isinstance(code, types.auth.SentCodePaymentRequired):
                emit({'ok': False, 'code': 'login_payment_required',
                      'message': 'Telegram 要求登录付费验证，请先在官方客户端处理登录要求', 'sent': False})
                return
            if isinstance(code, types.auth.SentCodeSuccess):
                action = 'status'
            elif getattr(code, 'phone_code_hash', None):
                emit({'ok': True, 'step': 'code', 'session': client.session.save(), 'phoneCodeHash': code.phone_code_hash})
                return
            else:
                emit({'ok': False, 'code': 'login_response_unsupported',
                      'message': 'Telegram 返回了未支持的登录验证方式，请先在官方客户端检查', 'sent': False})
                return
        if action == 'login_code':
            try:
                await client.sign_in(phone=data['phone'], code=data['code'], phone_code_hash=data['phoneCodeHash'])
            except errors.SessionPasswordNeededError:
                emit({'ok': True, 'step': 'password', 'session': client.session.save()})
                return
        elif action == 'login_password':
            await client.sign_in(password=data['password'])
        if not await client.is_user_authorized():
            emit({'ok': False, 'code': 'unauthorized', 'message': 'Telegram 授权已失效，请重新连接', 'sent': False})
            return
        me = await client.get_me()
        if data.get('expectedUserId') and str(me.id) != data['expectedUserId']:
            emit({'ok': False, 'code': 'identity_mismatch', 'message': 'Telegram 会话与保存的账号身份不一致，请重新连接', 'sent': False})
            return
        if action in ('login_code', 'login_password', 'status'):
            emit({'ok': True, 'step': 'connected', 'session': client.session.save(),
                  'userId': str(me.id), 'username': me.username or me.first_name or str(me.id),
                  'phone': '+' + getattr(me, 'phone', '').lstrip('+') if getattr(me, 'phone', '') else data.get('phone', '')})
            return
        # Bot identity is fixed and resolved afresh; never send to an arbitrary recipient.
        bot = await client.get_entity(BOT)
        if not bot.bot or (bot.username or '').lower() != BOT:
            emit({'ok': False, 'code': 'bot_invalid', 'message': '官方机器人身份无法确认', 'sent': False})
            return
        if action == 'wheel_history':
            rows = sorted(await client.get_messages(bot, limit=100), key=lambda m: m.id)
            start = int(data['startedAt'])
            end_time = int(data['endedAt'])
            history = []
            for target in rows:
                if not target.out or not re.fullmatch(r'/zp(?:\s+(?:5|10|20))?', (target.raw_text or '').strip()):
                    continue
                next_out = next((m.id for m in rows if m.out and m.id > target.id), float('inf'))
                replies = [m for m in rows if not m.out and m.sender_id == bot.id and m.id > target.id
                           and (m.reply_to_msg_id == target.id or (not m.reply_to_msg_id and m.id < next_out))]
                if not (start <= int(target.date.timestamp()) < end_time or any(start <= int(m.date.timestamp()) < end_time for m in replies)):
                    continue
                history.append({'command': target.raw_text.strip(), 'messageId': target.id, 'baselineId': target.id - 1,
                                'startedAt': int(target.date.timestamp()), 'messages': [{'id': m.id, 'text': m.raw_text or '', 'createdAt': int(m.date.timestamp())} for m in replies]})
            emit({'ok': True, 'wheelHistory': history})
            return
        baseline = data.get('baselineId')
        message_id = data.get('messageId')
        if action == 'command':
            command = data['command']
            if command not in COMMANDS:
                raise ValueError('command_invalid')
            latest = await client.get_messages(bot, limit=1)
            baseline = latest[0].id if latest else 0
            await boundary({'event': 'ready', 'baselineId': baseline})
            send_started = True
            sent = await client.send_message(bot, command)
            message_id = sent.id
            await boundary({'event': 'sent', 'messageId': message_id})
        elif action != 'reconcile':
            raise ValueError('action_invalid')
        # Missing pre-send boundary means a crash happened before message dispatch.
        if baseline is None:
            emit({'ok': True, 'messages': []})
            return
        async def collect():
            rows = await client.get_messages(bot, limit=100, min_id=int(baseline))
            rows = sorted(rows, key=lambda m: m.id)
            target = message_id
            if target is None:
                target = next((m.id for m in rows if m.out and m.raw_text == data.get('command')), None)
            if target is None:
                return []
            end = next((m.id for m in rows if m.out and m.id > target), float('inf'))
            return [{'id': m.id, 'text': m.raw_text or '', 'createdAt': int(m.date.timestamp())} for m in rows
                    if not m.out and m.sender_id == bot.id and target < m.id
                    and (m.reply_to_msg_id == target or (not m.reply_to_msg_id and m.id < end))]
        deadline = time.monotonic() + (60 if action == 'command' else 0)
        rows = []
        while True:
            rows = await collect()
            # Continue polling processing replies so later edits/final messages are included.
            if data.get('command') == '/zp 20':
                final = any((re.search(r'转盘\s*\d+\s*连抽完成', m['text']) and all(word in m['text'] for word in ('本次消耗', '积分奖励', '当前余额', '今日已用')))
                            or re.search(r'转盘.*(?:已用完|额度耗尽|次数用尽|次数上限)|积分不足|余额不足|未绑定|验证码|禁止转盘|权限不足', m['text']) for m in rows)
            else:
                final = any(re.search(r'(?:普通|运气|幸运)签到\s*[:：][^\r\n]*?[+-][\d,，]+\s*积分\s*[（(]\s*当前', m['text'])
                            or any(word in m['text'] for word in ('签到成功', '签到完成', '已签到', '已签过', '已经签到', '空签', '倒霉签', '未绑定', '先绑定', '验证码', '失败', '余额', '积分：', '积分:')) for m in rows)
            if final or time.monotonic() >= deadline:
                break
            await asyncio.sleep(2)
        emit({'ok': True, 'messages': rows})
    except errors.FloodWaitError as exc:
        emit({'ok': False, 'code': 'flood_wait', 'message': 'Telegram 要求等待后再操作', 'retryAfter': exc.seconds, 'sent': send_started})
    except (errors.PhoneMigrateError, errors.NetworkMigrateError):
        emit({'ok': False, 'code': 'dc_migrate_failed', 'message': 'Telegram 登录数据中心跳转未完成，请稍后重新连接', 'sent': False})
    except errors.ApiIdInvalidError:
        emit({'ok': False, 'code': 'api_credentials_invalid', 'message': 'Telegram api_id 或 api_hash 无效，请核对应用配置', 'sent': False})
    except errors.PhoneNumberInvalidError:
        emit({'ok': False, 'code': 'phone_invalid', 'message': 'Telegram 手机号格式无效，请填写国际区号和完整号码', 'sent': False})
    except errors.PhoneNumberBannedError:
        emit({'ok': False, 'code': 'phone_banned', 'message': 'Telegram 已限制此手机号登录，请在官方客户端检查账号状态', 'sent': False})
    except errors.AuthRestartError:
        emit({'ok': False, 'code': 'auth_restart', 'message': 'Telegram 要求重新开始登录，请稍后重新连接', 'sent': False})
    except (errors.PhoneCodeInvalidError, errors.PhoneCodeEmptyError):
        emit({'ok': False, 'code': 'code_invalid', 'message': '验证码错误，请检查 Telegram 官方消息'})
    except errors.PhoneCodeExpiredError:
        emit({'ok': False, 'code': 'code_expired', 'message': '验证码已过期，请重新连接'})
    except errors.PasswordHashInvalidError:
        emit({'ok': False, 'code': 'password_invalid', 'message': '两步验证密码错误'})
    except (errors.AuthKeyUnregisteredError, errors.SessionRevokedError, errors.UserDeactivatedError):
        emit({'ok': False, 'code': 'unauthorized', 'message': 'Telegram 授权已失效，请重新连接', 'sent': send_started})
    except (ConnectionError, OSError, asyncio.TimeoutError):
        emit({'ok': False, 'code': 'network', 'message': 'Telegram 连接失败', 'sent': send_started})
    except errors.RPCError as exc:
        emit({'ok': False, 'code': 'telegram_rpc_error', 'errorType': type(exc).__name__,
              'message': 'Telegram 拒绝了当前请求，请检查账号状态和接口权限', 'sent': send_started})
    except Exception:
        emit({'ok': False, 'code': 'telegram_error', 'message': 'Telegram 请求失败，请检查账号、API 配置和代理', 'sent': send_started})
    finally:
        await client.disconnect()


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    try:
        data = json.loads(sys.stdin.readline())
        asyncio.run(main(data))
    except ImportError:
        emit({'ok': False, 'code': 'dependency_missing', 'message': '请安装 requirements-telegram.txt 中的依赖', 'sent': False})
    except Exception:
        emit({'ok': False, 'code': 'worker_error', 'message': 'Telegram 组件无法执行，请检查运行环境'})
