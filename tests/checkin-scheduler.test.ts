import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { DEFAULT_CHECKIN_POLICY, validateCheckinPolicy } from '../shared/checkin-schedule.ts';
import { PersistentCheckinScheduler, readCheckinSchedulerStatus, scheduleTimestamp, type ScheduleSettings, type ScheduledAccount, type SchedulerDependencies, type ScheduleSummary } from '../server/runtime/checkin-scheduler.ts';
import { withCheckinAccountLock } from '../server/runtime/checkin-lock.ts';
import { SQLiteD1Database } from '../server/runtime/sqlite-d1.ts';
import { runMigrations } from '../server/runtime/migrate.ts';
import { registerPublicCheckinRoutes, publicCheckinTestHooks } from '../server/runtime/public-checkin.ts';
import { schedulerAccountDependencies } from '../server/runtime/checkin-scheduler-accounts.ts';
import { buildPublicCheckinSummaryMessage, type PublicCheckinNotificationItem } from '../server/runtime/notifications.ts';

type RunResult = NonNullable<PublicCheckinNotificationItem['result']>;
const stamp = (time: string, date = '2026-10-21') => Date.parse(`${date}T${time}+08:00`) / 1000;
const account = (provider: ScheduledAccount['provider'], accountId = 1): ScheduledAccount => ({ provider, accountId, label: `${provider}-${accountId}`, siteName: provider });
const success: RunResult = { success: true, status: 'success', reward: 10, balanceAfter: 100 };
const failed: RunResult = { success: false, status: 'failed', errorMessage: 'temporary network error' };

async function fixture(t: test.TestContext, activate = true) {
  const dir = mkdtempSync(join(tmpdir(), 'checkin-schedule-'));
  const db = new SQLiteD1Database(join(dir, 'test.db'));
  await runMigrations(db, join(process.cwd(), 'migrations'));
  if (activate) db.raw.prepare('INSERT INTO checkin_scheduler_meta (id, activation_date) VALUES (1, ?)').run('2026-10-21');
  let time = stamp('09:00:00');
  let randomValue = 0;
  let settings: ScheduleSettings = { ...DEFAULT_CHECKIN_POLICY, checkinTime: '10:00', timezone: 'Asia/Shanghai' };
  const accounts: ScheduledAccount[] = [account('public'), account('glados'), account('dian115')];
  const calls: { key: string; at: number }[] = [];
  const messages: { items: PublicCheckinNotificationItem[]; summary: ScheduleSummary }[] = [];
  const manual = new Map<string, RunResult>();
  const disabled = new Set<string>();
  const errors: string[] = [];
  let execute: SchedulerDependencies['execute'] = async () => success;
  let notify: SchedulerDependencies['notify'] = async (items, summary) => { messages.push(structuredClone({ items, summary })); };
  const key = (a: ScheduledAccount) => `${a.provider}:${a.accountId}`;
  const deps: SchedulerDependencies = {
    now: () => time, random: () => randomValue, getSettings: async () => ({ ...settings }),
    listAccounts: async () => accounts,
    inspect: async (a) => ({ enabled: !disabled.has(key(a)), success: manual.get(key(a)) }),
    execute: async (a) => { calls.push({ key: key(a), at: time }); return execute(a); },
    recordError: async (_a, message) => { errors.push(message); },
    notify: (items, summary) => notify(items, summary)
  };
  let scheduler = new PersistentCheckinScheduler(db, deps);
  t.after(() => {
    scheduler.stop();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    db, accounts, calls, messages, manual, disabled, errors,
    get scheduler() { return scheduler; },
    setTime: (value: number) => { time = value; },
    setRandom: (value: number) => { randomValue = value; },
    setSettings: (value: Partial<ScheduleSettings>) => { settings = { ...settings, ...value }; },
    setExecute: (value: SchedulerDependencies['execute']) => { execute = value; },
    setNotify: (value: SchedulerDependencies['notify']) => { notify = value; },
    restart: () => { scheduler.stop(); scheduler = new PersistentCheckinScheduler(db, deps); },
    tasks: () => db.raw.prepare('SELECT * FROM checkin_account_tasks ORDER BY local_date, position').all() as Array<{ provider: string; state: string; attempts: number; next_run_at: number | null; had_failure: number; result_json: string }>,
    status: () => readCheckinSchedulerStatus(db, settings.timezone, time),
    tickAt: async (value: number) => { time = value; await scheduler.tick(); }
  };
}

test('migration installs random defaults and first activation starts the following local day', async (t) => {
  const f = await fixture(t, false);
  assert.equal(f.db.raw.prepare("SELECT value FROM public_checkin_settings WHERE key = 'scheduleMode'").pluck().get(), 'random');
  await f.tickAt(stamp('11:00:00'));
  assert.equal((await f.status()).activationDate, '2026-10-22');
  assert.equal((await f.status()).state, 'skipped');
  assert.equal(f.calls.length, 0);
  f.restart();
  await f.tickAt(stamp('15:00:00'));
  assert.equal(f.calls.length, 0);
  await f.tickAt(stamp('10:00:00', '2026-10-22'));
  assert.equal(f.calls.length, 3);
  assert.deepEqual(await runMigrations(f.db, join(process.cwd(), 'migrations')), []);
});

test('draws once per day, restores on restart, and executes serially in provider order', async (t) => {
  const f = await fixture(t);
  await f.scheduler.prepareDay();
  assert.equal((await f.status()).plannedAt, stamp('10:00:00'));
  f.setRandom(1);
  f.restart();
  await f.tickAt(stamp('09:59:59'));
  assert.equal((await f.status()).plannedAt, stamp('10:00:00'));
  assert.equal(f.calls.length, 0);
  await f.tickAt(stamp('10:00:20'));
  assert.deepEqual(f.calls.map((call) => call.key), ['public:1', 'glados:1', 'dian115:1']);
  await f.tickAt(stamp('10:00:50'));
  assert.equal(f.calls.length, 3);
  assert.equal(f.messages.length, 1);
  await f.tickAt(stamp('09:00:00', '2026-10-22'));
  assert.equal((await f.status()).plannedAt, stamp('18:00:00', '2026-10-22'));
  await f.tickAt(stamp('18:00:29', '2026-10-22'));
  assert.equal(f.calls.length, 6);
});

test('only failed accounts retry, with random delays and a final per-account summary', async (t) => {
  const f = await fixture(t);
  let failures = 2;
  f.setExecute(async (a) => a.provider === 'glados' && failures-- > 0 ? failed : success);
  await f.tickAt(stamp('10:00:00'));
  assert.equal(f.messages[0].summary.pendingRetries, 1);
  assert.equal(f.tasks()[1].next_run_at, stamp('10:30:00'));
  f.setRandom(1);
  await f.tickAt(stamp('10:29:59'));
  assert.equal(f.calls.length, 3);
  await f.tickAt(stamp('10:30:00'));
  assert.equal(f.tasks()[1].next_run_at, stamp('12:00:00'));
  f.restart();
  await f.tickAt(stamp('12:00:00'));
  assert.deepEqual(f.calls.map((call) => call.key), ['public:1', 'glados:1', 'dian115:1', 'glados:1', 'glados:1']);
  assert.equal(f.messages.length, 2);
  assert.equal(f.messages[1].summary.phase, 'final');
  assert.equal(f.messages[1].summary.recovered, 1);
  assert.equal(f.messages[1].items.length, 3);
  assert.equal(f.messages[1].items.reduce((sum, item) => sum + (item.result?.reward ?? 0), 0), 30);
  f.restart();
  await f.tickAt(stamp('13:00:00'));
  assert.equal(f.messages.length, 2);
});

test('limits each account to the initial attempt plus three retries', async (t) => {
  const f = await fixture(t);
  f.setExecute(async () => failed);
  for (const time of ['10:00:00', '10:30:00', '11:00:00', '11:30:00', '14:00:00']) await f.tickAt(stamp(time));
  assert.equal(f.calls.length, 12);
  assert.ok(f.tasks().every((task) => task.attempts === 4 && task.state === 'failed' && task.next_run_at === null));
  assert.equal(f.messages.length, 2);
});

test('supports two extra retries or disabling retries entirely', async (t) => {
  const f = await fixture(t);
  f.setSettings({ maxRetries: 2 });
  f.setExecute(async () => failed);
  for (const time of ['10:00:00', '10:30:00', '11:00:00', '12:00:00']) await f.tickAt(stamp(time));
  assert.equal(f.calls.length, 9);
  assert.ok(f.tasks().every((task) => task.attempts === 3));
  f.setSettings({ maxRetries: 0 });
  await f.tickAt(stamp('10:00:00', '2026-10-22'));
  await f.tickAt(stamp('13:00:00', '2026-10-22'));
  assert.equal(f.calls.length, 12);
  assert.equal(f.messages.length, 3);
});

test('retry delay starts at completion and a retry due after midnight is not queued', async (t) => {
  const f = await fixture(t);
  f.accounts.splice(1);
  f.setExecute(async () => { f.setTime(stamp('10:10:00')); return failed; });
  await f.tickAt(stamp('10:00:00'));
  assert.equal(f.tasks()[0].next_run_at, stamp('10:40:00'));
  f.setExecute(async () => { f.setTime(stamp('23:45:00')); return failed; });
  await f.tickAt(stamp('10:40:00'));
  assert.equal(f.tasks()[0].next_run_at, null);
  assert.equal(f.tasks()[0].state, 'failed');
  assert.equal(f.messages.at(-1)?.summary.phase, 'final');
});

test('resumes a started batch after the initial window without repeating completed accounts', async (t) => {
  const f = await fixture(t);
  f.setExecute(async () => { f.scheduler.stop(); return success; });
  await f.tickAt(stamp('10:00:00'));
  assert.equal(f.calls.length, 1);
  f.restart();
  f.setExecute(async () => success);
  await f.tickAt(stamp('19:00:00'));
  assert.equal(f.calls.length, 3);
  assert.deepEqual(f.calls.map((call) => call.key), ['public:1', 'glados:1', 'dian115:1']);
});

test('interrupted recovery waits for a manual lock and resumes on a later tick', async (t) => {
  const f = await fixture(t);
  f.setExecute(async () => failed);
  await f.tickAt(stamp('10:00:00'));
  f.db.raw.exec("UPDATE checkin_account_tasks SET state = 'running' WHERE provider = 'public'");
  f.restart();
  await withCheckinAccountLock('public', 1, async () => {
    await f.tickAt(stamp('10:01:00'));
    assert.equal(f.tasks()[0].state, 'running');
  });
  await f.tickAt(stamp('10:02:00'));
  assert.equal(f.tasks()[0].state, 'retry');
  assert.equal(f.tasks()[0].attempts, 1);
});

test('interrupted attempts remain consumed and recover using the persisted retry budget', async (t) => {
  const f = await fixture(t);
  f.setExecute(async () => failed);
  await f.tickAt(stamp('10:00:00'));
  f.db.raw.exec("UPDATE checkin_account_tasks SET state = 'running', attempts = 3, next_run_at = NULL");
  f.restart();
  await f.tickAt(stamp('10:15:00'));
  assert.ok(f.tasks().slice(0, 2).every((task) => task.attempts === 3 && task.next_run_at === stamp('10:45:00')));
  assert.equal(f.tasks()[2].state, 'failed');
  assert.equal(f.tasks()[2].next_run_at, null);
  await f.tickAt(stamp('10:45:00'));
  assert.ok(f.tasks().slice(0, 2).every((task) => task.attempts === 4 && task.state === 'failed'));
  assert.equal(f.tasks()[2].attempts, 3, 'Telegram recovery must not consume a replay attempt');
});

test('a recorded success reconciles a crash after the remote call without another request', async (t) => {
  const f = await fixture(t);
  f.setExecute(async () => failed);
  await f.tickAt(stamp('10:00:00'));
  f.db.raw.exec("UPDATE checkin_account_tasks SET state = 'running'");
  f.manual.set('public:1', success);
  f.manual.set('glados:1', success);
  f.manual.set('dian115:1', success);
  f.restart();
  await f.tickAt(stamp('11:00:00'));
  assert.equal(f.calls.length, 3);
  assert.ok(f.tasks().every((task) => task.state === 'success' && task.attempts === 1));
});

test('busy manual locks do not consume attempts and provider IDs remain independent', async (t) => {
  const f = await fixture(t);
  await withCheckinAccountLock('public', 1, async () => {
    await f.tickAt(stamp('10:00:00'));
    assert.equal(f.tasks()[0].attempts, 0);
    assert.deepEqual(f.calls.map((call) => call.key), ['glados:1', 'dian115:1']);
    f.manual.set('public:1', success);
  });
  await f.tickAt(stamp('10:00:30'));
  assert.equal(f.calls.length, 2);
  assert.equal(f.tasks()[0].state, 'success');
  assert.equal(f.messages.length, 1);
});

test('does not retry until all first attempts have settled', async (t) => {
  const f = await fixture(t);
  f.setExecute(async () => failed);
  await withCheckinAccountLock('public', 1, async () => {
    await f.tickAt(stamp('10:00:00'));
    await f.tickAt(stamp('11:00:00'));
    assert.equal(f.calls.length, 2);
    assert.equal(f.messages.length, 0);
  });
  await f.tickAt(stamp('11:00:30'));
  assert.equal(f.messages[0].summary.pendingRetries, 3);
});

test('cancels disabled/deleted accounts, honors manual successes, and defers new accounts to tomorrow', async (t) => {
  const f = await fixture(t);
  f.setExecute(async () => failed);
  await f.tickAt(stamp('10:00:00'));
  f.disabled.add('public:1');
  f.manual.set('glados:1', success);
  f.disabled.add('dian115:1');
  f.accounts.push(account('public', 2));
  await f.tickAt(stamp('10:01:00'));
  assert.equal(f.calls.length, 3);
  assert.equal(f.tasks().length, 3);
  assert.deepEqual(f.tasks().map((task) => task.state), ['skipped', 'success', 'skipped']);
  f.setExecute(async () => success);
  await f.tickAt(stamp('10:00:00', '2026-10-22'));
  assert.equal(f.calls.at(-1)?.key, 'public:2');
});

test('isolates thrown errors and ignores auxiliary failures on a successful checkin', async (t) => {
  const f = await fixture(t);
  f.setExecute(async (a) => {
    if (a.provider === 'public') throw new Error('credential decrypt failed');
    return { ...success, rewardNote: '签到成功；余额查询失败；兑换失败' };
  });
  await f.tickAt(stamp('10:00:00'));
  assert.equal(f.calls.length, 3);
  assert.deepEqual(f.errors, ['credential decrypt failed']);
  assert.deepEqual(f.tasks().map((task) => task.state), ['retry', 'success', 'success']);
});

test('missed first runs execute inside the window, but never start after the window', async (t) => {
  const f = await fixture(t);
  await f.scheduler.prepareDay();
  f.restart();
  await f.tickAt(stamp('17:59:00'));
  assert.equal(f.calls.length, 3);
  await f.tickAt(stamp('19:00:00', '2026-10-22'));
  assert.equal((await f.status()).state, 'skipped');
  assert.equal(f.calls.length, 3);
});

test('allows retries after 18:00 but cancels a previous day on restart after midnight', async (t) => {
  const f = await fixture(t);
  f.setRandom(1);
  f.setExecute(async () => failed);
  await f.tickAt(stamp('18:00:00'));
  await f.tickAt(stamp('19:30:00'));
  assert.equal(f.calls.length, 6);
  f.restart();
  await f.tickAt(stamp('00:01:00', '2026-10-22'));
  assert.equal(f.calls.length, 6);
  assert.ok(f.tasks().every((task) => task.state === 'failed' && task.next_run_at === null));
  assert.equal(f.messages.at(-1)?.summary.phase, 'final');
});

test('never starts another account when an in-flight call finishes across midnight', async (t) => {
  const f = await fixture(t);
  f.setExecute(async () => { f.setTime(stamp('00:01:00', '2026-10-22')); return success; });
  await f.tickAt(stamp('10:00:00'));
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.tasks().map((task) => task.state), ['success', 'skipped', 'skipped']);
});

test('settings changes take effect tomorrow while the persisted daily snapshot remains unchanged', async (t) => {
  const f = await fixture(t);
  await f.scheduler.prepareDay();
  f.setSettings({ scheduleMode: 'fixed', checkinTime: '15:00', maxRetries: 0, timezone: 'UTC' });
  f.restart();
  await f.tickAt(stamp('10:00:00'));
  assert.equal((await f.status()).timezone, 'Asia/Shanghai');
  assert.equal((await f.status()).policy?.maxRetries, 3);
  await f.tickAt(stamp('09:00:00', '2026-10-22'));
  assert.equal((await f.status()).timezone, 'UTC');
  assert.equal((await f.status()).policy?.maxRetries, 0);
  assert.equal((await f.status()).plannedAt, Date.parse('2026-10-22T15:00:00Z') / 1000);
});

test('failed notifications retry independently and retain the initial snapshot', async (t) => {
  const f = await fixture(t);
  let notifyCalls = 0;
  let checkinCalls = 0;
  f.setExecute(async () => ++checkinCalls <= 3 ? failed : success);
  f.setNotify(async (items, summary) => {
    if (++notifyCalls === 1) throw new Error('simulated Telegram failure');
    f.messages.push(structuredClone({ items, summary }));
  });
  await f.tickAt(stamp('10:00:00'));
  await f.tickAt(stamp('10:04:00'));
  assert.equal(notifyCalls, 1);
  assert.equal(f.calls.length, 3);
  await f.tickAt(stamp('10:30:00'));
  assert.equal(f.calls.length, 6);
  assert.equal(f.messages.length, 2);
  assert.ok(f.messages[0].items.every((item) => item.result?.status === 'failed'));
  assert.ok(f.messages[1].items.every((item) => item.result?.status === 'success'));
});

test('overlapping ticks are serialized', async (t) => {
  const f = await fixture(t);
  let release!: () => void;
  let entered!: () => void;
  const running = new Promise<void>((resolve) => { entered = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  f.setExecute(async () => { entered(); await gate; return success; });
  const first = f.tickAt(stamp('10:00:00'));
  await running;
  await f.scheduler.tick();
  assert.equal(f.calls.length, 1);
  release();
  await first;
  assert.equal(f.calls.length, 3);
});

test('status endpoint is read-only; settings validate ranges and accept legacy fixed-time payloads', async (t) => {
  const f = await fixture(t);
  const app = new Hono<{ Bindings: { DB: D1Database } }>();
  registerPublicCheckinRoutes(app);
  const request = (path: string, init?: RequestInit) => app.request(`http://localhost${path}`, init, { DB: f.db });
  const status = await request('/api/public-checkin/scheduler/status');
  assert.equal(status.status, 200);
  assert.equal(f.db.raw.prepare('SELECT count(*) FROM checkin_daily_batches').pluck().get(), 0);
  const put = (body: object) => request('/api/public-checkin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await put({ randomStartTime: '18:00', randomEndTime: '10:00' })).status, 400);
  assert.equal((await put({ maxRetries: 4 })).status, 400);
  assert.equal((await put({ retryMinMinutes: 90, retryMaxMinutes: 30 })).status, 400);
  assert.equal((await put({ scheduleMode: 'invalid' })).status, 400);
  const saved = await put({ checkinTime: '11:30', timezone: 'Asia/Shanghai' });
  assert.equal(saved.status, 200);
  const settings = await saved.json();
  assert.equal(settings.checkinCron, '30 11 * * *');
  assert.equal(settings.scheduleMode, 'random');
  assert.equal(settings.randomStartTime, '10:00');
  const fixed = await put({ scheduleMode: 'fixed' });
  assert.equal((await fixed.json()).scheduleMode, 'fixed');
  assert.ok(validateCheckinPolicy({ ...DEFAULT_CHECKIN_POLICY, maxRetries: Number.NaN }).maxRetries);
});

test('production account inspection respects type, date, manual success and disabled state', async (t) => {
  const f = await fixture(t);
  f.db.raw.exec(`INSERT INTO public_checkin_sites (id, name, url, platform) VALUES (1, 'test', 'https://example.invalid', 'new-api');
    INSERT INTO public_checkin_accounts (id, site_id, label, credential_type, credential_data) VALUES (1, 1, 'test', 'cookie', 'unused');
    INSERT INTO glados_checkin_accounts (id, label, cookie_data) VALUES (1, 'test', 'unused');`);
  f.db.raw.prepare("INSERT INTO public_checkin_logs (account_id, triggered_by, status, reward, executed_at) VALUES (1, 'manual', 'success', 7, ?)").run(stamp('09:00:00'));
  const deps = schedulerAccountDependencies(f.db);
  assert.equal((await deps.inspect(account('public'), '2026-10-21', 'Asia/Shanghai')).success?.reward, 7);
  assert.equal((await deps.inspect(account('glados'), '2026-10-21', 'Asia/Shanghai')).success, undefined);
  assert.equal((await deps.inspect(account('public'), '2026-10-22', 'Asia/Shanghai')).success, undefined);
  assert.equal((await deps.inspect(account('dian115'), '2026-10-21', 'Asia/Shanghai')).enabled, false);
  f.db.raw.exec("UPDATE public_checkin_accounts SET status = 'disabled'");
  assert.equal((await deps.inspect(account('public'), '2026-10-21', 'Asia/Shanghai')).enabled, false);
});

test('manual Any Router success refreshes token balance once and notification retries reuse it', async (t) => {
  const f = await fixture(t);
  process.env.PUBLIC_CHECKIN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const credential = publicCheckinTestHooks.encryptCredential(JSON.stringify({ type: 'access_token', accessToken: 'nap_test', anyRouterMode: 'checkin' }));
  f.db.raw.exec("INSERT INTO public_checkin_sites (id, name, url, platform) VALUES (1, 'Any Router', 'https://anyrouter.top', 'new-api')");
  f.db.raw.prepare("INSERT INTO public_checkin_accounts (id, site_id, label, credential_type, credential_data, balance) VALUES (1, 1, 'Any Router', 'access_token', ?, 100)").run(credential);
  f.db.raw.prepare("INSERT INTO public_checkin_logs (account_id, triggered_by, status, reward, reward_note, executed_at) VALUES (1, 'manual', 'success', 25, '新版签到成功', ?)").run(stamp('09:00:00'));
  let balanceCalls = 0;
  publicCheckinTestHooks.setAdapterOverride(() => ({
    getBalance: async (auth: { accessToken?: string }) => {
      assert.equal(auth.accessToken, 'nap_test');
      balanceCalls += 1;
      return { success: true, balance: 125 };
    },
    checkin: async () => { throw new Error('Must not repeat a manual checkin'); }
  } as ReturnType<typeof publicCheckinTestHooks.createAdapter>));
  t.after(() => publicCheckinTestHooks.setAdapterOverride(null));
  const deps = schedulerAccountDependencies(f.db);
  let time = stamp('09:00:00');
  let notifyCalls = 0;
  const scheduler = new PersistentCheckinScheduler(f.db, {
    ...deps,
    getSettings: async () => ({ ...DEFAULT_CHECKIN_POLICY, scheduleMode: 'fixed', checkinTime: '10:00', timezone: 'Asia/Shanghai' }),
    now: () => time,
    random: () => 0,
    betweenAccounts: async () => {},
    notify: async (items) => {
      assert.equal(items[0].result?.balanceAfter, 125);
      assert.equal(items[0].result?.reward, 25);
      if (++notifyCalls === 1) throw new Error('simulated notification failure');
      assert.match(buildPublicCheckinSummaryMessage(items), /Any Router：总额度 125\.00，今日新增 \+25\.00/);
    }
  });
  t.after(() => scheduler.stop());
  await scheduler.tick();
  time = stamp('10:00:00');
  await scheduler.tick();
  assert.equal(balanceCalls, 1);
  assert.equal(f.db.raw.prepare('SELECT COUNT(*) FROM public_checkin_logs').pluck().get(), 1);
  time = stamp('10:05:00');
  await scheduler.tick();
  assert.equal(notifyCalls, 2);
  assert.equal(balanceCalls, 1);
});

test('timezone conversion handles Shanghai and DST transitions', () => {
  assert.equal(scheduleTimestamp('2026-10-21', '10:00', 'Asia/Shanghai'), stamp('10:00:00'));
  assert.equal(scheduleTimestamp('2026-03-08', '10:00', 'America/New_York'), Date.parse('2026-03-08T14:00:00Z') / 1000);
  assert.equal(scheduleTimestamp('2026-11-01', '10:00', 'America/New_York'), Date.parse('2026-11-01T15:00:00Z') / 1000);
  assert.equal(scheduleTimestamp('2026-03-08', '02:30', 'America/New_York'), Date.parse('2026-03-08T07:00:00Z') / 1000);
});

test('summary describes pending retries and final recovery without adding previous rewards', () => {
  const summary: ScheduleSummary = { phase: 'initial', localDate: '2026-10-21', timezone: 'Asia/Shanghai', pendingRetries: 1, recovered: 0, maxRetries: 3, retryMinMinutes: 30, retryMaxMinutes: 90 };
  assert.match(buildPublicCheckinSummaryMessage([{ accountId: 1, result: failed }], new Date(), 'Asia/Shanghai', summary), /待自动重试：1/);
  const final = buildPublicCheckinSummaryMessage([{ accountId: 1, result: success }], new Date(), 'Asia/Shanghai', { ...summary, phase: 'final', recovered: 1, pendingRetries: 0 });
  assert.match(final, /失败后恢复成功：1/);
  assert.match(final, /奖励合计：10/);
});


test('honors non-retryable side effects and provider cooldowns', async t => {
  const f = await fixture(t);
  f.setExecute(async a => a.provider === 'dian115'
    ? { ...failed, retryable: false }
    : a.provider === 'glados' ? { ...failed, retryAt: stamp('16:00:00') } : success);
  await f.tickAt(stamp('10:00:00'));
  assert.equal(f.tasks()[2].state, 'failed');
  assert.equal(f.tasks()[2].next_run_at, null);
  assert.equal(f.tasks()[1].next_run_at, stamp('16:00:00'));
  await f.tickAt(stamp('11:00:00'));
  assert.equal(f.calls.length, 3);
});


test('restart never calls the sending executor to recover an interrupted Telegram task', async t => {
  const f = await fixture(t);
  await f.scheduler.prepareDay();
  f.db.raw.exec("UPDATE checkin_daily_batches SET state='running'");
  f.db.raw.prepare(`INSERT INTO checkin_account_tasks (local_date,provider,account_id,position,label,site_name,state,attempts)
    VALUES ('2026-10-21','dian115',1,0,'Dian115','dian115','running',1)`).run();
  await f.tickAt(stamp('10:00:01'));
  assert.equal(f.calls.length, 0);
  assert.equal(f.tasks()[0].state, 'failed');
  assert.equal(f.tasks()[0].next_run_at, null);
});
