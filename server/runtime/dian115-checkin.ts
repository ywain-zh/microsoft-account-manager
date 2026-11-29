import type { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { withCheckinAccountLock } from './checkin-lock.ts';
import {
  encryptPublicCheckinSecret,
  decryptPublicCheckinSecret,
  formatZonedLocalDate,
} from './public-checkin.ts';
import {
  parseMadreelReply,
  runTelegramWorker,
  type TelegramWorker,
  type TelegramWorkerInput,
  type TelegramWorkerResult,
  type MadreelReply,
} from './telegram-checkin.ts';
import { executeDian115Wheel, importManualWheelHistory, wheelDay } from './dian115-wheel.ts';
import type { MadreelWheelDay, MadreelWheelResult } from '../../shared/madreel-wheel.ts';

export type Dian115CheckinMode = 'normal' | 'lucky';
export type Dian115CredentialType = 'telegram';
export type Dian115CheckinTriggeredBy = 'scheduler' | 'manual';
export type Dian115CheckinStatus = 'success' | 'repeat' | 'failed';
export type Dian115CheckinAccountStatus = 'active' | 'disabled' | 'error';
export interface Dian115CheckinRunResult {
  accountId: number;
  label: string;
  siteName: string;
  result: {
    success: boolean;
    status: 'success' | 'failed' | 'skipped';
    reward?: number | null;
    rewardNote?: string | null;
    errorMessage?: string | null;
    balanceBefore?: number | null;
    balanceAfter?: number | null;
    retryable?: boolean;
    retryAt?: number | null;
    wheel?: MadreelWheelResult;
  };
}
export interface Dian115TestResult {
  success: boolean;
  message: string;
  nickname?: string;
  points?: number | null;
  email?: string;
  lastSigninDate?: string | null;
}
export interface Dian115TelegramStatus {
  step: 'disconnected' | 'code' | 'password' | 'connected';
  username: string | null;
  userId: string | null;
  phone: string | null;
  expiresAt?: number;
  retryAt: number | null;
  message?: string;
  code?: string;
  ok?: boolean;
}
interface AccountRow {
  id: number;
  label: string;
  email: string | null;
  checkin_mode: Dian115CheckinMode;
  checkin_enabled: number;
  use_proxy: number;
  points: number | null;
  balance_updated_at: number | null;
  last_status: Dian115CheckinStatus | null;
  last_message: string | null;
  last_run_at: number | null;
  status: Dian115CheckinAccountStatus;
  last_error: string | null;
  created_at: number;
  updated_at: number;
  telegram_api_id: number | null;
  telegram_api_hash_data: string | null;
  telegram_session_data: string | null;
  telegram_user_id: string | null;
  telegram_username: string | null;
  telegram_phone: string | null;
  telegram_retry_at: number | null;
  wheel_enabled: number;
}
export interface Dian115CheckinAccount {
  id: number;
  label: string;
  credentialType: Dian115CredentialType;
  email: string | null;
  checkinMode: Dian115CheckinMode;
  checkinEnabled: boolean;
  useProxy: boolean;
  points: number | null;
  balanceUpdatedAt: number | null;
  todayRewardPoints: number | null;
  lastStatus: Dian115CheckinStatus | null;
  lastMessage: string | null;
  lastRunAt: number | null;
  status: Dian115CheckinAccountStatus;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
  apiId: number | null;
  apiHashConfigured: boolean;
  telegramConnected: boolean;
  telegramUsername: string | null;
  telegramUserId: string | null;
  telegramPhone: string | null;
  retryAt: number | null;
  wheelEnabled: boolean;
  wheelToday: MadreelWheelDay | null;
}
export interface Dian115CheckinLog {
  id: number;
  accountId: number;
  triggeredBy: Dian115CheckinTriggeredBy;
  status: 'success' | 'failed' | 'skipped';
  reward: number | null;
  rewardNote: string | null;
  errorMessage: string | null;
  executedAt: number;
  accountLabel: string;
  siteName: string;
}
export interface Dian115CheckinLogResponse {
  items: Dian115CheckinLog[];
  total: number;
  limit: number;
  offset: number;
}
interface Attempt {
  account_id: number;
  local_date: string;
  command: '/qd' | '/lqd';
  telegram_user_id: string;
  state: string;
  baseline_id: number | null;
  message_id: number | null;
  started_at: number;
  result_json: string | null;
}
interface PendingLogin {
  expiresAt: number;
  step: 'code' | 'password';
  session: string;
  phone: string;
  phoneCodeHash: string;
}
let worker: TelegramWorker = runTelegramWorker;
let clock = () => Math.floor(Date.now() / 1000);
const logins = new Map<number, PendingLogin>();
// Expire abandoned flows even when the user closes the browser and never polls.
setInterval(() => {
  for (const [id, login] of logins) if (login.expiresAt <= clock()) logins.delete(id);
}, 10_000).unref();
const TZ = 'Asia/Shanghai';
const PREFIX = '/api/public-checkin/dian115';
function record(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
async function first<T>(db: D1Database, sql: string, values: unknown[] = []): Promise<T | null> {
  return db
    .prepare(sql)
    .bind(...values)
    .first<T>();
}
async function run(db: D1Database, sql: string, values: unknown[] = []) {
  return db
    .prepare(sql)
    .bind(...values)
    .run();
}
async function all<T>(db: D1Database, sql: string, values: unknown[] = []): Promise<T[]> {
  return (
    await db
      .prepare(sql)
      .bind(...values)
      .all<T>()
  ).results;
}
async function account(db: D1Database, id: number) {
  const row = await first<AccountRow>(db, 'SELECT * FROM dian115_checkin_accounts WHERE id = ?', [id]);
  if (!row) throw new HTTPException(404, { message: 'dian115 账号不存在' });
  return row;
}
function idOf(v: string) {
  const id = Number(v);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HTTPException(400, { message: '无效的账号 ID' });
  return id;
}
function labelOf(v: unknown) {
  const label = text(v).trim();
  if (!label || label.length > 80)
    throw new HTTPException(400, { message: '账号名称不能为空且不能超过 80 个字符' });
  return label;
}
function apiIdOf(v: unknown) {
  const id = Number(v);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
    throw new HTTPException(400, { message: '请输入有效的 Telegram api_id' });
  return id;
}
function apiHashOf(v: unknown) {
  const hash = text(v).trim();
  if (!/^[a-fA-F0-9]{32}$/.test(hash))
    throw new HTTPException(400, { message: 'api_hash 应为 32 位十六进制字符串' });
  return hash;
}
function phoneOf(v: unknown): string | null {
  const phone = text(v).replace(/\s/g, '');
  if (!phone) return null;
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new HTTPException(400, { message: '请输入包含国际区号的完整手机号' });
  return phone;
}
function pending(id: number) {
  const p = logins.get(id);
  if (p && p.expiresAt <= clock()) {
    logins.delete(id);
    return undefined;
  }
  return p;
}
function statusOf(row: AccountRow): Dian115TelegramStatus {
  const p = pending(row.id);
  return {
    step: p?.step || (row.telegram_session_data ? 'connected' : 'disconnected'),
    username: row.telegram_username,
    userId: row.telegram_user_id,
    phone: row.telegram_phone || null,
    expiresAt: p?.expiresAt,
    retryAt: row.telegram_retry_at,
  };
}
function publicAccount(row: AccountRow, wheelToday: MadreelWheelDay | null = null): Dian115CheckinAccount {
  return {
    id: row.id,
    label: row.label,
    credentialType: 'telegram',
    email: row.email,
    checkinMode: row.checkin_mode,
    checkinEnabled: row.checkin_enabled === 1,
    useProxy: row.use_proxy === 1,
    points: row.points,
    balanceUpdatedAt: row.balance_updated_at,
    todayRewardPoints: null,
    lastStatus: row.last_status,
    lastMessage: row.last_message,
    lastRunAt: row.last_run_at,
    status: row.status,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    apiId: row.telegram_api_id,
    apiHashConfigured: Boolean(row.telegram_api_hash_data),
    telegramConnected: Boolean(row.telegram_session_data),
    telegramUsername: row.telegram_username,
    telegramUserId: row.telegram_user_id,
    telegramPhone: row.telegram_phone || null,
    retryAt: row.telegram_retry_at,
    wheelEnabled: row.wheel_enabled === 1,
    wheelToday,
  };
}
async function listAccounts(db: D1Database) {
  const rows = await all<AccountRow>(db, 'SELECT * FROM dian115_checkin_accounts ORDER BY id');
  const today = formatZonedLocalDate(clock(), TZ);
  const rewards = await all<{ account_id: number; reward: number; executed_at: number }>(
    db,
    "SELECT account_id, reward, executed_at FROM dian115_checkin_logs WHERE status = 'success' AND reward IS NOT NULL ORDER BY executed_at DESC, id DESC",
  );
  const wheels = await all<{ account_id: number; state: MadreelWheelDay['state']; source: MadreelWheelDay['source']; result_json: string | null }>(db, 'SELECT account_id,state,source,result_json FROM dian115_wheel_attempts WHERE local_date=?', [today]);
  return rows.map((row) => ({
    ...publicAccount(row, (() => { const w = wheels.find(x => x.account_id === row.id); return w ? { state: w.state, source: w.source, result: w.result_json ? JSON.parse(w.result_json) : null } : null; })()),
    todayRewardPoints:
      rewards.find((r) => r.account_id === row.id && formatZonedLocalDate(r.executed_at, TZ) === today)
        ?.reward ?? null,
  }));
}
async function saveAccount(db: D1Database, body: Record<string, unknown>, id?: number) {
  const current = id ? await account(db, id) : null;
  const label = body.label === undefined && current ? current.label : labelOf(body.label);
  const apiId = body.apiId === undefined && current ? current.telegram_api_id : apiIdOf(body.apiId);
  const hash = text(body.apiHash).trim();
  const hashData = hash ? encryptPublicCheckinSecret(apiHashOf(hash)) : current?.telegram_api_hash_data;
  const phone = body.phone === undefined ? current?.telegram_phone || null : phoneOf(body.phone);
  if (!apiId || !hashData) throw new HTTPException(400, { message: '请先配置 Telegram api_id 和 api_hash' });
  const mode =
    body.checkinMode === undefined && current
      ? current.checkin_mode
      : body.checkinMode === 'normal'
        ? 'normal'
        : 'lucky';
  if (body.checkinMode !== undefined && !['normal', 'lucky'].includes(String(body.checkinMode)))
    throw new HTTPException(400, { message: '签到模式无效' });
  const proxy = body.useProxy === undefined && current ? current.use_proxy : body.useProxy === true ? 1 : 0;
  const changed =
    current &&
    (apiId !== current.telegram_api_id ||
      (hash &&
        (!current.telegram_api_hash_data ||
          hash !== decryptPublicCheckinSecret(current.telegram_api_hash_data))) ||
      Boolean(current.telegram_phone && phone && phone !== current.telegram_phone));
  const enabled = changed
    ? 0
    : body.checkinEnabled === undefined
      ? current?.checkin_enabled || 0
      : body.checkinEnabled === true
        ? 1
        : 0;
  const wheelEnabled = body.wheelEnabled === undefined ? current?.wheel_enabled || 0 : body.wheelEnabled === true ? 1 : 0;
  if (wheelEnabled && !current?.telegram_session_data) throw new HTTPException(400, { message: '请先连接 Telegram，再开启签到后转盘' });
  if (wheelEnabled && id && await first(db, "SELECT account_id FROM dian115_wheel_attempts WHERE account_id=? AND state IN ('preparing','sending','sent','unknown') LIMIT 1", [id])) {
    throw new HTTPException(400, { message: '请先点击签到核对待确认转盘，再开启自动转盘' });
  }
  if (enabled && !current?.telegram_session_data)
    throw new HTTPException(400, { message: '请先连接 Telegram，再开启自动签到' });
  if (
    enabled &&
    id &&
    (await first(
      db,
      "SELECT account_id FROM dian115_telegram_attempts WHERE account_id=? AND state IN ('preparing','sending','sent','unknown') LIMIT 1",
      [id],
    ))
  ) {
    throw new HTTPException(400, { message: '请先点击签到核对待确认回复，再开启自动签到' });
  }
  if (id) {
    await run(
      db,
      `UPDATE dian115_checkin_accounts SET label=?, telegram_api_id=?, telegram_api_hash_data=?, telegram_phone=?, checkin_mode=?, checkin_enabled=?, wheel_enabled=?, use_proxy=?, updated_at=? WHERE id=?`,
      [label, apiId, hashData, phone, mode, enabled, wheelEnabled, proxy, clock(), id],
    );
    if (changed) await clearSession(db, id);
  } else {
    const result = await run(
      db,
      `INSERT INTO dian115_checkin_accounts (label, cookie_data, checkin_mode, checkin_enabled, use_proxy, telegram_api_id, telegram_api_hash_data, telegram_phone, created_at, updated_at) VALUES (?, '', ?, 0, ?, ?, ?, ?, ?, ?)`,
      [label, mode, proxy, apiId, hashData, phone, clock(), clock()],
    );
    id = Number(result.meta.last_row_id);
  }
  return publicAccount(await account(db, id), await wheelDay(db, id, formatZonedLocalDate(clock(), TZ)));
}
async function clearSession(db: D1Database, id: number) {
  logins.delete(id);
  await run(
    db,
    `UPDATE dian115_checkin_accounts SET telegram_session_data=NULL, telegram_user_id=NULL, telegram_username=NULL, checkin_enabled=0, wheel_enabled=0, updated_at=? WHERE id=?`,
    [clock(), id],
  );
}
async function pause(db: D1Database, id: number, message: string, recordCheckinFailure = true) {
  if (!recordCheckinFailure) {
    await run(db, 'UPDATE dian115_checkin_accounts SET checkin_enabled=0, status=\'error\', last_error=?, updated_at=? WHERE id=?', [message, clock(), id]);
    return;
  }
  await run(
    db,
    "UPDATE dian115_checkin_accounts SET checkin_enabled=0, status='error', last_status='failed', last_message=?, last_run_at=?, last_error=?, updated_at=? WHERE id=?",
    [message, clock(), message, clock(), id],
  );
}
async function workerInput(
  db: D1Database,
  row: AccountRow,
  action: TelegramWorkerInput['action'],
): Promise<TelegramWorkerInput> {
  if (!row.telegram_api_id || !row.telegram_api_hash_data)
    throw new HTTPException(400, { message: '请先保存 Telegram API 配置' });
  let proxyUrl = '';
  if (row.use_proxy) {
    const setting = await first<{ value: string }>(
      db,
      "SELECT value FROM app_settings WHERE key='system_proxy_config'",
    );
    try {
      proxyUrl = text(record(JSON.parse(setting?.value || '{}')).proxyUrl);
    } catch {
      /* handled below */
    }
    if (!proxyUrl) throw new HTTPException(400, { message: '系统代理未配置' });
    const url = new URL(proxyUrl);
    if (!['http:', 'socks5:'].includes(url.protocol) || !url.port)
      throw new HTTPException(400, { message: 'Telegram 支持带端口的 HTTP 或 SOCKS5 代理' });
  }
  return {
    action,
    apiId: row.telegram_api_id,
    apiHash: decryptPublicCheckinSecret(row.telegram_api_hash_data),
    session: row.telegram_session_data ? decryptPublicCheckinSecret(row.telegram_session_data) : '',
    expectedUserId:
      ['command', 'reconcile', 'wheel_history'].includes(action) ? row.telegram_user_id || undefined : undefined,
    proxyUrl,
  };
}
async function handleWorkerError(db: D1Database, row: AccountRow, result: TelegramWorkerResult) {
  if (result.code === 'flood_wait')
    await run(db, 'UPDATE dian115_checkin_accounts SET telegram_retry_at=? WHERE id=?', [
      clock() + Math.max(1, result.retryAfter || 60),
      row.id,
    ]);
  if (result.code === 'unauthorized') await clearSession(db, row.id);
}
async function login(
  db: D1Database,
  id: number,
  action: 'login_start' | 'login_code' | 'login_password',
  body: Record<string, unknown>,
): Promise<Dian115TelegramStatus> {
  const row = await account(db, id);
  if (row.telegram_retry_at && row.telegram_retry_at > clock())
    return {
      ...statusOf(row),
      ok: false,
      code: 'flood_wait',
      message: 'Telegram 要求等待，请到恢复时间后再操作',
    };
  const input = await workerInput(db, row, action);
  let p = pending(id);
  if (action === 'login_start') {
    for (const [key] of logins) pending(key);
    const phone = text(body.phone).replace(/\s/g, '');
    if (!/^\+[1-9]\d{6,14}$/.test(phone))
      throw new HTTPException(400, { message: '请输入包含国际区号的手机号，例如 +86…' });
    input.phone = phone;
    input.session = '';
    // Reauthorizing retires the old local session and leaves auto checkin disabled.
    await clearSession(db, id);
    await run(db, 'UPDATE dian115_checkin_accounts SET telegram_phone=? WHERE id=?', [phone, id]);
    p = { phone, session: '', phoneCodeHash: '', step: 'code', expiresAt: clock() + 600 };
  } else {
    if (!p)
      return {
        ...statusOf(row),
        ok: false,
        code: 'login_expired',
        message: '登录流程已过期，请重新连接 Telegram',
      };
    if (p.step !== (action === 'login_code' ? 'code' : 'password'))
      throw new HTTPException(400, { message: '登录步骤不匹配' });
    input.session = p.session;
    input.phone = p.phone;
    input.phoneCodeHash = p.phoneCodeHash;
    if (action === 'login_code') {
      input.code = text(body.code).trim();
      if (!/^\d{4,8}$/.test(input.code))
        throw new HTTPException(400, { message: '请输入 Telegram 登录验证码' });
    } else {
      input.password = text(body.password);
      if (!input.password || input.password.length > 256)
        throw new HTTPException(400, { message: '请输入两步验证密码' });
    }
  }
  const result = await worker(input);
  if (p && p.expiresAt <= clock()) {
    logins.delete(id);
    return {
      ...statusOf(await account(db, id)),
      ok: false,
      code: 'login_expired',
      message: '登录流程已过期，请重新连接 Telegram',
    };
  }
  if (!result.ok) {
    await handleWorkerError(db, row, result);
    if (result.code === 'code_expired') logins.delete(id);
    return {
      ...statusOf(await account(db, id)),
      ok: false,
      code: result.code,
      message: result.message || '登录失败',
    };
  }
  if (result.step === 'connected' && result.session && result.userId) {
    const previous = await first<Attempt>(
      db,
      `SELECT * FROM dian115_telegram_attempts
      WHERE account_id=? AND (local_date=? OR state IN ('preparing','sending','sent','unknown')) LIMIT 1`,
      [id, formatZonedLocalDate(clock(), TZ)],
    );
    if (previous && previous.telegram_user_id !== result.userId) {
      logins.delete(id);
      throw new HTTPException(400, {
        message: '此签到账号已有另一 Telegram 账号的当日或待确认记录，请重连原账号，或新建签到账号',
      });
    }
    const duplicate = await first<{ id: number }>(
      db,
      'SELECT id FROM dian115_checkin_accounts WHERE telegram_user_id=? AND id<>?',
      [result.userId, id],
    );
    if (duplicate) {
      logins.delete(id);
      throw new HTTPException(400, { message: '此 Telegram 账号已连接到另一个签到账号，请先断开原账号' });
    }
    await run(
      db,
      `UPDATE dian115_checkin_accounts SET telegram_session_data=?, telegram_user_id=?, telegram_username=?, telegram_phone=?, telegram_retry_at=NULL, status='active', last_error=NULL, updated_at=? WHERE id=?`,
      [
        encryptPublicCheckinSecret(result.session),
        result.userId,
        result.username || result.userId,
        phoneOf(result.phone || p?.phone || row.telegram_phone),
        clock(),
        id,
      ],
    );
    logins.delete(id);
  } else if (p && result.session) {
    logins.set(id, {
      ...p,
      session: result.session,
      phoneCodeHash: result.phoneCodeHash || p.phoneCodeHash,
      step: result.step === 'password' ? 'password' : 'code',
    });
  } else throw new HTTPException(502, { message: 'Telegram 登录响应不完整' });
  return { ...statusOf(await account(db, id)), ok: true };
}
function parseResult(result: TelegramWorkerResult, kind: 'checkin' | 'profile'): MadreelReply {
  const replies = (result.messages || []).map((m) => parseMadreelReply(m.text, kind));
  return (
    replies.find((r) => r.outcome === 'blocked') ||
    replies.find((r) => ['success', 'repeat', 'profile'].includes(r.outcome)) || {
      outcome: 'unknown',
      reward: null,
      points: null,
      message: '未能确认机器人回复，请在 Telegram 查看后再处理',
    }
  );
}
async function log(
  db: D1Database,
  id: number,
  triggeredBy: Dian115CheckinTriggeredBy,
  result: Dian115CheckinRunResult['result'],
  executedAt = clock(),
) {
  await run(
    db,
    `INSERT INTO dian115_checkin_logs (account_id, triggered_by, status, reward, reward_note, error_message, executed_at)
    SELECT ?, ?, ?, ?, ?, ?, ? WHERE ? <> 'success' OR NOT EXISTS (
      SELECT 1 FROM dian115_checkin_logs WHERE account_id=? AND executed_at=? AND status='success'
    )`,
    [
      id,
      triggeredBy,
      result.status,
      result.reward ?? null,
      result.rewardNote ?? null,
      result.errorMessage ?? null,
      executedAt,
      result.status,
      id,
      executedAt,
    ],
  );
}
export async function executeDian115Checkin(
  db: D1Database,
  id: number,
  triggeredBy: Dian115CheckinTriggeredBy,
  reconcileOnly = false,
): Promise<Dian115CheckinRunResult> {
  const row = await account(db, id);
  const wrap = (result: Dian115CheckinRunResult['result']): Dian115CheckinRunResult => ({
    accountId: id,
    label: row.label,
    siteName: 'dian115',
    result,
  });
  const today = formatZonedLocalDate(clock(), TZ);
  let date = today;
  let attempt = await first<Attempt>(
    db,
    "SELECT * FROM dian115_telegram_attempts WHERE account_id=? AND state IN ('preparing','sending','sent','unknown') ORDER BY local_date LIMIT 1",
    [id],
  );
  if (attempt) date = attempt.local_date;
  else
    attempt = await first<Attempt>(
      db,
      'SELECT * FROM dian115_telegram_attempts WHERE account_id=? AND local_date=?',
      [id, date],
    );
  if (attempt?.state === 'confirmed' && attempt.result_json) return wrap(JSON.parse(attempt.result_json));
  const recover = attempt && ['preparing', 'sending', 'sent', 'unknown'].includes(attempt.state);
  if (reconcileOnly && !recover) {
    return wrap({
      success: false,
      status: 'failed',
      retryable: false,
      errorMessage: '没有待核对的 Telegram 命令，请手动检查签到状态',
    });
  }
  if (row.status === 'disabled' || (!recover && triggeredBy === 'scheduler' && row.checkin_enabled !== 1))
    return wrap({ success: true, status: 'skipped', errorMessage: '账号已禁用或未启用自动签到' });
  if (!row.telegram_session_data) {
    await pause(db, id, '请先连接 Telegram');
    const failed = {
      success: false,
      status: 'failed' as const,
      retryable: false,
      errorMessage: '请先连接 Telegram',
    };
    await log(db, id, triggeredBy, failed);
    return wrap(failed);
  }
  if (row.telegram_retry_at && row.telegram_retry_at > clock())
    return wrap({
      success: false,
      status: 'failed',
      retryable: !recover,
      retryAt: row.telegram_retry_at,
      errorMessage: 'Telegram 要求等待后再操作',
    });
  if (recover && attempt!.baseline_id === null) {
    // Python cannot send until the durable pre-send boundary is acknowledged.
    await run(
      db,
      "UPDATE dian115_telegram_attempts SET state='not_sent' WHERE account_id=? AND local_date=?",
      [id, date],
    );
    return wrap({
      success: false,
      status: 'failed',
      retryable: true,
      errorMessage: '上次任务在发送命令前中断，可以安全重试',
    });
  }
  let crossedBoundary = Boolean(recover && attempt?.baseline_id != null);
  try {
    const input = await workerInput(db, row, recover ? 'reconcile' : 'command');
    input.command = recover ? attempt!.command : row.checkin_mode === 'lucky' ? '/lqd' : '/qd';
    if (recover) {
      input.baselineId = attempt!.baseline_id ?? undefined;
      input.messageId = attempt!.message_id ?? undefined;
      input.startedAt = attempt!.started_at;
    } else {
      await run(
        db,
        `INSERT INTO dian115_telegram_attempts (account_id, local_date, command, telegram_user_id, state, started_at) VALUES (?, ?, ?, ?, 'preparing', ?) ON CONFLICT(account_id, local_date) DO UPDATE SET state='preparing', command=excluded.command, telegram_user_id=excluded.telegram_user_id, started_at=excluded.started_at, baseline_id=NULL, message_id=NULL, result_json=NULL`,
        [id, date, input.command, row.telegram_user_id, clock()],
      );
      attempt = await first<Attempt>(
        db,
        'SELECT * FROM dian115_telegram_attempts WHERE account_id=? AND local_date=?',
        [id, date],
      );
    }
    const result = await worker(input, async (event) => {
      if (event.event === 'ready') {
        if (!Number.isSafeInteger(event.baselineId) || event.baselineId! < 0)
          throw new Error('Invalid message boundary');
        crossedBoundary = true;
        await run(
          db,
          "UPDATE dian115_telegram_attempts SET state='sending', baseline_id=? WHERE account_id=? AND local_date=?",
          [event.baselineId, id, date],
        );
      } else {
        if (!crossedBoundary || !Number.isSafeInteger(event.messageId) || event.messageId! <= 0)
          throw new Error('Invalid message ID');
        await run(
          db,
          "UPDATE dian115_telegram_attempts SET state='sent', message_id=? WHERE account_id=? AND local_date=?",
          [event.messageId, id, date],
        );
      }
    });
    if (!result.ok) {
      await handleWorkerError(db, row, result);
      const safe =
        !recover &&
        (result.sent === false || !crossedBoundary) &&
        ['network', 'flood_wait'].includes(result.code || '');
      const failed: Dian115CheckinRunResult['result'] = {
        success: false,
        status: 'failed',
        retryable: safe,
        retryAt: result.code === 'flood_wait' ? clock() + Math.max(1, result.retryAfter || 60) : null,
        errorMessage: result.message || 'Telegram 签到请求失败',
      };
      const definitelyUnsent = result.sent === false && !recover;
      await run(db, 'UPDATE dian115_telegram_attempts SET state=? WHERE account_id=? AND local_date=?', [
        safe || definitelyUnsent ? 'not_sent' : 'unknown',
        id,
        date,
      ]);
      if (!safe) await pause(db, id, failed.errorMessage!);
      await log(db, id, triggeredBy, failed);
      return wrap(failed);
    }
    const reply = parseResult(result, 'checkin');
    if (reply.outcome === 'success' || reply.outcome === 'repeat') {
      const points = date === today ? reply.points : null;
      const note =
        date === today ? reply.message : `已确认 ${date} 的签到结果；今日请再次点击签到。${reply.message}`;
      const successful: Dian115CheckinRunResult['result'] = {
        success: true,
        status: 'success',
        reward: reply.outcome === 'repeat' ? null : reply.reward,
        rewardNote: note,
        balanceAfter: points,
        retryable: false,
      };
      await run(
        db,
        `UPDATE dian115_checkin_accounts SET points=COALESCE(?, points), balance_updated_at=CASE WHEN ? IS NOT NULL THEN ? ELSE balance_updated_at END, last_status=?, last_message=?, last_run_at=?, status='active', last_error=NULL, updated_at=? WHERE id=?`,
        [
          points,
          points,
          clock(),
          reply.outcome === 'repeat' ? 'repeat' : 'success',
          note,
          clock(),
          clock(),
          id,
        ],
      );
      await log(db, id, triggeredBy, successful, attempt?.started_at ?? clock());
      // Confirm last: recovery may safely repair metadata/logs if the process exits
      // between these writes, without ever replaying the Telegram command.
      await run(
        db,
        "UPDATE dian115_telegram_attempts SET state='confirmed', result_json=? WHERE account_id=? AND local_date=?",
        [JSON.stringify(successful), id, date],
      );
      return wrap(successful);
    }
    await run(db, 'UPDATE dian115_telegram_attempts SET state=? WHERE account_id=? AND local_date=?', [
      reply.outcome === 'blocked' ? 'not_sent' : 'unknown',
      id,
      date,
    ]);
    await pause(db, id, reply.message);
    const failed: Dian115CheckinRunResult['result'] = {
      success: false,
      status: 'failed',
      retryable: false,
      errorMessage: reply.message,
    };
    await log(db, id, triggeredBy, failed);
    return wrap(failed);
  } catch {
    const failed: Dian115CheckinRunResult['result'] = {
      success: false,
      status: 'failed',
      retryable: false,
      errorMessage: 'Telegram 签到未能完成，请检查配置并确认机器人回复',
    };
    await pause(db, id, failed.errorMessage!);
    await run(
      db,
      "UPDATE dian115_telegram_attempts SET state='unknown' WHERE account_id=? AND local_date=?",
      [id, date],
    );
    await log(db, id, triggeredBy, failed);
    return wrap(failed);
  }
}
export async function runDian115CheckinForAccount(
  db: D1Database,
  id: number,
  triggeredBy: Dian115CheckinTriggeredBy,
) {
  const result = await withCheckinAccountLock('dian115', id, () =>
    executeDian115DailyTasks(db, id, triggeredBy),
  );
  return result.busy
    ? {
        accountId: id,
        label: '-',
        siteName: 'dian115',
        result: { success: true, status: 'skipped' as const, errorMessage: '已有任务正在进行' },
      }
    : result.value;
}

export async function executeDian115DailyTasks(db: D1Database, id: number, triggeredBy: Dian115CheckinTriggeredBy, reconcileOnly = false): Promise<Dian115CheckinRunResult> {
  const row = await account(db, id);
  const today = formatZonedLocalDate(clock(), TZ);
  const pendingWheel = await first<{ local_date: string }>(db, "SELECT local_date FROM dian115_wheel_attempts WHERE account_id=? AND state IN ('preparing','sending','sent','unknown') ORDER BY local_date LIMIT 1", [id]);
  if (pendingWheel && row.wheel_enabled !== 1 && triggeredBy === 'scheduler' && !reconcileOnly) {
    // A paused wheel must not prevent future daily sign-ins. Manual recovery still
    // reconciles its original message; it never dispatches another wheel command.
    return executeDian115Checkin(db, id, triggeredBy);
  }
  const wheelDeps = { worker, makeInput: (action: TelegramWorkerInput['action']) => workerInput(db, row, action), now: clock, onWorkerError: (r: TelegramWorkerResult) => handleWorkerError(db, row, r) };
  const combine = async (sign: Dian115CheckinRunResult, wheel: MadreelWheelResult): Promise<Dian115CheckinRunResult> => {
    const sameDay = wheel.localDate === today;
    const success = wheel.success && sameDay;
    const fresh = await account(db, id);
    return { ...sign, result: { ...sign.result, wheel, success, status: success ? 'success' : 'failed',
      balanceAfter: sameDay ? fresh.points ?? sign.result.balanceAfter : sign.result.balanceAfter,
      rewardNote: `${sign.result.rewardNote || '签到已确认'}；转盘：${wheel.note}`,
      errorMessage: success ? undefined : `签到已确认；${sameDay ? wheel.note : '旧转盘已核对，等待今日任务继续'}`,
      retryable: success ? false : sameDay ? wheel.retryable : true, retryAt: wheel.retryAt } };
  };
  if (pendingWheel) {
    const wheel = await executeDian115Wheel(db, { id, enabled: row.wheel_enabled === 1, userId: row.telegram_user_id }, wheelDeps, true);
    const recorded = await first<Attempt>(db, "SELECT * FROM dian115_telegram_attempts WHERE account_id=? AND local_date=? AND state='confirmed' AND telegram_user_id=?", [id, today, row.telegram_user_id]);
    const sign: Dian115CheckinRunResult = { accountId: id, label: row.label, siteName: 'dian115', result: recorded?.result_json ? JSON.parse(recorded.result_json) : { success: false, status: 'failed', errorMessage: '旧转盘正在核对，今日签到尚未执行', retryable: true } };
    if (!recorded) return { ...sign, result: { ...sign.result, wheel: wheel || undefined, retryable: Boolean(wheel?.success), errorMessage: wheel?.success ? '旧转盘已核对，等待正常调度继续今日签到' : wheel?.note } };
    return wheel ? combine(sign, wheel) : sign;
  }
  const sign = await executeDian115Checkin(db, id, triggeredBy, reconcileOnly);
  if (!sign.result.success || sign.result.status !== 'success') return sign;
  if (row.wheel_enabled !== 1) return sign;
  const confirmedToday = await first<Attempt>(db, "SELECT * FROM dian115_telegram_attempts WHERE account_id=? AND local_date=? AND state='confirmed' AND telegram_user_id=?", [id, today, row.telegram_user_id]);
  if (!confirmedToday) return triggeredBy === 'scheduler' ? { ...sign, result: { success: false, status: 'failed', errorMessage: '旧签到已核对，等待执行今日签到', retryable: true } } : sign;
  const wheel = await executeDian115Wheel(db, { id, enabled: true, userId: row.telegram_user_id }, wheelDeps, reconcileOnly);
  return wheel ? combine(sign, wheel) : sign;
}
export async function runDian115CheckinAll(db: D1Database, triggeredBy: Dian115CheckinTriggeredBy) {
  const accounts = await all<{ id: number }>(
    db,
    "SELECT id FROM dian115_checkin_accounts WHERE checkin_enabled=1 AND status<>'disabled' ORDER BY id",
  );
  const results: Dian115CheckinRunResult[] = [];
  for (const row of accounts) results.push(await runDian115CheckinForAccount(db, row.id, triggeredBy));
  return results;
}
export async function testDian115Connection(
  db: D1Database,
  id: number,
  command: '/me' | '/balance' = '/me',
): Promise<Dian115TestResult> {
  const row = await account(db, id);
  if (!row.telegram_session_data) return { success: false, message: '请先连接 Telegram' };
  if (row.telegram_retry_at && row.telegram_retry_at > clock())
    return { success: false, message: 'Telegram 要求等待后再操作' };
  const uncertain = await first<Attempt>(
    db,
    "SELECT * FROM dian115_telegram_attempts WHERE account_id=? AND state IN ('preparing','sending','sent','unknown') ORDER BY local_date DESC LIMIT 1",
    [id],
  );
  if (uncertain) return { success: false, message: '有签到结果待确认，请先点击签到核对回复，再查询资料' };
  const uncertainWheel = await first(db, "SELECT account_id FROM dian115_wheel_attempts WHERE account_id=? AND state IN ('preparing','sending','sent','unknown') LIMIT 1", [id]);
  if (uncertainWheel) return { success: false, message: '有转盘结果待确认，请先点击签到核对原消息，再查询资料' };
  try {
    const input = await workerInput(db, row, 'command');
    input.command = command;
    const result = await worker(input);
    if (!result.ok) {
      await handleWorkerError(db, row, result);
      return { success: false, message: result.message || 'Telegram 连接失败' };
    }
    const reply = parseResult(result, 'profile');
    if (reply.outcome !== 'profile') {
      await pause(db, id, reply.message, false);
      return { success: false, message: reply.message };
    }
    await run(
      db,
      "UPDATE dian115_checkin_accounts SET points=?, balance_updated_at=?, status='active', last_error=NULL, updated_at=? WHERE id=?",
      [reply.points, clock(), clock(), id],
    );
    if (row.last_status === 'failed') {
      const confirmed = await first<Attempt>(db,
        "SELECT * FROM dian115_telegram_attempts WHERE account_id=? AND local_date=? AND state='confirmed' AND telegram_user_id=?",
        [id, formatZonedLocalDate(clock(), TZ), row.telegram_user_id]);
      let daily: Record<string, unknown> = {};
      try { daily = record(JSON.parse(confirmed?.result_json || '{}')); } catch { /* Invalid historical metadata must not fail a fresh profile query. */ }
      if (confirmed && daily.success === true) {
        await run(db, "UPDATE dian115_checkin_accounts SET last_status='success',last_message=?,last_run_at=?,updated_at=? WHERE id=?",
          [text(daily.rewardNote) || '今日签到已确认', confirmed.started_at, clock(), id]);
      }
    }
    return {
      success: true,
      message: '连接正常',
      nickname: row.telegram_username || undefined,
      points: reply.points,
    };
  } catch {
    return { success: false, message: 'Telegram 配置或连接无效，请检查后重试' };
  }
}
async function exclusive<T>(id: number, task: () => Promise<T>) {
  const result = await withCheckinAccountLock('dian115', id, task);
  if (result.busy) throw new HTTPException(409, { message: '此账号已有任务正在进行，请稍后操作' });
  return result.value;
}
async function bodyOf(c: { req: { json(): Promise<unknown> } }) {
  try {
    return record(await c.req.json());
  } catch {
    throw new HTTPException(400, { message: '请求内容必须是 JSON 对象' });
  }
}
export function registerDian115CheckinRoutes(app: Hono<any>): void {
  app.get(`${PREFIX}/accounts`, async (c) => c.json(await listAccounts(c.env.DB)));
  app.post(`${PREFIX}/accounts`, async (c) => c.json(await saveAccount(c.env.DB, await bodyOf(c)), 201));
  app.put(`${PREFIX}/accounts/:id`, async (c) => {
    const id = idOf(c.req.param('id'));
    const body = await bodyOf(c);
    return c.json(await exclusive(id, () => saveAccount(c.env.DB, body, id)));
  });
  app.delete(`${PREFIX}/accounts/:id`, async (c) => {
    const id = idOf(c.req.param('id'));
    await exclusive(id, async () => {
      await account(c.env.DB, id);
      await run(c.env.DB, 'DELETE FROM dian115_checkin_accounts WHERE id=?', [id]);
      logins.delete(id);
    });
    return c.body(null, 204);
  });
  app.get(`${PREFIX}/accounts/:id/credential`, async (c) => {
    const row = await account(c.env.DB, idOf(c.req.param('id')));
    return c.json({
      apiId: row.telegram_api_id,
      apiHashConfigured: Boolean(row.telegram_api_hash_data),
      apiHash: row.telegram_api_hash_data ? decryptPublicCheckinSecret(row.telegram_api_hash_data) : '',
      phone: row.telegram_phone || null
    });
  });
  app.post(`${PREFIX}/test`, async (c) => {
    const body = await bodyOf(c);
    return c.json(
      await exclusive(idOf(String(body.accountId)), () =>
        testDian115Connection(c.env.DB, Number(body.accountId)),
      ),
    );
  });
  app.post(`${PREFIX}/accounts/:id/test`, async (c) => {
    const id = idOf(c.req.param('id'));
    return c.json(await exclusive(id, () => testDian115Connection(c.env.DB, id)));
  });
  app.post(`${PREFIX}/accounts/:id/refresh-balance`, async (c) => {
    const id = idOf(c.req.param('id'));
    return c.json(await exclusive(id, () => testDian115Connection(c.env.DB, id, '/balance')));
  });
  app.post(`${PREFIX}/accounts/:id/checkin`, async (c) =>
    c.json(await runDian115CheckinForAccount(c.env.DB, idOf(c.req.param('id')), 'manual')),
  );
  app.post(`${PREFIX}/accounts/:id/wheel/sync`, async c => {
    const id = idOf(c.req.param('id'));
    return c.json(await exclusive(id, async () => {
      const row = await account(c.env.DB, id);
      const pending = await first(c.env.DB, "SELECT account_id FROM dian115_wheel_attempts WHERE account_id=? AND state IN ('preparing','sending','sent','unknown') LIMIT 1", [id]);
      if (pending) throw new HTTPException(409, { message: '已有转盘结果待确认，请通过签到按钮核对原消息' });
      const today = formatZonedLocalDate(clock(), TZ);
      const existing = await wheelDay(c.env.DB, id, today);
      if (existing?.state === 'confirmed') return { success: true, imported: true, wheel: existing };
      const input = await workerInput(c.env.DB, row, 'wheel_history');
      input.startedAt = Date.parse(today + 'T00:00:00+08:00') / 1000;
      input.endedAt = input.startedAt + 86400;
      const history = await worker(input);
      if (!history.ok) return { success: false, imported: false, message: history.message || '无法读取转盘历史' };
      const result = await importManualWheelHistory(c.env.DB, { id, enabled: false, userId: row.telegram_user_id }, history, clock());
      return { success: result?.success ?? true, imported: Boolean(result), wheel: await wheelDay(c.env.DB, id, today) };
    }));
  });
  for (const [path, action] of [
    ['start', 'login_start'],
    ['code', 'login_code'],
    ['password', 'login_password'],
  ] as const)
    app.post(`${PREFIX}/accounts/:id/telegram/${path}`, async (c) => {
      const id = idOf(c.req.param('id'));
      const body = await bodyOf(c);
      return c.json(await exclusive(id, () => login(c.env.DB, id, action, body)));
    });
  app.get(`${PREFIX}/accounts/:id/telegram/status`, async (c) =>
    c.json(statusOf(await account(c.env.DB, idOf(c.req.param('id'))))),
  );
  app.post(`${PREFIX}/accounts/:id/telegram/disconnect`, async (c) => {
    const id = idOf(c.req.param('id'));
    return c.json(
      await exclusive(id, async () => {
        await account(c.env.DB, id);
        await clearSession(c.env.DB, id);
        return statusOf(await account(c.env.DB, id));
      }),
    );
  });
  app.get(`${PREFIX}/logs`, async (c) => {
    const query = new URL(c.req.url).searchParams;
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (query.get('accountId')) {
      conditions.push('l.account_id=?');
      values.push(idOf(query.get('accountId')!));
    }
    if (query.get('status')) {
      conditions.push('l.status=?');
      values.push(query.get('status'));
    }
    for (const [name, operator] of [
      ['startAt', '>='],
      ['endAt', '<='],
    ] as const)
      if (query.get(name) && Number.isFinite(Number(query.get(name)))) {
        conditions.push(`l.executed_at ${operator} ?`);
        values.push(Number(query.get(name)));
      }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.min(200, Math.max(1, Number(query.get('limit')) || 50));
    const offset = Math.max(0, Number(query.get('offset')) || 0);
    const total =
      (
        await first<{ total: number }>(
          c.env.DB,
          `SELECT COUNT(*) AS total FROM dian115_checkin_logs l ${where}`,
          values,
        )
      )?.total || 0;
    const rows = await all<Record<string, unknown>>(
      c.env.DB,
      `SELECT l.*, a.label FROM dian115_checkin_logs l JOIN dian115_checkin_accounts a ON a.id=l.account_id ${where} ORDER BY l.executed_at DESC, l.id DESC LIMIT ? OFFSET ?`,
      [...values, limit, offset],
    );
    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        accountId: r.account_id,
        accountLabel: r.label,
        siteName: 'dian115',
        triggeredBy: r.triggered_by,
        status: r.status,
        reward: r.reward,
        rewardNote: r.reward_note,
        errorMessage: r.error_message,
        executedAt: r.executed_at,
      })),
      total,
      limit,
      offset,
    });
  });
}
export const dian115CheckinTestHooks = {
  setWorker(impl: TelegramWorker) {
    worker = impl;
  },
  setNow(impl: () => number) {
    clock = impl;
  },
  clearPendingLogins() {
    logins.clear();
  },
  reset() {
    worker = runTelegramWorker;
    clock = () => Math.floor(Date.now() / 1000);
    logins.clear();
  },
};
