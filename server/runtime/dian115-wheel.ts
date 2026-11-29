import type { MadreelWheelDay, MadreelWheelResult } from '../../shared/madreel-wheel.ts';
import { parseMadreelWheelReply, type TelegramWorker, type TelegramWorkerInput, type TelegramWorkerResult } from './telegram-checkin.ts';

interface Attempt {
  account_id: number; local_date: string; source: 'automation' | 'manual';
  telegram_user_id: string; state: MadreelWheelDay['state'];
  started_at: number; baseline_id: number | null; message_id: number | null; result_json: string | null;
}
export interface WheelContext { id: number; enabled: boolean; userId: string | null; }
export interface WheelDependencies {
  worker: TelegramWorker;
  makeInput(action: TelegramWorkerInput['action']): Promise<TelegramWorkerInput>;
  now(): number;
  onWorkerError(result: TelegramWorkerResult): Promise<void>;
}
export const wheelLocalDate = (now: number) => new Date((now + 8 * 3600) * 1000).toISOString().slice(0, 10);
async function first<T>(db: D1Database, sql: string, args: unknown[] = []): Promise<T | null> {
  return db.prepare(sql).bind(...args).first<T>();
}
async function run(db: D1Database, sql: string, args: unknown[] = []) { await db.prepare(sql).bind(...args).run(); }
export async function wheelDay(db: D1Database, id: number, date: string): Promise<MadreelWheelDay | null> {
  const row = await first<Attempt>(db, 'SELECT * FROM dian115_wheel_attempts WHERE account_id=? AND local_date=?', [id, date]);
  return row ? { state: row.state, source: row.source, result: row.result_json ? JSON.parse(row.result_json) : null } : null;
}
function failure(date: string, note: string, retryable = false, retryAt?: number): MadreelWheelResult {
  return { success: false, status: 'failed', localDate: date, cost: null, reward: null, net: null, points: null, draws: null, used: null, limit: null, note, retryable, retryAt };
}
function parseMessages(result: TelegramWorkerResult, date: string, expectedDraws?: number): MadreelWheelResult {
  const replies = (result.messages || []).map(m => ({ ...parseMadreelWheelReply(m.text, date, expectedDraws), occurredAt: m.createdAt }));
  return replies.find(r => r.status === 'failed') || replies.find(r => r.success) || { ...failure(date, '转盘结果未确认，请核对原消息，不要重复发送'), status: 'unknown' };
}
async function finish(db: D1Database, ctx: WheelContext, attempt: Attempt, result: MadreelWheelResult, now: number): Promise<MadreelWheelResult> {
  const occurredAt = result.occurredAt ?? (attempt.source === 'manual' ? attempt.started_at : now);
  result = { ...result, occurredAt };
  const state = result.status === 'unknown' ? 'unknown' : result.retryable ? 'not_sent' : 'confirmed';
  await run(db, 'UPDATE dian115_wheel_attempts SET state=?,result_json=?,finished_at=? WHERE account_id=? AND local_date=?', [state, JSON.stringify(result), now, ctx.id, attempt.local_date]);
  if (result.status === 'unknown' || (!result.success && /未绑定|先绑定|未授权|未登录|重新登录|验证码|权限|封禁|禁止/.test(result.note))) {
    await run(db, 'UPDATE dian115_checkin_accounts SET wheel_enabled=0,updated_at=? WHERE id=?', [now, ctx.id]);
  }
  if (result.success && result.points !== null && attempt.local_date === wheelLocalDate(now)) {
    const laterSign = attempt.source === 'manual' ? await first<{ message_id: number }>(db, "SELECT message_id FROM dian115_telegram_attempts WHERE account_id=? AND local_date=? AND state='confirmed' AND message_id>?", [ctx.id, attempt.local_date, attempt.message_id || 0]) : null;
    if (!laterSign) await run(db, 'UPDATE dian115_checkin_accounts SET points=?,balance_updated_at=?,updated_at=? WHERE id=? AND (balance_updated_at IS NULL OR balance_updated_at<=?)', [result.points, occurredAt, now, ctx.id, occurredAt]);
  }
  return result;
}

export async function importManualWheelHistory(db: D1Database, ctx: WheelContext, history: TelegramWorkerResult, now: number): Promise<MadreelWheelResult | null> {
  const today = wheelLocalDate(now);
  if (!ctx.userId) return null;
  const existing = await first<Attempt>(db, 'SELECT * FROM dian115_wheel_attempts WHERE account_id=? AND local_date=?', [ctx.id, today]);
  if (existing && existing.telegram_user_id !== ctx.userId) return failure(today, '转盘记录与当前身份不一致，请人工核对');
  if (existing?.state === 'confirmed' && existing.result_json) return JSON.parse(existing.result_json);
  for (const candidate of [...(history.wheelHistory || [])].reverse()) {
    let parsed = parseMessages({ ok: true, messages: candidate.messages }, today, Number(candidate.command.trim().split(/\s+/)[1] || 1));
    const exhausted = parsed.used !== null && parsed.limit !== null && parsed.used >= parsed.limit;
    if (!((parsed.success && (candidate.command.trim() === '/zp 20' || exhausted)) || candidate.command.trim() === '/zp 20')) continue;
    if (parsed.success && candidate.command.trim() !== '/zp 20') parsed = { ...parsed, status: 'skipped', cost: null, reward: null, net: null, draws: null, note: '今日转盘额度已在手动操作中用完' };
    await run(db, "INSERT INTO dian115_wheel_attempts (account_id,local_date,telegram_user_id,state,source,started_at,baseline_id,message_id) VALUES (?,?,?,'sent','manual',?,?,?) ON CONFLICT(account_id,local_date) DO UPDATE SET state='sent',source='manual',started_at=excluded.started_at,baseline_id=excluded.baseline_id,message_id=excluded.message_id", [ctx.id, today, ctx.userId, candidate.startedAt, candidate.baselineId, candidate.messageId]);
    const imported = (await first<Attempt>(db, 'SELECT * FROM dian115_wheel_attempts WHERE account_id=? AND local_date=?', [ctx.id, today]))!;
    return finish(db, ctx, imported, parsed, now);
  }
  return null;
}

export async function executeDian115Wheel(db: D1Database, ctx: WheelContext, deps: WheelDependencies, reconcileOnly = false): Promise<MadreelWheelResult | null> {
  const today = wheelLocalDate(deps.now());
  let attempt = await first<Attempt>(db, "SELECT * FROM dian115_wheel_attempts WHERE account_id=? AND state IN ('preparing','sending','sent','unknown') ORDER BY local_date LIMIT 1", [ctx.id]);
  const recover = Boolean(attempt);
  if (!ctx.enabled && !recover) return null;
  attempt ||= await first<Attempt>(db, 'SELECT * FROM dian115_wheel_attempts WHERE account_id=? AND local_date=?', [ctx.id, today]);
  if (attempt && attempt.telegram_user_id !== ctx.userId) return failure(today, '转盘记录与当前 Telegram 身份不一致，请人工核对');
  if (attempt?.state === 'confirmed' && attempt.result_json) return JSON.parse(attempt.result_json);
  const date = attempt?.local_date || today;
  if (reconcileOnly && !recover) return failure(today, '签到已确认，转盘尚未发送，等待正常调度继续', true);
  if (!ctx.userId) return failure(date, '请先重新连接 Telegram 再运行转盘');
  if (recover && attempt!.baseline_id === null) {
    const unsent = failure(date, '转盘在发送前中断，可以安全重试', true);
    await run(db, "UPDATE dian115_wheel_attempts SET state='not_sent',result_json=? WHERE account_id=? AND local_date=?", [JSON.stringify(unsent), ctx.id, date]);
    return unsent;
  }
  let dispatched = Boolean(recover);
  try {
    if (!recover) {
      const historyInput = await deps.makeInput('wheel_history');
      historyInput.startedAt = Date.parse(today + 'T00:00:00+08:00') / 1000;
      historyInput.endedAt = historyInput.startedAt + 86400;
      const history = await deps.worker(historyInput);
      if (!history.ok) {
        await deps.onWorkerError(history);
        return failure(today, history.message || '无法核对今日转盘记录', ['network','flood_wait'].includes(history.code || ''), history.retryAfter ? deps.now() + history.retryAfter : undefined);
      }
      const imported = await importManualWheelHistory(db, ctx, history, deps.now());
      if (imported) return imported;
      await run(db, "INSERT INTO dian115_wheel_attempts (account_id,local_date,telegram_user_id,state,started_at) VALUES (?,?,?,'preparing',?) ON CONFLICT(account_id,local_date) DO UPDATE SET state='preparing',source='automation',started_at=excluded.started_at,baseline_id=NULL,message_id=NULL,result_json=NULL", [ctx.id, today, ctx.userId, deps.now()]);
      attempt = (await first<Attempt>(db, 'SELECT * FROM dian115_wheel_attempts WHERE account_id=? AND local_date=?', [ctx.id, today]))!;
    }
    const input = await deps.makeInput(recover ? 'reconcile' : 'command');
    input.command = '/zp 20';
    if (recover) {
      input.baselineId = attempt!.baseline_id ?? undefined;
      input.messageId = attempt!.message_id ?? undefined;
      input.startedAt = attempt!.started_at;
    }
    const result = await deps.worker(input, async event => {
      if (event.event === 'ready') {
        if (!Number.isSafeInteger(event.baselineId) || event.baselineId! < 0) throw new Error('Invalid wheel message boundary');
        await run(db, "UPDATE dian115_wheel_attempts SET state='sending',baseline_id=? WHERE account_id=? AND local_date=?", [event.baselineId, ctx.id, date]);
      } else {
        if (!Number.isSafeInteger(event.messageId) || event.messageId! <= 0) throw new Error('Invalid wheel message ID');
        dispatched = true;
        await run(db, "UPDATE dian115_wheel_attempts SET state='sent',message_id=? WHERE account_id=? AND local_date=?", [event.messageId, ctx.id, date]);
      }
    });
    if (!result.ok) {
      await deps.onWorkerError(result);
      const retryable = !recover && result.sent === false && ['network','flood_wait'].includes(result.code || '');
      const failed = failure(date, result.message || '转盘请求未完成，请先核对原消息', retryable, result.retryAfter ? deps.now() + result.retryAfter : undefined);
      if (recover || (!retryable && result.sent !== false)) failed.status = 'unknown';
      return finish(db, ctx, attempt!, failed, deps.now());
    }
    return finish(db, ctx, attempt!, parseMessages(result, date, 20), deps.now());
  } catch {
    const unknown = { ...failure(date, '转盘执行状态未确认，请核对原消息，不自动重发'), status: 'unknown' as const };
    if (attempt) return finish(db, ctx, attempt, unknown, deps.now());
    return failure(date, dispatched ? unknown.note : '无法准备转盘任务，尚未发送命令', false);
  }
}
