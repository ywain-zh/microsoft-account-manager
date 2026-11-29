import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Hono } from 'hono';
import { SQLiteD1Database } from '../server/runtime/sqlite-d1.ts';
import {
  registerDian115CheckinRoutes,
  runDian115CheckinForAccount,
  dian115CheckinTestHooks,
} from '../server/runtime/dian115-checkin.ts';
import { parseMadreelReply } from '../server/runtime/telegram-checkin.ts';
import { schedulerAccountDependencies } from '../server/runtime/checkin-scheduler-accounts.ts';

process.env.PUBLIC_CHECKIN_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
function fixture(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'telegram-checkin-'));
  const db = new SQLiteD1Database(join(dir, 'test.db'));
  db.raw.exec('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);');
  for (const name of [
    '0017_public_checkin.sql',
    '0026_dian115_checkin.sql',
    '0027_dian115_password_auth.sql',
    '0029_dian115_telegram.sql',
    '0030_dian115_telegram_phone.sql',
    '0031_dian115_wheel.sql',
  ])
    db.raw.exec(readFileSync(join(process.cwd(), 'migrations', name), 'utf8'));
  const app = new Hono<any>();
  registerDian115CheckinRoutes(app);
  const calls: string[] = [];
  let reply = '运气签到成功！获得 -3 积分，当前积分：97';
  let profileReply = '当前积分：97';
  let wheelReply = '转盘 20连抽完成（实际 20 次）\n本次消耗：100 积分\n积分奖励：+92\n当前余额：2913\n今日已用：20/20';
  const commands: string[] = [];
  let now = 1795917600;
  let codeError = false;
  let twoFactor = false;
  dian115CheckinTestHooks.setNow(() => now);
  dian115CheckinTestHooks.setWorker(async (input, event) => {
    calls.push(input.action);
    if(input.action==='wheel_history')return {ok:true,wheelHistory:[]};
    if(input.command==='/zp 20'){
      if(input.action==='command'){commands.push(input.command);await event?.({event:'ready',baselineId:8});await event?.({event:'sent',messageId:9});}
      return {ok:true,messages:wheelReply?[{id:10,text:wheelReply}]:[]};
    }
    if (input.action === 'login_start')
      return { ok: true, step: 'code', session: 'partial-session', phoneCodeHash: 'ephemeral-code-hash' };
    if (input.action === 'login_code') {
      if (codeError) return { ok: false, code: 'code_invalid', message: '验证码错误' };
      if (twoFactor) return { ok: true, step: 'password', session: 'partial-session' };
    }
    if (['login_code', 'login_password', 'status'].includes(input.action))
      return {
        ok: true,
        step: 'connected',
        session: 'secret-authorized-session',
        userId: '1234',
        username: 'test_user',
      };
    if (input.action === 'reconcile') return { ok: true, messages: reply ? [{ id: 8, text: reply }] : [] };
    if (input.action === 'command') {
      commands.push(input.command || '');
      await event?.({ event: 'ready', baselineId: 6 });
      await event?.({ event: 'sent', messageId: 7 });
      return {
        ok: true,
        messages: reply
          ? [
              {
                id: 8,
                text: input.command === '/me' || input.command === '/balance' ? profileReply : reply,
              },
            ]
          : [],
      };
    }
    return { ok: true };
  });
  t.after(() => {
    dian115CheckinTestHooks.reset();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function req(path: string, body?: unknown, method = 'POST') {
    const res = await app.request(
      'http://localhost/api/public-checkin/dian115' + path,
      {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { DB: db },
    );
    const responseText = await res.text();
    let data: any = null;
    try {
      data = responseText ? JSON.parse(responseText) : null;
    } catch {
      data = { message: responseText };
    }
    return { status: res.status, data };
  }
  async function create() {
    const created = await req('/accounts', {
      label: 'dian115-zys_1000@163.com',
      apiId: 12345,
      apiHash: 'a'.repeat(32),
      checkinMode: 'lucky',
    });
    assert.equal(created.status, 201);
    return created.data.id as number;
  }
  async function connect(id: number) {
    await req(`/accounts/${id}/telegram/start`, { phone: '+8613800000000' });
    const res = await req(`/accounts/${id}/telegram/code`, { code: '12345' });
    if (res.data.step === 'password')
      await req(`/accounts/${id}/telegram/password`, { password: 'private-password' });
    await req(`/accounts/${id}`, { checkinEnabled: true }, 'PUT');
  }
  return {
    db,
    req,
    create,
    connect,
    calls,
    commands,
    setReply: (v: string) => (reply = v),
    setProfileReply: (v: string) => (profileReply = v),
    setWheelReply:(v:string)=>wheelReply=v,
    advance: (v: number) => (now += v),
    invalidCode: () => (codeError = true),
    requirePassword: () => (twoFactor = true),
  };
}

test('configuration saves without login or secret disclosure', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  assert.deepEqual(f.calls, []);
  const account = (await f.req('/accounts', undefined, 'GET')).data[0];
  assert.equal(account.credentialType, 'telegram');
  assert.equal(account.checkinEnabled, false);
  assert.equal(account.apiHashConfigured, true);
  assert.equal('apiHash' in account, false);
  const raw = f.db.raw.prepare('SELECT * FROM dian115_checkin_accounts WHERE id = ?').get(id) as any;
  assert.ok(!raw.telegram_api_hash_data.includes('a'.repeat(32)));
  assert.equal(raw.cookie_data, '');
  assert.equal((await f.req(`/accounts/${id}/credential`, undefined, 'GET')).data.apiHashConfigured, true);
  assert.equal('session' in account, false);
});

test('daily workflow signs first then runs wheel without mixing rewards',async t=>{
  const f=fixture(t);const id=await f.create();await f.connect(id);await f.req(`/accounts/${id}`,{wheelEnabled:true},'PUT');
  const result=await runDian115CheckinForAccount(f.db,id,'manual');
  assert.equal(result.result.success,true);assert.equal(result.result.reward,-3);assert.equal(result.result.wheel?.reward,92);assert.equal(result.result.wheel?.cost,100);assert.equal(result.result.balanceAfter,2913);
  assert.deepEqual(f.commands,['/lqd','/zp 20']);
  await runDian115CheckinForAccount(f.db,id,'manual');assert.deepEqual(f.commands,['/lqd','/zp 20']);
});

test('scheduler does not skip pending wheel when sign is already confirmed',async t=>{
  const f=fixture(t);const id=await f.create();await f.connect(id);await runDian115CheckinForAccount(f.db,id,'manual');
  await f.req(`/accounts/${id}`,{wheelEnabled:true},'PUT');
  const deps=schedulerAccountDependencies(f.db);const a={provider:'dian115' as const,accountId:id,label:'test',siteName:'dian115'};
  assert.equal((await deps.inspect(a,'2026-11-29','Asia/Shanghai')).success,undefined);
  await deps.execute(a);
  assert.ok((await deps.inspect(a,'2026-11-29','Asia/Shanghai')).success);
  assert.deepEqual(f.commands,['/lqd','/zp 20']);
});

test('wheel failure preserves successful sign and does not replay either command',async t=>{
  const f=fixture(t);const id=await f.create();await f.connect(id);await f.req(`/accounts/${id}`,{wheelEnabled:true},'PUT');f.setWheelReply('处理中');
  const result=await runDian115CheckinForAccount(f.db,id,'manual');assert.equal(result.result.success,false);assert.equal(result.result.retryable,false);
  assert.equal((await f.req('/accounts',undefined,'GET')).data[0].lastStatus,'success');
  assert.equal((await f.req(`/accounts/${id}/test`)).data.success,false);
  f.setWheelReply('转盘 20连抽完成（实际 20 次）\n本次消耗：100 积分\n积分奖励：+92\n当前余额：2913\n今日已用：20/20');
  assert.equal((await runDian115CheckinForAccount(f.db,id,'manual')).result.success,true);
  assert.deepEqual(f.commands,['/lqd','/zp 20']);
});

test('a paused uncertain wheel does not block next-day scheduled sign-in',async t=>{
  const f=fixture(t);const id=await f.create();await f.connect(id);await f.req(`/accounts/${id}`,{wheelEnabled:true},'PUT');f.setWheelReply('处理中');
  await runDian115CheckinForAccount(f.db,id,'manual');
  f.advance(86400);
  const next=await runDian115CheckinForAccount(f.db,id,'scheduler');
  assert.equal(next.result.success,true);
  assert.deepEqual(f.commands,['/lqd','/zp 20','/lqd']);
});

test('wheel is never dispatched when the sign-in failed',async t=>{
  const f=fixture(t);const id=await f.create();await f.connect(id);await f.req(`/accounts/${id}`,{wheelEnabled:true},'PUT');f.setReply('请先绑定门户账号');
  const result=await runDian115CheckinForAccount(f.db,id,'manual');
  assert.equal(result.result.success,false);assert.deepEqual(f.commands,['/lqd']);
});

test('changing the proxy preserves the authorized session and auto checkin', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  const before = f.db.raw.prepare('SELECT telegram_session_data FROM dian115_checkin_accounts WHERE id=?').get(id) as any;
  const calls = f.calls.length;
  const changed = await f.req(`/accounts/${id}`, { useProxy: true }, 'PUT');
  assert.equal(changed.data.telegramConnected, true);
  assert.equal(changed.data.checkinEnabled, true);
  const direct = await f.req(`/accounts/${id}`, { useProxy: false }, 'PUT');
  assert.equal(direct.data.telegramConnected, true);
  assert.equal(direct.data.useProxy, false);
  assert.equal(f.calls.length, calls);
  const after = f.db.raw.prepare('SELECT telegram_session_data FROM dian115_checkin_accounts WHERE id=?').get(id) as any;
  assert.equal(after.telegram_session_data, before.telegram_session_data);
});

test('editing returns saved api_hash and phone while session stays private', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.req(`/accounts/${id}`, { phone: '+86 13800000000' }, 'PUT');
  const credential = (await f.req(`/accounts/${id}/credential`, undefined, 'GET')).data;
  assert.equal(credential.apiHash, 'a'.repeat(32));
  assert.equal(credential.phone, '+8613800000000');
  assert.equal('session' in credential, false);
  const row = f.db.raw.prepare('SELECT telegram_phone,telegram_api_hash_data FROM dian115_checkin_accounts WHERE id=?').get(id) as any;
  assert.equal(row.telegram_phone, credential.phone);
  assert.ok(!row.telegram_api_hash_data.includes(credential.apiHash));
});

test('authorized login persists the phone but not the verification code', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  const account = (await f.req('/accounts', undefined, 'GET')).data[0];
  assert.equal(account.telegramPhone, '+8613800000000');
  const status = (await f.req(`/accounts/${id}/telegram/status`, undefined, 'GET')).data;
  assert.equal(status.phone, account.telegramPhone);
  assert.ok(!JSON.stringify(f.db.raw.prepare('SELECT * FROM dian115_checkin_accounts').all()).includes('ephemeral-code-hash'));
});

test('changing application credentials still retires the existing authorization', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  const changed = await f.req(`/accounts/${id}`, { apiHash: 'b'.repeat(32) }, 'PUT');
  assert.equal(changed.data.telegramConnected, false);
  assert.equal(changed.data.checkinEnabled, false);
});
test('login bad code and expiry never persist transient secrets', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  f.invalidCode();
  await f.req(`/accounts/${id}/telegram/start`, { phone: '+8613800000000' });
  assert.equal((await f.req(`/accounts/${id}/telegram/code`, { code: '55555' })).data.code, 'code_invalid');
  f.advance(601);
  assert.equal((await f.req(`/accounts/${id}/telegram/code`, { code: '55555' })).data.code, 'login_expired');
  dian115CheckinTestHooks.clearPendingLogins();
  assert.equal((await f.req(`/accounts/${id}/telegram/status`, undefined, 'GET')).data.step, 'disconnected');
  const raw = JSON.stringify(f.db.raw.prepare('SELECT * FROM dian115_checkin_accounts').all());
  assert.ok(!raw.includes('55555'));
  assert.ok(!raw.includes('ephemeral-code-hash'));
});
test('two factor stores encrypted session; disconnect preserves account and logs', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  f.requirePassword();
  await f.connect(id);
  const status = await f.req(`/accounts/${id}/telegram/status`, undefined, 'GET');
  assert.equal(status.data.step, 'connected');
  assert.equal(status.data.username, 'test_user');
  const raw = f.db.raw.prepare('SELECT telegram_session_data FROM dian115_checkin_accounts').get() as any;
  assert.ok(!raw.telegram_session_data.includes('secret-authorized-session'));
  await runDian115CheckinForAccount(f.db, id, 'manual');
  await f.req(`/accounts/${id}/telegram/disconnect`);
  assert.equal((await f.req('/accounts', undefined, 'GET')).data[0].checkinEnabled, false);
  assert.equal((f.db.raw.prepare('SELECT count(*) AS n FROM dian115_checkin_logs').get() as any).n, 1);
});
test('checkin keeps negative reward, durable message ID and avoids duplicate send', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  const run = await runDian115CheckinForAccount(f.db, id, 'manual');
  assert.equal(run.result.success, true);
  assert.equal(run.result.reward, -3);
  assert.equal(run.result.balanceAfter, 97);
  const attempt = f.db.raw.prepare('SELECT * FROM dian115_telegram_attempts').get() as any;
  assert.equal(attempt.command, '/lqd');
  assert.equal(attempt.message_id, 7);
  assert.equal(attempt.state, 'confirmed');
  await runDian115CheckinForAccount(f.db, id, 'scheduler');
  assert.equal(f.calls.filter((x) => x === 'command').length, 1);
  assert.equal((await f.req('/accounts', undefined, 'GET')).data[0].todayRewardPoints, -3);
});
test('timeout pauses auto sends; late reply and restart reconcile without replay', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  f.setReply('');
  const first = await runDian115CheckinForAccount(f.db, id, 'manual');
  assert.equal(first.result.retryable, false);
  assert.equal((await f.req('/accounts', undefined, 'GET')).data[0].checkinEnabled, false);
  dian115CheckinTestHooks.clearPendingLogins();
  f.setReply('今日已签到');
  assert.equal((await runDian115CheckinForAccount(f.db, id, 'manual')).result.success, true);
  assert.equal(f.calls.filter((x) => x === 'command').length, 1);
  assert.ok(f.calls.includes('reconcile'));
});
test('profile uses harmless command; unbound reply pauses', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  assert.equal((await f.req(`/accounts/${id}/test`)).data.points, 97);
  assert.equal((f.db.raw.prepare('SELECT count(*) AS n FROM dian115_telegram_attempts').get() as any).n, 0);
  f.setReply('请先绑定门户账号');
  assert.equal((await runDian115CheckinForAccount(f.db, id, 'manual')).result.retryable, false);
  assert.equal((await f.req('/accounts', undefined, 'GET')).data[0].checkinEnabled, false);
});

test('a profile failure does not overwrite a confirmed checkin result', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  await runDian115CheckinForAccount(f.db, id, 'manual');
  f.setProfileReply('未知资料回复');
  assert.equal((await f.req(`/accounts/${id}/test`)).data.success, false);
  const failed = (await f.req('/accounts', undefined, 'GET')).data[0];
  assert.equal(failed.status, 'error');
  assert.equal(failed.lastStatus, 'success');
  f.setProfileReply('积分：97');
  assert.equal((await f.req(`/accounts/${id}/test`)).data.success, true);
  const restored = (await f.req('/accounts', undefined, 'GET')).data[0];
  assert.equal(restored.status, 'active');
  assert.equal(restored.lastStatus, 'success');
  assert.equal(restored.lastError, null);
});

test('successful profile refresh repairs stale failure metadata from old versions', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  await runDian115CheckinForAccount(f.db, id, 'manual');
  f.db.raw.prepare("UPDATE dian115_checkin_accounts SET last_status='failed',last_message='旧资料错误' WHERE id=?").run(id);
  await f.req(`/accounts/${id}/test`);
  const account = (await f.req('/accounts', undefined, 'GET')).data[0];
  assert.equal(account.lastStatus, 'success');
  assert.match(account.lastMessage, /签到成功/);
  assert.equal(f.calls.filter(x => x === 'command').length, 2);
});
test('parser requires explicit success and preserves signed rewards', () => {
  assert.equal(parseMadreelReply('签到失败，请重新登录', 'checkin').outcome, 'blocked');
  assert.equal(parseMadreelReply('操作成功', 'checkin').outcome, 'unknown');
  assert.equal(parseMadreelReply('签到完成，本次空签', 'checkin').reward, 0);
  assert.equal(parseMadreelReply('签到完成，倒霉签 -5 积分', 'checkin').reward, -5);
  assert.equal(parseMadreelReply('今天已经签到过了', 'checkin').outcome, 'repeat');
  assert.equal(parseMadreelReply('余额：1,234 积分', 'profile').points, 1234);
  assert.equal(parseMadreelReply('💰 当前积分: <b>2921</b>', 'profile').outcome, 'profile');
  assert.equal(parseMadreelReply('💰 当前积分: <b>2921</b>', 'profile').points, 2921);
});

test('parses current MADREEL lucky payout format without treating multipliers as rewards', () => {
  for (const [text, reward, points] of [
    ['🍀 运气签到：大奖 8.1x，+32 积分（当前 2921，连续 2 天）', 32, 2921],
    ['🍀 运气签到：小奖 0.5x，-2 积分（当前 2887，连续 2 天）', -2, 2887],
    ['🍀 运气签到：空签 1.0x，+0 积分（当前 2889，连续 2 天）', 0, 2889],
  ] as const) {
    const result = parseMadreelReply(text, 'checkin');
    assert.equal(result.outcome, 'success');
    assert.equal(result.reward, reward);
    assert.equal(result.points, points);
  }
  assert.equal(parseMadreelReply('运气签到：正在处理', 'checkin').outcome, 'unknown');
});

test('reconciles a current lucky payout without sending a second checkin command', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  f.setReply('');
  await runDian115CheckinForAccount(f.db, id, 'manual');
  f.setReply('🍀 运气签到：大奖 8.1x，+32 积分（当前 2921，连续 2 天）');
  const recovered = await runDian115CheckinForAccount(f.db, id, 'manual');
  assert.equal(recovered.result.success, true);
  assert.equal(recovered.result.reward, 32);
  assert.equal(recovered.result.balanceAfter, 2921);
  assert.equal(f.calls.filter(x => x === 'command').length, 1);
  assert.ok(f.calls.includes('reconcile'));
});

test('legacy migration preserves IDs, points and logs, clears credentials and disables sends', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'telegram-legacy-'));
  const db = new SQLiteD1Database(join(dir, 'test.db'));
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  for (const file of ['0026_dian115_checkin.sql', '0027_dian115_password_auth.sql'])
    db.raw.exec(readFileSync(join(process.cwd(), 'migrations', file), 'utf8'));
  db.raw.exec(
    "INSERT INTO dian115_checkin_accounts(id,label,cookie_data,credential_type,password_data,points) VALUES (42,'legacy','old-cookie','password','old-password',887)",
  );
  db.raw.exec(
    "INSERT INTO dian115_checkin_logs(account_id,triggered_by,status,reward) VALUES (42,'manual','success',3)",
  );
  db.raw.exec(readFileSync(join(process.cwd(), 'migrations/0029_dian115_telegram.sql'), 'utf8'));
  const row = db.raw.prepare('SELECT * FROM dian115_checkin_accounts').get() as any;
  assert.equal(row.id, 42);
  assert.equal(row.points, 887);
  assert.equal(row.cookie_data, '');
  assert.equal(row.password_data, null);
  assert.equal(row.checkin_enabled, 0);
  assert.equal((db.raw.prepare('SELECT reward FROM dian115_checkin_logs').get() as any).reward, 3);
});

test('normal command, zero reward and proxy-free API changes are supported', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  await f.req(`/accounts/${id}`, { checkinMode: 'normal' }, 'PUT');
  f.setReply('普通签到成功，奖励 0 积分');
  assert.equal((await runDian115CheckinForAccount(f.db, id, 'manual')).result.reward, 0);
  assert.equal(
    (f.db.raw.prepare('SELECT command FROM dian115_telegram_attempts').get() as any).command,
    '/qd',
  );
  await f.req(`/accounts/${id}`, { apiId: 54321, checkinEnabled: false }, 'PUT');
  assert.equal((await f.req('/accounts', undefined, 'GET')).data[0].telegramConnected, false);
});

test('pre-send network failure is retryable, flood wait is durable and authorization failure pauses', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  dian115CheckinTestHooks.setWorker(async () => ({
    ok: false,
    code: 'network',
    sent: false,
    message: '连接失败',
  }));
  assert.equal((await runDian115CheckinForAccount(f.db, id, 'scheduler')).result.retryable, true);
  assert.equal(
    (f.db.raw.prepare('SELECT state FROM dian115_telegram_attempts').get() as any).state,
    'not_sent',
  );
  dian115CheckinTestHooks.setWorker(async () => ({
    ok: false,
    code: 'flood_wait',
    sent: false,
    retryAfter: 3600,
    message: '等待',
  }));
  const limited = await runDian115CheckinForAccount(f.db, id, 'scheduler');
  assert.equal(limited.result.retryable, true);
  assert.ok(limited.result.retryAt);
  assert.equal(
    (await f.req(`/accounts/${id}/telegram/start`, { phone: '+8613800000000' })).data.code,
    'flood_wait',
  );
  f.advance(3601);
  dian115CheckinTestHooks.setWorker(async () => ({
    ok: false,
    code: 'unauthorized',
    sent: false,
    message: '授权失效',
  }));
  assert.equal((await runDian115CheckinForAccount(f.db, id, 'scheduler')).result.retryable, false);
  const row = (await f.req('/accounts', undefined, 'GET')).data[0];
  assert.equal(row.telegramConnected, false);
  assert.equal(row.checkinEnabled, false);
});

test('mutual exclusion includes profile, login and checkin; pending sends survive process interruption', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  let release!: () => void;
  let started!: () => void;
  const entered = new Promise<void>((r) => (started = r));
  const held = new Promise<void>((r) => (release = r));
  dian115CheckinTestHooks.setWorker(async (input, event) => {
    if (input.action === 'command') {
      await event?.({ event: 'ready', baselineId: 9 });
      await event?.({ event: 'sent', messageId: 10 });
      started();
      await held;
      return { ok: true, messages: [{ id: 11, text: '普通签到成功，奖励 5 积分' }] };
    }
    return { ok: true, messages: [] };
  });
  const running = runDian115CheckinForAccount(f.db, id, 'manual');
  await entered;
  assert.equal((await runDian115CheckinForAccount(f.db, id, 'scheduler')).result.status, 'skipped');
  assert.equal((await f.req(`/accounts/${id}/test`)).status, 409);
  assert.equal((await f.req(`/accounts/${id}/telegram/start`, { phone: '+8613800000000' })).status, 409);
  release();
  await running;
  f.db.raw.exec("UPDATE dian115_telegram_attempts SET state='sent', result_json=NULL");
  const recovered = await runDian115CheckinForAccount(f.db, id, 'manual');
  assert.equal(recovered.result.retryable, false);
});

test('unknown or verification replies cannot be treated as success', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  f.setReply('需要完成验证码');
  const result = await runDian115CheckinForAccount(f.db, id, 'manual');
  assert.equal(result.result.success, false);
  assert.equal(result.result.retryable, false);
  assert.equal((await f.req('/accounts', undefined, 'GET')).data[0].checkinEnabled, false);
});

test('cross-day late reply is repaired before a new command and is not credited to today', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  f.setReply('');
  await runDian115CheckinForAccount(f.db, id, 'manual');
  f.advance(86400);
  f.setReply('运气签到成功，奖励 3 积分，当前积分：100');
  const recovered = await runDian115CheckinForAccount(f.db, id, 'manual');
  assert.match(recovered.result.rewardNote!, /已确认.*今日请再次/);
  assert.equal(recovered.result.balanceAfter, null);
  assert.equal((await f.req('/accounts', undefined, 'GET')).data[0].todayRewardPoints, null);
  assert.equal(f.calls.filter((x) => x === 'command').length, 1);
  await runDian115CheckinForAccount(f.db, id, 'manual');
  assert.equal(f.calls.filter((x) => x === 'command').length, 2);
});

test('pending boundary prevents enabling auto checkin and pre-send crash is safely recoverable', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  f.setReply('');
  await runDian115CheckinForAccount(f.db, id, 'manual');
  assert.equal((await f.req(`/accounts/${id}`, { checkinEnabled: true }, 'PUT')).status, 400);
  f.db.raw.exec("UPDATE dian115_telegram_attempts SET state='preparing', baseline_id=NULL, message_id=NULL");
  const recovered = await runDian115CheckinForAccount(f.db, id, 'manual');
  assert.equal(recovered.result.retryable, true);
  assert.equal(
    (f.db.raw.prepare('SELECT state FROM dian115_telegram_attempts').get() as any).state,
    'not_sent',
  );
});

test('reauthorization cannot mix a different Telegram identity into pending attempts', async (t) => {
  const f = fixture(t);
  const id = await f.create();
  await f.connect(id);
  f.setReply('');
  await runDian115CheckinForAccount(f.db, id, 'manual');
  dian115CheckinTestHooks.setWorker(async (input) =>
    input.action === 'login_start'
      ? { ok: true, step: 'code', session: 'partial-session', phoneCodeHash: 'ephemeral' }
      : { ok: true, step: 'connected', session: 'another-session', userId: '9999', username: 'other' },
  );
  await f.req(`/accounts/${id}/telegram/start`, { phone: '+10000000000' });
  assert.equal((await f.req(`/accounts/${id}/telegram/code`, { code: '12345' })).status, 400);
  assert.equal((await f.req('/accounts', undefined, 'GET')).data[0].telegramConnected, false);
});
