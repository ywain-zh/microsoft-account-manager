import { executeCheckin, refreshAnyRouterSchedulerBalance } from './public-checkin.ts';
import { executeGladosCheckin } from './glados-checkin.ts';
import { executeDian115DailyTasks } from './dian115-checkin.ts';
import { wheelDay } from './dian115-wheel.ts';
import { scheduleTimestamp, type ScheduledAccount, type SchedulerDependencies } from './checkin-scheduler.ts';
import type { CheckinProvider } from './checkin-lock.ts';

const tables: Record<CheckinProvider, { accounts: string; logs: string }> = {
  public: { accounts: 'public_checkin_accounts', logs: 'public_checkin_logs' },
  glados: { accounts: 'glados_checkin_accounts', logs: 'glados_checkin_logs' },
  dian115: { accounts: 'dian115_checkin_accounts', logs: 'dian115_checkin_logs' }
};

export function schedulerAccountDependencies(db: D1Database): Pick<SchedulerDependencies, 'listAccounts' | 'inspect' | 'execute' | 'recover' | 'recordError' | 'betweenAccounts'> {
  return {
    async listAccounts() {
      const accounts: ScheduledAccount[] = [];
      for (const provider of ['public', 'glados', 'dian115'] as const) {
        const sql = provider === 'public'
          ? `SELECT a.id, a.label, s.name AS site_name FROM public_checkin_accounts a
             JOIN public_checkin_sites s ON s.id = a.site_id
             WHERE a.checkin_enabled = 1 AND a.status <> 'disabled' ORDER BY COALESCE(a.created_at, a.id), a.id`
          : `SELECT id, label FROM ${tables[provider].accounts} WHERE checkin_enabled = 1 AND status <> 'disabled' ORDER BY id`;
        const rows = (await db.prepare(sql).all<{ id: number; label: string; site_name?: string }>()).results;
        accounts.push(...rows.map((row) => ({ provider, accountId: row.id, label: row.label, siteName: row.site_name || (provider === 'glados' ? 'GLaDOS' : 'dian115') })));
      }
      return accounts;
    },
    async inspect(account, date, timezone) {
      const table = tables[account.provider];
      const row = await db.prepare(`SELECT status, checkin_enabled${account.provider === 'dian115' ? ', wheel_enabled' : ''} FROM ${table.accounts} WHERE id = ?`).bind(account.accountId).first<{ status: string; checkin_enabled: number; wheel_enabled?: number }>();
      if (!row || row.status === 'disabled' || row.checkin_enabled !== 1) return { enabled: false };
      if (account.provider === 'dian115') timezone = 'Asia/Shanghai';
      const nextDate = new Date(Date.parse(`${date}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
      const success = await db.prepare(`SELECT reward, reward_note FROM ${table.logs}
        WHERE account_id = ? AND status = 'success' AND executed_at >= ? AND executed_at < ? ORDER BY executed_at DESC, id DESC LIMIT 1`)
        .bind(account.accountId, scheduleTimestamp(date, '00:00', timezone), scheduleTimestamp(nextDate, '00:00', timezone))
        .first<{ reward: number | null; reward_note: string | null }>();
      if (success && account.provider === 'dian115') {
        const pending = await db.prepare("SELECT account_id FROM dian115_wheel_attempts WHERE account_id=? AND state IN ('preparing','sending','sent','unknown') LIMIT 1").bind(account.accountId).first();
        if (pending) return { enabled: true };
        if (row.wheel_enabled === 1) {
          const wheel = await wheelDay(db, account.accountId, date);
          if (!wheel?.result?.success || wheel.state !== 'confirmed') return { enabled: true };
          return { enabled: true, success: { success: true, status: 'success', reward: success.reward, rewardNote: success.reward_note || '今日已签到', wheel: wheel.result, balanceAfter: wheel.result.points } };
        }
      }
      if (success && account.provider === 'public') {
        return { enabled: true, success: { success: true, status: 'success', reward: success.reward, rewardNote: success.reward_note || '今日已签到', ...await refreshAnyRouterSchedulerBalance(db, account.accountId) } };
      }
      return { enabled: true, success: success ? { success: true, status: 'success', reward: success.reward, rewardNote: success.reward_note || '今日已签到' } : undefined };
    },
    async execute(account) {
      if (account.provider === 'public') return executeCheckin(db, account.accountId, 'scheduler');
      if (account.provider === 'glados') return (await executeGladosCheckin(db, account.accountId, 'scheduler')).result;
      return (await executeDian115DailyTasks(db, account.accountId, 'scheduler')).result;
    },
    async recover(account) {
      return (await executeDian115DailyTasks(db, account.accountId, 'scheduler', true)).result;
    },
    async recordError(account, message) {
      const table = tables[account.provider];
      await db.prepare(`INSERT INTO ${table.logs} (account_id, triggered_by, status, error_message) VALUES (?, 'scheduler', 'failed', ?)`)
        .bind(account.accountId, message).run();
      await db.prepare(`UPDATE ${table.accounts} SET status = 'error', last_error = ?, updated_at = unixepoch() WHERE id = ? AND status <> 'disabled'`)
        .bind(message, account.accountId).run();
    },
    betweenAccounts: () => new Promise((resolve) => setTimeout(resolve, 1000))
  };
}
