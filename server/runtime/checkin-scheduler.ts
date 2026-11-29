import type { CheckinSchedulePolicy, CheckinSchedulerStatus } from '../../shared/checkin-schedule.ts';
import { withCheckinAccountLock, type CheckinProvider } from './checkin-lock.ts';
import type { PublicCheckinNotificationItem } from './notifications.ts';

export interface ScheduleSettings extends CheckinSchedulePolicy {
  checkinTime: string;
  timezone: string;
}
export interface ScheduledAccount {
  provider: CheckinProvider;
  accountId: number;
  label: string;
  siteName: string;
}
type RunResult = NonNullable<PublicCheckinNotificationItem['result']>;
export interface ScheduleSummary {
  phase: 'initial' | 'final';
  localDate: string;
  timezone: string;
  pendingRetries: number;
  recovered: number;
  maxRetries: number;
  retryMinMinutes: number;
  retryMaxMinutes: number;
}
export interface SchedulerDependencies {
  getSettings(): Promise<ScheduleSettings>;
  listAccounts(): Promise<ScheduledAccount[]>;
  inspect(account: ScheduledAccount, localDate: string, timezone: string): Promise<{ enabled: boolean; success?: RunResult }>;
  execute(account: ScheduledAccount): Promise<RunResult>;
  /** Read an interrupted side effect without dispatching a new command. */
  recover?(account: ScheduledAccount): Promise<RunResult>;
  recordError(account: ScheduledAccount, message: string): Promise<void>;
  notify(items: PublicCheckinNotificationItem[], summary: ScheduleSummary): Promise<void>;
  now?: () => number;
  random?: () => number;
  betweenAccounts?: () => Promise<void>;
}
interface Batch {
  local_date: string;
  timezone: string;
  settings_json: string;
  planned_at: number;
  window_end_at: number;
  day_end_at: number;
  state: 'pending' | 'running' | 'completed' | 'skipped';
  initial_notified: number;
  final_notified: number;
  initial_summary_json: string | null;
  notification_retry_at: number;
}
interface Task {
  local_date: string;
  provider: CheckinProvider;
  account_id: number;
  position: number;
  label: string;
  site_name: string;
  state: 'pending' | 'running' | 'retry' | 'success' | 'failed' | 'skipped';
  attempts: number;
  next_run_at: number | null;
  result_json: string | null;
  had_failure: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function localParts(timestamp: number, timezone: string): Record<string, string> {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    });
    formatters.set(timezone, formatter);
  }
  return Object.fromEntries(formatter.formatToParts(new Date(timestamp * 1000)).map((part) => [part.type, part.value]));
}
export function scheduleLocalDate(timestamp: number, timezone: string): string {
  const p = localParts(timestamp, timezone);
  return `${p.year}-${p.month}-${p.day}`;
}
function nextDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
}
export function scheduleTimestamp(date: string, time: string, timezone: string): number {
  const target = Date.parse(`${date}T${time}:00Z`) / 1000;
  let value = target;
  for (let i = 0; i < 4; i++) {
    const p = localParts(value, timezone);
    const actual = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) / 1000;
    if (actual === target) return value;
    value += target - actual;
  }
  // A nonexistent local time on a DST transition moves to the first valid minute.
  for (let candidate = value - 10800; candidate <= value + 10800; candidate += 60) {
    const p = localParts(candidate, timezone);
    if (`${p.year}-${p.month}-${p.day}` === date && `${p.hour}:${p.minute}` >= time) return candidate;
  }
  throw new Error(`无法解析签到时间 ${date} ${time} (${timezone})`);
}
function accountFromTask(task: Task): ScheduledAccount {
  return { provider: task.provider, accountId: task.account_id, label: task.label, siteName: task.site_name };
}
function resultFromTask(task: Task): RunResult {
  return task.result_json ? JSON.parse(task.result_json) as RunResult : { success: true, status: 'skipped', errorMessage: '当日未执行' };
}
function isTerminal(task: Task): boolean {
  return ['success', 'failed', 'skipped'].includes(task.state);
}

export class PersistentCheckinScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private stopped = false;
  private recovered = false;
  private preparing: Promise<Batch> | null = null;
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(private readonly db: D1Database, private readonly deps: SchedulerDependencies) {
    this.now = deps.now ?? (() => Math.floor(Date.now() / 1000));
    this.random = deps.random ?? Math.random;
  }
  private async all<T>(sql: string, values: unknown[] = []): Promise<T[]> {
    return (await this.db.prepare(sql).bind(...values).all<T>()).results;
  }
  private async run(sql: string, values: unknown[] = []): Promise<void> {
    await this.db.prepare(sql).bind(...values).run();
  }
  private integer(min: number, max: number): number {
    return min + Math.floor(Math.min(0.999999999999, Math.max(0, this.random())) * (max - min + 1));
  }
  async start(): Promise<void> {
    this.stopped = false;
    await this.prepareDay();
    this.timer = setInterval(() => { void this.tick().catch((error) => console.error('[CheckinScheduler]', error)); }, 30_000);
    void this.tick().catch((error) => console.error('[CheckinScheduler]', error));
  }
  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  // Called before settings writes, so today's snapshot survives settings changes.
  async prepareDay(): Promise<Batch> {
    this.preparing ??= this.createDay().finally(() => { this.preparing = null; });
    return this.preparing;
  }
  private async createDay(): Promise<Batch> {
    const now = this.now();
    const current = await this.db.prepare('SELECT * FROM checkin_daily_batches WHERE day_end_at > ? ORDER BY created_at DESC LIMIT 1').bind(now).first<Batch>();
    if (current) return current;
    const settings = await this.deps.getSettings();
    const date = scheduleLocalDate(now, settings.timezone);
    await this.run('INSERT OR IGNORE INTO checkin_scheduler_meta (id, activation_date) VALUES (1, ?)', [nextDate(date)]);
    const meta = await this.db.prepare('SELECT activation_date FROM checkin_scheduler_meta WHERE id = 1').first<{ activation_date: string }>();
    const start = scheduleTimestamp(date, settings.scheduleMode === 'random' ? settings.randomStartTime : settings.checkinTime, settings.timezone);
    const end = settings.scheduleMode === 'random' ? scheduleTimestamp(date, settings.randomEndTime, settings.timezone) : start + 59;
    const planned = settings.scheduleMode === 'random' ? start + this.integer(0, Math.floor((end - start) / 60)) * 60 : start;
    // Include the final minute: a 30-second poll must still be able to run at 18:00.
    const windowEnd = settings.scheduleMode === 'random' ? end + 59 : end;
    const inactive = date < meta!.activation_date;
    await this.run(`INSERT OR IGNORE INTO checkin_daily_batches
      (local_date, timezone, settings_json, planned_at, window_end_at, day_end_at, state, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [date, settings.timezone, JSON.stringify(settings), planned, windowEnd,
      scheduleTimestamp(nextDate(date), '00:00', settings.timezone), inactive || now > windowEnd ? 'skipped' : 'pending', now]);
    console.info(`[CheckinScheduler] 每日计划 date=${date} plannedAt=${planned} timezone=${settings.timezone} mode=${settings.scheduleMode} inactive=${inactive}`);
    return (await this.db.prepare('SELECT * FROM checkin_daily_batches WHERE local_date = ?').bind(date).first<Batch>())!;
  }
  private tasks(batch: Batch): Promise<Task[]> {
    return this.all<Task>('SELECT * FROM checkin_account_tasks WHERE local_date = ? ORDER BY position', [batch.local_date]);
  }
  private async saveResult(task: Task, state: Task['state'], result: RunResult, nextRun: number | null = null): Promise<void> {
    await this.run(`UPDATE checkin_account_tasks SET state = ?, result_json = ?, next_run_at = ?,
      had_failure = CASE WHEN ? = 'failed' THEN 1 ELSE had_failure END
      WHERE local_date = ? AND provider = ? AND account_id = ?`,
    [state, JSON.stringify(result), nextRun, result.status, task.local_date, task.provider, task.account_id]);
  }
  private async finishFailure(batch: Batch, task: Task, message: string, result?: RunResult): Promise<void> {
    const settings = JSON.parse(batch.settings_json) as ScheduleSettings;
    const nextRun = Math.max(this.now() + this.integer(settings.retryMinMinutes, settings.retryMaxMinutes) * 60, result?.retryAt || 0);
    const retry = result?.retryable !== false && task.attempts <= settings.maxRetries && nextRun < batch.day_end_at;
    await this.saveResult(task, retry ? 'retry' : 'failed', { ...result, success: false, status: 'failed', errorMessage: result?.errorMessage || message }, retry ? nextRun : null);
  }
  private async reconcile(batch: Batch, task: Task): Promise<boolean> {
    const inspection = await this.deps.inspect(accountFromTask(task), batch.local_date, batch.timezone);
    if (!inspection.enabled) {
      await this.saveResult(task, 'skipped', { success: true, status: 'skipped', errorMessage: '账号已删除、禁用或关闭自动签到' });
      return true;
    }
    if (inspection.success) {
      await this.saveResult(task, 'success', inspection.success);
      return true;
    }
    return false;
  }
  async tick(): Promise<void> {
    if (this.ticking || this.stopped) return;
    this.ticking = true;
    try {
      if (!this.recovered) {
        let allRecovered = true;
        const interrupted = await this.all<Task>("SELECT * FROM checkin_account_tasks WHERE state = 'running'");
        for (const task of interrupted) {
          const batch = (await this.db.prepare('SELECT * FROM checkin_daily_batches WHERE local_date = ?').bind(task.local_date).first<Batch>())!;
          const recovery = await withCheckinAccountLock(task.provider, task.account_id, async () => {
            if (!await this.reconcile(batch, task)) {
              // dian115 persists outgoing Telegram boundaries. Its executor only reads
              // the previous reply when recovering; never generically replay a send.
              if (task.provider === 'dian115') {
                const unknown = { success: false, status: 'failed' as const, retryable: false, errorMessage: 'Telegram 签到结果未确认，请手动检查' };
                const result = this.deps.recover ? await this.deps.recover(accountFromTask(task)).catch(() => unknown) : unknown;
                if (result.success) await this.saveResult(task, 'success', result);
                else await this.finishFailure(batch, task, result.errorMessage || '签到结果未确认', result);
              } else await this.finishFailure(batch, task, '上次执行因服务中断而未完成');
            }
          });
          if (recovery.busy) allRecovered = false;
        }
        this.recovered = allRecovered;
      }
      await this.expireDays();
      const batch = await this.prepareDay();
      if (batch.state === 'pending' && this.now() > batch.window_end_at) {
        await this.run("UPDATE checkin_daily_batches SET state = 'skipped' WHERE local_date = ?", [batch.local_date]);
      } else if (batch.state === 'pending' && this.now() >= batch.planned_at) {
        const accounts = await this.deps.listAccounts();
        for (const [position, account] of accounts.entries()) {
          await this.run(`INSERT OR IGNORE INTO checkin_account_tasks
            (local_date, provider, account_id, position, label, site_name, state, next_run_at)
            VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
          [batch.local_date, account.provider, account.accountId, position, account.label, account.siteName, this.now()]);
        }
        await this.run("UPDATE checkin_daily_batches SET state = 'running' WHERE local_date = ?", [batch.local_date]);
        batch.state = 'running';
      }
      if (batch.state === 'running') {
        const tasks = await this.tasks(batch);
        const initialPending = tasks.some((task) => task.state === 'pending');
        for (const task of tasks) {
          if (this.stopped || this.now() >= batch.day_end_at) break;
          if (isTerminal(task) || task.state === 'running') continue;
          const locked = await withCheckinAccountLock(task.provider, task.account_id, async () => {
            if (await this.reconcile(batch, task)) return false;
            if (task.state === 'retry' && initialPending) return false;
            if (task.next_run_at != null && this.now() < task.next_run_at) return false;
            if (this.stopped || this.now() >= batch.day_end_at) return false;
            // The attempt is durable before making any external request.
            await this.run(`UPDATE checkin_account_tasks SET state = 'running', attempts = attempts + 1
              WHERE local_date = ? AND provider = ? AND account_id = ?`, [task.local_date, task.provider, task.account_id]);
            task.attempts += 1;
            console.info(`[CheckinScheduler] 执行 date=${task.local_date} provider=${task.provider} accountId=${task.account_id} attempt=${task.attempts}`);
            let result: RunResult;
            try {
              result = await this.deps.execute(accountFromTask(task));
            } catch (error) {
              const message = error instanceof Error ? error.message : '签到执行异常';
              await this.deps.recordError(accountFromTask(task), message).catch((logError) => console.error('[CheckinScheduler] 记录异常失败', logError));
              result = { success: false, status: 'failed', errorMessage: message };
            }
            if (result.status === 'skipped') await this.saveResult(task, 'skipped', result);
            else if (result.status === 'failed' || result.success === false) await this.finishFailure(batch, task, result.errorMessage || '签到失败', result);
            else await this.saveResult(task, 'success', result);
            console.info(`[CheckinScheduler] 执行结束 date=${task.local_date} provider=${task.provider} accountId=${task.account_id} status=${result.status || (result.success === false ? 'failed' : 'success')}`);
            return true;
          });
          if (!locked.busy && locked.value && this.deps.betweenAccounts) await this.deps.betweenAccounts();
        }
      }
      await this.expireDays();
      await this.deliverSummaries();
    } finally {
      this.ticking = false;
    }
  }
  private async expireDays(): Promise<void> {
    const batches = await this.all<Batch>("SELECT * FROM checkin_daily_batches WHERE day_end_at <= ? AND state IN ('pending', 'running')", [this.now()]);
    for (const batch of batches) {
      for (const task of await this.tasks(batch)) {
        if (isTerminal(task)) continue;
        const result = resultFromTask(task);
        await this.saveResult(task, task.attempts ? 'failed' : 'skipped', {
          ...result, success: task.attempts === 0, status: task.attempts ? 'failed' : 'skipped',
          errorMessage: `${result.errorMessage ? `${result.errorMessage}；` : ''}当日已结束，不再补试`
        });
      }
      await this.run('UPDATE checkin_daily_batches SET state = ? WHERE local_date = ?', [batch.state === 'pending' ? 'skipped' : 'completed', batch.local_date]);
    }
  }
  private async deliverSummaries(): Promise<void> {
    const batches = await this.all<Batch>("SELECT * FROM checkin_daily_batches WHERE state IN ('running', 'completed') AND final_notified = 0 ORDER BY local_date");
    for (const batch of batches) {
      const tasks = await this.tasks(batch);
      if (tasks.some((task) => task.state === 'pending' || task.state === 'running')) continue;
      const items = tasks.map((task) => ({ accountId: task.account_id, label: task.label, siteName: task.site_name, result: resultFromTask(task) }));
      const pending = tasks.filter((task) => task.state === 'retry').length;
      const settings = JSON.parse(batch.settings_json) as ScheduleSettings;
      const summary: ScheduleSummary = {
        phase: 'initial', localDate: batch.local_date, timezone: batch.timezone, pendingRetries: pending,
        recovered: tasks.filter((task) => task.had_failure && task.state === 'success').length,
        maxRetries: settings.maxRetries, retryMinMinutes: settings.retryMinMinutes, retryMaxMinutes: settings.retryMaxMinutes
      };
      if (!batch.initial_summary_json) {
        batch.initial_summary_json = JSON.stringify({ items, summary });
        await this.run('UPDATE checkin_daily_batches SET initial_summary_json = ? WHERE local_date = ?', [batch.initial_summary_json, batch.local_date]);
      }
      if (!pending) await this.run("UPDATE checkin_daily_batches SET state = 'completed' WHERE local_date = ?", [batch.local_date]);
      if (batch.notification_retry_at > this.now()) continue;
      try {
        if (!batch.initial_notified) {
          const initial = JSON.parse(batch.initial_summary_json) as { items: PublicCheckinNotificationItem[]; summary: ScheduleSummary };
          await this.deps.notify(initial.items, initial.summary);
          await this.run('UPDATE checkin_daily_batches SET initial_notified = 1, notification_retry_at = 0 WHERE local_date = ?', [batch.local_date]);
        }
        if (!pending) {
          const initial = JSON.parse(batch.initial_summary_json) as { summary: ScheduleSummary };
          if (initial.summary.pendingRetries > 0) await this.deps.notify(items, { ...summary, phase: 'final' });
          await this.run('UPDATE checkin_daily_batches SET final_notified = 1, notification_retry_at = 0 WHERE local_date = ?', [batch.local_date]);
        }
      } catch (error) {
        await this.run('UPDATE checkin_daily_batches SET notification_retry_at = ? WHERE local_date = ?', [this.now() + 300, batch.local_date]);
        console.warn('[CheckinScheduler] 汇总通知发送失败，稍后重试', error);
      }
    }
  }
}

// Read-only: opening the UI never creates a batch or triggers a checkin.
export async function readCheckinSchedulerStatus(db: D1Database, timezone: string, now = Math.floor(Date.now() / 1000)): Promise<CheckinSchedulerStatus> {
  const meta = await db.prepare('SELECT activation_date FROM checkin_scheduler_meta WHERE id = 1').first<{ activation_date: string }>();
  const batch = await db.prepare('SELECT * FROM checkin_daily_batches WHERE day_end_at > ? ORDER BY created_at DESC LIMIT 1').bind(now).first<Batch>();
  if (!batch) return { localDate: scheduleLocalDate(now, timezone), timezone, activationDate: meta?.activation_date ?? null, state: 'inactive', plannedAt: null, pendingRetries: 0, nextRunAt: null, policy: null };
  const tasks = (await db.prepare("SELECT * FROM checkin_account_tasks WHERE local_date = ? AND state IN ('pending', 'retry')").bind(batch.local_date).all<Task>()).results;
  return {
    localDate: batch.local_date, timezone: batch.timezone, activationDate: meta?.activation_date ?? null,
    state: batch.state, plannedAt: batch.state === 'skipped' ? null : batch.planned_at,
    pendingRetries: tasks.filter((task) => task.state === 'retry').length,
    nextRunAt: batch.state === 'pending' ? batch.planned_at : tasks.length ? Math.min(...tasks.map((task) => task.next_run_at ?? now)) : null,
    policy: JSON.parse(batch.settings_json) as ScheduleSettings
  };
}
