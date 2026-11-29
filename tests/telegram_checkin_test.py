"""Exercise the real Python bridge with a fake Telegram transport; no account/network."""
import asyncio
import datetime
import importlib.util
import io
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('bridge', Path(__file__).resolve().parents[1] / 'server/runtime/telegram_checkin.py')
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


def msg(id, text, out=False, sender_id=999, reply=None, timestamp=1795917600):
    return types.SimpleNamespace(id=id, raw_text=text, out=out, sender_id=sender_id, reply_to_msg_id=reply,
                                 date=datetime.datetime.fromtimestamp(timestamp, datetime.timezone.utc))


class BridgeTests(unittest.TestCase):
    def setUp(self):
        self.output = []
        self.sent = []
        self.queries = 0
        self.rows = [msg(7, '/lqd', True), msg(8, '运气签到成功！+3 积分', reply=7)]
        self.authorized = True
        self.fail = None
        self.two_factor = False
        self.edited = False
        self.login_requests = 0
        self.login_migrations = 0
        self.login_result = None
        test = self
        names = ['FloodWaitError', 'PhoneCodeInvalidError', 'PhoneCodeEmptyError', 'PhoneCodeExpiredError',
                 'PasswordHashInvalidError', 'AuthKeyUnregisteredError', 'SessionRevokedError',
                 'UserDeactivatedError', 'SessionPasswordNeededError', 'PhoneMigrateError',
                 'NetworkMigrateError', 'ApiIdInvalidError', 'PhoneNumberInvalidError',
                 'PhoneNumberBannedError', 'AuthRestartError', 'RPCError']
        self.errors = types.SimpleNamespace(**{name: type(name, (Exception,), {}) for name in names})

        class Session:
            def __init__(self, value): self.value = value; self.dc_id = 2
            def save(self): return 'private-session'

        class Client:
            def __init__(self, session, *args, **kwargs):
                self.session = session
                test.client_options = kwargs
            async def __call__(self, request):
                test.login_requests += 1
                if test.login_migrations:
                    test.login_migrations -= 1
                    self.session.dc_id = 4
                    error = test.errors.PhoneMigrateError()
                    error.new_dc = 4
                    raise error
                return test.login_result or types.SimpleNamespace(phone_code_hash='ephemeral')
            async def connect(self):
                if test.fail: raise test.fail
            async def disconnect(self): pass
            async def is_user_authorized(self): return test.authorized
            async def get_me(self): return types.SimpleNamespace(id=42, username='test_user')
            async def get_entity(self, name):
                assert name == 'madowchat_bot'
                return types.SimpleNamespace(id=999, bot=True, username='madowchat_bot')
            async def send_code_request(self, phone): return types.SimpleNamespace(phone_code_hash='ephemeral')
            async def sign_in(self, **kwargs):
                if test.two_factor and 'code' in kwargs: raise test.errors.SessionPasswordNeededError()
            async def send_message(self, bot, command): test.sent.append(command); return types.SimpleNamespace(id=7)
            async def get_messages(self, bot, **kwargs):
                if kwargs['limit'] == 1: return [msg(6, 'old response')]
                test.queries += 1
                if test.edited and test.queries == 1: return [msg(7, '/lqd', True), msg(8, '正在处理')]
                return test.rows

        self.telegram_types = types.SimpleNamespace(auth=types.SimpleNamespace(
            SentCodePaymentRequired=type('SentCodePaymentRequired', (), {}),
            SentCodeSuccess=type('SentCodeSuccess', (), {})))
        functions = types.SimpleNamespace(auth=types.SimpleNamespace(
            SendCodeRequest=lambda *args: types.SimpleNamespace()),)
        self.modules = {'telethon': types.SimpleNamespace(TelegramClient=Client, errors=self.errors,
                        functions=functions, types=types.SimpleNamespace(
                            auth=self.telegram_types.auth, CodeSettings=lambda: types.SimpleNamespace())),
                        'telethon.sessions': types.SimpleNamespace(StringSession=Session)}

    def call(self, action='command', **kwargs):
        data = {'action': action, 'apiId': 12345, 'apiHash': 'a' * 32, 'command': '/lqd', 'session': 'private-session', **kwargs}
        async def no_sleep(_): pass
        with patch.dict(sys.modules, self.modules), patch.object(bridge, 'emit', self.output.append), \
                patch.object(sys, 'stdin', io.StringIO('{"ack":true}\n{"ack":true}\n')), \
                patch.object(bridge.asyncio, 'sleep', no_sleep):
            asyncio.run(bridge.main(data))

    def test_send_boundaries_precede_result(self):
        self.call()
        self.assertEqual(self.sent, ['/lqd'])
        self.assertEqual([x.get('event') for x in self.output], ['ready', 'sent', None])
        self.assertEqual(self.output[-1]['messages'][0]['id'], 8)

    def test_recovery_never_sends_and_ignores_wrong_reply_or_next_command(self):
        self.rows += [msg(9, '签到成功 unrelated', reply=4), msg(10, '/me', True), msg(11, '积分：200')]
        self.call('reconcile', baselineId=6, messageId=7)
        self.assertEqual(self.sent, [])
        self.assertEqual([x['id'] for x in self.output[-1]['messages']], [8])

    def test_recovery_without_message_id_finds_outgoing_command(self):
        self.call('reconcile', baselineId=6)
        self.assertEqual(self.sent, [])
        self.assertEqual(self.output[-1]['messages'][0]['id'], 8)

    def test_explicit_late_reply_is_kept_after_the_next_outgoing_command(self):
        self.rows = [msg(7, '/zp 20', True), msg(9, '/me', True), msg(10, '转盘结果', reply=7), msg(11, '资料', reply=9)]
        self.call('reconcile', command='/zp 20', baselineId=6, messageId=7)
        self.assertEqual(self.sent, [])
        self.assertEqual([m['id'] for m in self.output[-1]['messages']], [10])

    def test_wheel_history_reads_manual_requests_without_dispatch(self):
        self.rows = [msg(7, '/zp 20', True), msg(8, '转盘 20连抽完成', reply=7)]
        self.call('wheel_history', startedAt=1795917600-100, endedAt=1795917600+100)
        self.assertEqual(self.sent, [])
        self.assertEqual(self.output[-1]['wheelHistory'][0]['messageId'], 7)
        self.assertEqual(self.output[-1]['wheelHistory'][0]['messages'][0]['id'], 8)

    def test_wheel_command_waits_for_the_complete_summary(self):
        self.rows = [msg(7, '/zp 20', True), msg(8, '🎡 转盘 20连抽完成（实际 20 次）\n本次消耗：100 积分\n积分奖励：+92\n当前余额：<b>2913</b>\n今日已用：20/20', reply=7)]
        self.call(command='/zp 20')
        self.assertEqual(self.sent, ['/zp 20'])
        self.assertEqual(self.queries, 1)

    def test_processing_message_edit_is_observed(self):
        self.edited = True
        self.call()
        self.assertEqual(self.queries, 2)
        self.assertIn('签到成功', self.output[-1]['messages'][0]['text'])

    def test_new_lucky_reply_is_final_without_waiting_for_timeout(self):
        self.rows = [msg(7, '/lqd', True), msg(8, '🍀 运气签到：大奖 8.1x，+32 积分（当前 2921，连续 2 天）', reply=7)]
        self.call()
        self.assertEqual(self.queries, 1)
        self.assertEqual(self.sent, ['/lqd'])

    def test_missing_boundary_does_not_send(self):
        self.call('reconcile')
        self.assertEqual(self.output[-1]['messages'], [])
        self.assertEqual(self.sent, [])

    def test_auth_failure_prevents_command(self):
        self.authorized = False
        self.call()
        self.assertEqual(self.output[-1]['code'], 'unauthorized')
        self.assertFalse(self.output[-1]['sent'])

    def test_identity_mismatch_never_sends(self):
        self.call(expectedUserId='99999')
        self.assertEqual(self.output[-1]['code'], 'identity_mismatch')
        self.assertEqual(self.sent, [])

    def test_network_failure_before_send_is_explicit(self):
        self.fail = ConnectionError('private-sensitive-error')
        self.call()
        self.assertEqual(self.output[-1]['code'], 'network')
        self.assertFalse(self.output[-1]['sent'])
        self.assertNotIn('private-sensitive-error', str(self.output))

    def test_two_factor_flow(self):
        self.two_factor = True
        self.call('login_code', phone='+10000000000', code='12345', phoneCodeHash='ephemeral')
        self.assertEqual(self.output[-1]['step'], 'password')
        self.call('login_password', password='test-password')
        self.assertEqual(self.output[-1]['step'], 'connected')

    def test_login_follows_dc_migration_without_enabling_command_retries(self):
        self.login_migrations = 1
        self.call('login_start', phone='+10000000000')
        self.assertEqual(self.login_requests, 2)
        self.assertEqual(self.output[-1]['step'], 'code')
        self.assertEqual(self.client_options['request_retries'], 0)
        self.assertTrue(self.client_options['raise_last_call_error'])
        self.assertEqual(self.sent, [])

    def test_repeated_login_dc_migration_stops(self):
        self.login_migrations = 3
        self.call('login_start', phone='+10000000000')
        self.assertEqual(self.login_requests, 3)
        self.assertEqual(self.output[-1]['code'], 'dc_migrate_failed')
        self.assertFalse(self.output[-1]['sent'])

    def test_login_payment_response_is_reported_without_retry(self):
        self.login_result = self.telegram_types.auth.SentCodePaymentRequired()
        self.call('login_start', phone='+10000000000')
        self.assertEqual(self.login_requests, 1)
        self.assertEqual(self.output[-1]['code'], 'login_payment_required')
        self.assertNotIn('session', self.output[-1])

    def test_no_ack_never_dispatches(self):
        data = {'action': 'command', 'apiId': 12345, 'apiHash': 'a' * 32, 'command': '/qd'}
        with patch.dict(sys.modules, self.modules), patch.object(bridge, 'emit', self.output.append), patch.object(sys, 'stdin', io.StringIO('')):
            asyncio.run(bridge.main(data))
        self.assertEqual(self.sent, [])
        self.assertEqual(self.output[-1]['code'], 'telegram_error')


if __name__ == '__main__':
    unittest.main()
