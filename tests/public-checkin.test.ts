import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';

import {
  executeCheckin,
  parsePublicCheckinRewardAmount,
  registerPublicCheckinRoutes,
  publicCheckinTestHooks
} from '../server/runtime/public-checkin.ts';
import { AnyRouterRequestQueue } from '../server/runtime/anyrouter-request-queue.ts';

process.env.PUBLIC_CHECKIN_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const DEFAULT_PROBE_RATE_LIMIT = {
  windowSeconds: 60 as const,
  warningThreshold: 4 as const,
  blockedThreshold: 5 as const,
  usedCount: 0,
  remainingCount: 4,
  retryAfterSeconds: 0,
  shouldWarn: false,
  blocked: false
};

type MemorySiteRow = {
  id: number;
  name: string;
  url: string;
  platform: 'new-api' | 'one-api' | 'onehub';
  created_at: number;
  updated_at: number;
};

type MemoryAccountRow = {
  id: number;
  site_id: number;
  label: string;
  credential_type: 'password' | 'access_token' | 'cookie';
  credential_data: string;
  api_key_data: string | null;
  balance: number | null;
  balance_updated_at: number | null;
  checkin_enabled: number;
  use_proxy: number;
  status: 'active' | 'disabled' | 'error';
  last_error: string | null;
  created_at: number;
  updated_at: number;
};

type MemoryAnnouncementRow = {
  id: number;
  site_id: number;
  source_key: string;
  title: string;
  content: string;
  level: 'info' | 'warning' | 'error';
  source_url: string | null;
  first_seen_at: number;
  last_seen_at: number;
  read_at: number | null;
};

type MemoryBaselineRow = {
  id: number;
  account_id: number;
  local_date: string;
  baseline_balance: number;
  captured_at: number;
  created_at: number;
  updated_at: number;
};

type MemoryLogRow = {
  id: number;
  account_id: number;
  triggered_by: 'scheduler' | 'manual';
  status: 'success' | 'failed' | 'skipped';
  reward: number | null;
  reward_note: string | null;
  error_message: string | null;
  executed_at: number;
};

class PublicCheckinMemoryStatement implements D1PreparedStatement {
  private readonly database: PublicCheckinMemoryD1Database;
  private readonly query: string;
  private readonly values: unknown[];

  constructor(database: PublicCheckinMemoryD1Database, query: string, values: unknown[] = []) {
    this.database = database;
    this.query = query;
    this.values = values;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new PublicCheckinMemoryStatement(this.database, this.query, values);
  }

  async first<T>(): Promise<T | null> {
    if (/SELECT value FROM app_settings WHERE key = \? LIMIT 1/i.test(this.query)) {
      const value = this.database.appSettings.get(String(this.values[0]));
      return value == null ? null : { value } as T;
    }

    if (/FROM public_checkin_accounts a\s+INNER JOIN public_checkin_sites s/i.test(this.query)) {
      const accountIdMatch = /WHERE a\.id = \?/i.test(this.query);
      const siteIdMatch = /WHERE a\.site_id = \?/i.test(this.query);
      const account = accountIdMatch
        ? this.database.accounts.find((item) => item.id === Number(this.values[0]))
        : siteIdMatch
          ? this.database.accounts
            .filter((item) => item.site_id === Number(this.values[0]))
            .sort((left, right) => right.id - left.id)[0]
          : null;
      return account ? this.database.joinAccount(account) as T : null;
    }

    throw new Error(`Unsupported first query: ${this.query}`);
  }

  async all<T>(): Promise<{ results: T[]; success: boolean; meta: D1Result['meta'] }> {
    if (/SELECT key, value FROM public_checkin_settings/i.test(this.query)) {
      return {
        results: Array.from(this.database.settings.entries()).map(([key, value]) => ({ key, value })) as T[],
        success: true,
        meta: { rows_read: this.database.settings.size }
      };
    }

    if (/FROM public_checkin_announcements\s+WHERE site_id = \?/i.test(this.query)) {
      const siteId = Number(this.values[0]);
      const results = this.database.announcements
        .filter((item) => item.site_id === siteId)
        .sort((left, right) => (right.first_seen_at - left.first_seen_at) || (right.id - left.id));
      return { results: results as T[], success: true, meta: { rows_read: results.length } };
    }

    if (/FROM public_checkin_announcements\s+WHERE read_at IS NULL/i.test(this.query)) {
      const counts = new Map<number, number>();
      for (const item of this.database.announcements) {
        if (item.read_at == null) {
          counts.set(item.site_id, (counts.get(item.site_id) || 0) + 1);
        }
      }
      const results = Array.from(counts.entries()).map(([site_id, count]) => ({ site_id, count }));
      return { results: results as T[], success: true, meta: { rows_read: results.length } };
    }

    if (/FROM public_checkin_daily_balance_baselines/i.test(this.query)) {
      const localDate = String(this.values[0]);
      const results = this.database.baselines.filter((item) => item.local_date === localDate);
      return { results: results as T[], success: true, meta: { rows_read: results.length } };
    }

    if (/FROM public_checkin_logs/i.test(this.query)) {
      let results = this.database.logs.slice();
      if (/account_id = \?/i.test(this.query)) {
        results = results.filter((item) => item.account_id === Number(this.values[0]));
      }
      if (/status = 'success'/i.test(this.query)) {
        results = results.filter((item) => item.status === 'success');
      }
      if (/reward IS NOT NULL/i.test(this.query)) {
        results = results.filter((item) => item.reward != null);
      }
      if (/reward > 0/i.test(this.query)) {
        results = results.filter((item) => typeof item.reward === 'number' && item.reward > 0);
      }
      if (/ORDER BY executed_at DESC, id DESC/i.test(this.query)) {
        results = results.sort((left, right) => (right.executed_at - left.executed_at) || (right.id - left.id));
      }
      return { results: results as T[], success: true, meta: { rows_read: results.length } };
    }

    if (/FROM public_checkin_accounts/i.test(this.query) && /SELECT DISTINCT site_id/i.test(this.query)) {
      const results = Array.from(new Set(this.database.accounts.map((item) => item.site_id)))
        .sort((left, right) => left - right)
        .map((site_id) => ({ site_id }));
      return { results: results as T[], success: true, meta: { rows_read: results.length } };
    }

    if (/FROM public_checkin_accounts a\s+INNER JOIN public_checkin_sites s/i.test(this.query)) {
      const results = this.database.accounts
        .slice()
        .sort((left, right) => left.id - right.id)
        .map((account) => this.database.joinAccount(account));
      return { results: results as T[], success: true, meta: { rows_read: results.length } };
    }

    throw new Error(`Unsupported all query: ${this.query}`);
  }

  async run(): Promise<D1Result> {
    if (/INSERT INTO public_checkin_sites/i.test(this.query)) {
      const row: MemorySiteRow = {
        id: this.database.nextSiteId++,
        name: String(this.values[0]),
        url: String(this.values[1]),
        platform: this.values[2] as MemorySiteRow['platform'],
        created_at: Number(this.values[3]),
        updated_at: Number(this.values[4])
      };
      this.database.sites.push(row);
      return { success: true, meta: { changes: 1, rows_written: 1, last_row_id: row.id } };
    }

    if (/INSERT INTO public_checkin_accounts/i.test(this.query)) {
      const row: MemoryAccountRow = {
        id: this.database.nextAccountId++,
        site_id: Number(this.values[0]),
        label: String(this.values[1]),
        credential_type: this.values[2] as MemoryAccountRow['credential_type'],
        credential_data: String(this.values[3]),
        api_key_data: this.values[4] == null ? null : String(this.values[4]),
        balance: null,
        balance_updated_at: null,
        checkin_enabled: 1,
        use_proxy: 0,
        status: 'active',
        last_error: null,
        created_at: Number(this.values[5]),
        updated_at: Number(this.values[6])
      };
      this.database.accounts.push(row);
      return { success: true, meta: { changes: 1, rows_written: 1, last_row_id: row.id } };
    }

    if (/INSERT INTO public_checkin_announcements/i.test(this.query)) {
      const row: MemoryAnnouncementRow = {
        id: this.database.nextAnnouncementId++,
        site_id: Number(this.values[0]),
        source_key: String(this.values[1]),
        title: String(this.values[2]),
        content: String(this.values[3]),
        level: this.values[4] as MemoryAnnouncementRow['level'],
        source_url: this.values[5] == null ? null : String(this.values[5]),
        first_seen_at: Number(this.values[6]),
        last_seen_at: Number(this.values[7]),
        read_at: null
      };
      this.database.announcements.push(row);
      return { success: true, meta: { changes: 1, rows_written: 1, last_row_id: row.id } };
    }

    if (/INSERT INTO public_checkin_daily_balance_baselines/i.test(this.query)) {
      const accountId = Number(this.values[0]);
      const localDate = String(this.values[1]);
      const existing = this.database.baselines.find((item) => item.account_id === accountId && item.local_date === localDate);
      if (existing) {
        if (/DO NOTHING/i.test(this.query)) {
          return { success: true, meta: { changes: 0, rows_written: 0, last_row_id: existing.id } };
        }
        existing.baseline_balance = Number(this.values[2]);
        existing.captured_at = Number(this.values[3]);
        existing.updated_at = Number(this.values[5]);
        return { success: true, meta: { changes: 1, rows_written: 1, last_row_id: existing.id } };
      }

      const row: MemoryBaselineRow = {
        id: this.database.nextBaselineId++,
        account_id: accountId,
        local_date: localDate,
        baseline_balance: Number(this.values[2]),
        captured_at: Number(this.values[3]),
        created_at: Number(this.values[4]),
        updated_at: Number(this.values[5])
      };
      this.database.baselines.push(row);
      return { success: true, meta: { changes: 1, rows_written: 1, last_row_id: row.id } };
    }

    if (/INSERT INTO public_checkin_logs/i.test(this.query)) {
      const row: MemoryLogRow = {
        id: this.database.nextLogId++,
        account_id: Number(this.values[0]),
        triggered_by: this.values[1] as MemoryLogRow['triggered_by'],
        status: this.values[2] as MemoryLogRow['status'],
        reward: this.values[3] == null ? null : Number(this.values[3]),
        reward_note: this.values[4] == null ? null : String(this.values[4]),
        error_message: this.values[5] == null ? null : String(this.values[5]),
        executed_at: Number(this.values[6])
      };
      this.database.logs.push(row);
      return { success: true, meta: { changes: 1, rows_written: 1, last_row_id: row.id } };
    }

    if (/UPDATE public_checkin_accounts\s+SET balance = \?/i.test(this.query)) {
      const accountId = Number(this.values[3]);
      const row = this.database.accounts.find((item) => item.id === accountId);
      if (row) {
        row.balance = Number(this.values[0]);
        row.balance_updated_at = Number(this.values[1]);
        row.last_error = null;
        row.status = 'active';
        row.updated_at = Number(this.values[2]);
      }
      return { success: true, meta: { changes: row ? 1 : 0, rows_written: row ? 1 : 0 } };
    }

    if (/UPDATE public_checkin_accounts\s+SET last_error = \?/i.test(this.query)) {
      const accountId = Number(this.values[3]);
      const row = this.database.accounts.find((item) => item.id === accountId);
      if (row) {
        row.last_error = this.values[0] == null ? null : String(this.values[0]);
        if (this.values[1] != null) {
          row.status = this.values[1] as MemoryAccountRow['status'];
        }
        row.updated_at = Number(this.values[2]);
      }
      return { success: true, meta: { changes: row ? 1 : 0, rows_written: row ? 1 : 0 } };
    }

    if (/UPDATE public_checkin_accounts\s+SET credential_type = \?/i.test(this.query)) {
      const row = this.database.accounts.find((item) => item.id === Number(this.values[3]));
      if (row) {
        row.credential_type = this.values[0] as MemoryAccountRow['credential_type'];
        row.credential_data = String(this.values[1]);
        row.updated_at = Number(this.values[2]);
      }
      return { success: true, meta: { changes: row ? 1 : 0, rows_written: row ? 1 : 0 } };
    }

    if (/UPDATE public_checkin_announcements\s+SET title = \?/i.test(this.query)) {
      const row = this.database.announcements.find((item) => item.id === Number(this.values[5]));
      if (row) {
        row.title = String(this.values[0]);
        row.content = String(this.values[1]);
        row.level = this.values[2] as MemoryAnnouncementRow['level'];
        row.source_url = this.values[3] == null ? null : String(this.values[3]);
        row.last_seen_at = Number(this.values[4]);
      }
      return { success: true, meta: { changes: row ? 1 : 0, rows_written: row ? 1 : 0 } };
    }

    if (/UPDATE public_checkin_announcements\s+SET read_at = \?/i.test(this.query)) {
      let changes = 0;
      const readAt = Number(this.values[0]);
      const siteId = Number(this.values[1]);
      for (const row of this.database.announcements) {
        if (row.site_id === siteId && row.read_at == null) {
          row.read_at = readAt;
          changes += 1;
        }
      }
      return { success: true, meta: { changes, rows_written: changes } };
    }

    if (/INSERT INTO public_checkin_settings/i.test(this.query)) {
      this.database.settings.set(String(this.values[0]), String(this.values[1]));
      return { success: true, meta: { changes: 1, rows_written: 1 } };
    }

    if (/INSERT INTO app_settings/i.test(this.query)) {
      this.database.appSettings.set(String(this.values[0]), String(this.values[1]));
      return { success: true, meta: { changes: 1, rows_written: 1 } };
    }

    throw new Error(`Unsupported run query: ${this.query}`);
  }
}

class PublicCheckinMemoryD1Database implements D1Database {
  readonly sites: MemorySiteRow[] = [];
  readonly accounts: MemoryAccountRow[] = [];
  readonly announcements: MemoryAnnouncementRow[] = [];
  readonly baselines: MemoryBaselineRow[] = [];
  readonly logs: MemoryLogRow[] = [];
  readonly settings = new Map<string, string>();
  readonly appSettings = new Map<string, string>();
  nextSiteId = 1;
  nextAccountId = 1;
  nextAnnouncementId = 1;
  nextBaselineId = 1;
  nextLogId = 1;

  prepare(query: string): D1PreparedStatement {
    return new PublicCheckinMemoryStatement(this, query);
  }

  async exec(): Promise<D1Result> {
    return { success: true, meta: {} };
  }

  joinAccount(account: MemoryAccountRow): Record<string, unknown> {
    const site = this.sites.find((item) => item.id === account.site_id);
    if (!site) throw new Error(`Missing site ${account.site_id}`);
    return {
      account_id: account.id,
      site_id: account.site_id,
      label: account.label,
      credential_type: account.credential_type,
      credential_data: account.credential_data,
      api_key_data: account.api_key_data,
      balance: account.balance,
      balance_updated_at: account.balance_updated_at,
      checkin_enabled: account.checkin_enabled,
      use_proxy: account.use_proxy,
      status: account.status,
      last_error: account.last_error,
      account_created_at: account.created_at,
      account_updated_at: account.updated_at,
      site_name: site.name,
      site_url: site.url,
      site_platform: site.platform,
      site_created_at: site.created_at,
      site_updated_at: site.updated_at
    };
  }
}

async function createPublicCheckinDb(): Promise<{
  db: PublicCheckinMemoryD1Database;
  cleanup: () => Promise<void>;
}> {
  return {
    db: new PublicCheckinMemoryD1Database(),
    cleanup: async () => {}
  };
}

async function seedPublicCheckinAccount(db: PublicCheckinMemoryD1Database, siteId?: number): Promise<{
  siteId: number;
  accountId: number;
}> {
  const now = Math.floor(Date.now() / 1000);
  const resolvedSiteId = siteId ?? Number((await db.prepare(`
    INSERT INTO public_checkin_sites (name, url, platform, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind('测试公益站', 'https://public.example.test', 'new-api', now, now).run()).meta.last_row_id);

  const credential = publicCheckinTestHooks.encryptCredential(JSON.stringify({
    type: 'access_token',
    accessToken: 'sk-test'
  }));
  const apiKey = publicCheckinTestHooks.encryptCredential('sk-model-test');
  const accountId = Number((await db.prepare(`
    INSERT INTO public_checkin_accounts (
      site_id,
      label,
      credential_type,
      credential_data,
      api_key_data,
      checkin_enabled,
      use_proxy,
      status,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, 1, 0, 'active', ?, ?)
  `).bind(resolvedSiteId, `测试账号 ${now}`, 'access_token', credential, apiKey, now, now).run()).meta.last_row_id);

  return { siteId: resolvedSiteId, accountId };
}

async function withFakeNow<T>(timestampSeconds: number, callback: () => Promise<T> | T): Promise<T> {
  const originalNow = Date.now;
  Date.now = () => timestampSeconds * 1000;
  try {
    return await callback();
  } finally {
    Date.now = originalNow;
  }
}

function setMemoryAccountBalance(
  db: PublicCheckinMemoryD1Database,
  accountId: number,
  balance: number,
  updatedAt: number
): void {
  const account = db.accounts.find((item) => item.id === accountId);
  if (!account) throw new Error(`Missing account ${accountId}`);
  account.balance = balance;
  account.balance_updated_at = updatedAt;
  account.status = 'active';
  account.last_error = null;
  account.updated_at = updatedAt;
}

function addMemoryBaseline(
  db: PublicCheckinMemoryD1Database,
  accountId: number,
  localDate: string,
  balance: number,
  capturedAt: number
): void {
  db.baselines.push({
    id: db.nextBaselineId++,
    account_id: accountId,
    local_date: localDate,
    baseline_balance: balance,
    captured_at: capturedAt,
    created_at: capturedAt,
    updated_at: capturedAt
  });
}

function addMemoryLog(
  db: PublicCheckinMemoryD1Database,
  accountId: number,
  reward: number | null,
  executedAt: number,
  status: MemoryLogRow['status'] = 'success'
): void {
  db.logs.push({
    id: db.nextLogId++,
    account_id: accountId,
    triggered_by: 'manual',
    status,
    reward,
    reward_note: null,
    error_message: null,
    executed_at: executedAt
  });
}

test('normalizes raw headers into a safe Cookie header', () => {
  const cookie = publicCheckinTestHooks.normalizeCookieHeader(`
    Host: example.test
    Cookie: session=abc; theme=dark
    New-Api-User: 42
    cf_clearance=token
  `);

  assert.equal(cookie, 'session=abc; theme=dark; cf_clearance=token');
});

test('extracts New-Api-User from pasted headers', () => {
  assert.equal(
    publicCheckinTestHooks.extractPlatformUserIdFromHeaders('Cookie: a=b\nNew-Api-User: 10086'),
    10086
  );
});

test('normalizes cookie credential with injected platform user id', () => {
  const credential = publicCheckinTestHooks.normalizeCredentialInput({
    type: 'cookie',
    cookie: 'Cookie: session=abc\nNew-Api-User: 77'
  });

  assert.deepEqual(credential, {
    type: 'cookie',
    cookie: 'session=abc',
    platformUserId: 77
  });
});

test('preserves Authorization separately from pasted Cookie headers', () => {
  const credential = publicCheckinTestHooks.normalizeCredentialInput({
    type: 'cookie',
    cookie: 'Cookie: session=abc; new_api_has_session=1\nAuthorization: Bearer browser-access-token\nNew-Api-User: 77'
  });

  assert.deepEqual(credential, {
    type: 'cookie',
    cookie: 'session=abc; new_api_has_session=1',
    accessToken: 'browser-access-token',
    platformUserId: 77
  });
  assert.deepEqual(publicCheckinTestHooks.normalizeCredentialInput(credential), credential);
});

test('accepts a pasted Authorization header as an access token', () => {
  const credential = publicCheckinTestHooks.normalizeCredentialInput({
    type: 'access_token',
    accessToken: 'Authorization: Bearer browser-access-token'
  });
  assert.equal(credential.accessToken, 'browser-access-token');
});

test('removes Set-Cookie attributes from a copied refresh Cookie', () => {
  const credential = publicCheckinTestHooks.normalizeCredentialInput({
    type: 'cookie',
    cookie: 'new_api_refresh=refresh-old; Path=/api/user/auth; Expires=Tue, 29 Dec 2026 10:00:00 GMT; Max-Age=2592000; HttpOnly; SameSite=Strict'
  });
  assert.equal(credential.cookie, 'new_api_refresh=refresh-old');
});

test('encrypts and decrypts credentials with AES-256-GCM', () => {
  const plaintext = JSON.stringify({ type: 'access_token', accessToken: 'sk-test' });
  const encrypted = publicCheckinTestHooks.encryptCredential(plaintext);

  assert.notEqual(encrypted, plaintext);
  assert.equal(publicCheckinTestHooks.decryptCredentialText(encrypted), plaintext);
});

test('decrypts stored model api key with the same encryption helper', () => {
  const encrypted = publicCheckinTestHooks.encryptCredential('sk-model-test');

  assert.equal(
    publicCheckinTestHooks.decryptAccountApiKey({ api_key_data: encrypted }),
    'sk-model-test'
  );
  assert.equal(publicCheckinTestHooks.decryptAccountApiKey({ api_key_data: null }), '');
});

test('parses reward amounts from common CheckinHub messages', () => {
  assert.equal(parsePublicCheckinRewardAmount('签到成功，获得 1,024 点额度'), 1024);
  assert.equal(parsePublicCheckinRewardAmount('reward +3.5'), 3.5);
  assert.equal(parsePublicCheckinRewardAmount('今天已经签到过了'), undefined);
});

test('infers checkin reward from positive balance delta', () => {
  assert.equal(publicCheckinTestHooks.inferPublicCheckinRewardFromBalanceDelta(18.00, 18.50), 0.5);
  assert.equal(publicCheckinTestHooks.inferPublicCheckinRewardFromBalanceDelta(18.00, 18.00), null);
  assert.equal(publicCheckinTestHooks.inferPublicCheckinRewardFromBalanceDelta(18.50, 18.00), null);
  assert.equal(publicCheckinTestHooks.inferPublicCheckinRewardFromBalanceDelta(null, 18.50), null);
  assert.equal(publicCheckinTestHooks.inferPublicCheckinRewardFromBalanceDelta(18.00, Number.NaN), null);
  assert.equal(publicCheckinTestHooks.inferPublicCheckinRewardFromBalanceDelta(0.1, 0.3), 0.2);
});

test('formats local dates with the configured public checkin timezone', () => {
  const timestamp = Date.UTC(2026, 5, 23, 16, 30, 0) / 1000;

  assert.equal(publicCheckinTestHooks.formatZonedLocalDate(timestamp, 'Asia/Shanghai'), '2026-06-24');
  assert.equal(publicCheckinTestHooks.formatZonedLocalDate(timestamp, 'UTC'), '2026-06-23');
});

test('resolves daily balance display state for reward priority and later usage', () => {
  assert.deepEqual(
    publicCheckinTestHooks.resolveDailyBalanceDisplayState({
      baselineBalance: null,
      currentBalance: 95,
      balanceUpdatedAt: 1000,
      todayRewardTotal: 0,
      latestPositiveReward: null
    }),
    { mode: 'none', amount: null }
  );

  assert.deepEqual(
    publicCheckinTestHooks.resolveDailyBalanceDisplayState({
      baselineBalance: 100,
      currentBalance: 95,
      balanceUpdatedAt: 1000,
      todayRewardTotal: 0,
      latestPositiveReward: null
    }),
    { mode: 'usage', amount: 5 }
  );

  assert.deepEqual(
    publicCheckinTestHooks.resolveDailyBalanceDisplayState({
      baselineBalance: 100,
      currentBalance: 105,
      balanceUpdatedAt: 1090,
      todayRewardTotal: 10,
      latestPositiveReward: { account_id: 1, reward: 10, executed_at: 1100 }
    }),
    { mode: 'reward', amount: 10 }
  );

  assert.deepEqual(
    publicCheckinTestHooks.resolveDailyBalanceDisplayState({
      baselineBalance: 100,
      currentBalance: 100,
      balanceUpdatedAt: 1200,
      todayRewardTotal: 10,
      latestPositiveReward: { account_id: 1, reward: 10, executed_at: 1100 }
    }),
    { mode: 'usage', amount: 10 }
  );

  assert.deepEqual(
    publicCheckinTestHooks.resolveDailyBalanceDisplayState({
      baselineBalance: 100,
      currentBalance: 110,
      balanceUpdatedAt: 1200,
      todayRewardTotal: 10,
      latestPositiveReward: { account_id: 1, reward: 10, executed_at: 1100 }
    }),
    { mode: 'reward', amount: 10 }
  );
});

test('lists daily usage when a same-day baseline exists and no checkin reward has run', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const now = Date.UTC(2026, 5, 24, 4, 0, 0) / 1000;

  try {
    const { accountId } = await seedPublicCheckinAccount(db);
    addMemoryBaseline(db, accountId, '2026-06-24', 100, now - 3600);
    setMemoryAccountBalance(db, accountId, 95, now);

    await withFakeNow(now, async () => {
      const accounts = await publicCheckinTestHooks.listAccounts(db);
      assert.equal(accounts[0].dailyBalanceDisplayMode, 'usage');
      assert.equal(accounts[0].dailyBalanceDisplayAmount, 5);
    });
  } finally {
    await cleanup();
  }
});

test('keeps the reward visible right after checkin, then switches to usage after later balance refresh', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const now = Date.UTC(2026, 5, 24, 4, 0, 0) / 1000;
  const rewardAt = now - 60;

  try {
    const { accountId } = await seedPublicCheckinAccount(db);
    addMemoryBaseline(db, accountId, '2026-06-24', 100, now - 3600);
    addMemoryLog(db, accountId, 10, rewardAt);

    setMemoryAccountBalance(db, accountId, 105, rewardAt - 1);
    await withFakeNow(now, async () => {
      const accounts = await publicCheckinTestHooks.listAccounts(db);
      assert.equal(accounts[0].dailyBalanceDisplayMode, 'reward');
      assert.equal(accounts[0].dailyBalanceDisplayAmount, 10);
    });

    setMemoryAccountBalance(db, accountId, 100, now);
    await withFakeNow(now, async () => {
      const accounts = await publicCheckinTestHooks.listAccounts(db);
      assert.equal(accounts[0].dailyBalanceDisplayMode, 'usage');
      assert.equal(accounts[0].dailyBalanceDisplayAmount, 10);
    });
  } finally {
    await cleanup();
  }
});

test('hides daily balance helper without a same-day baseline and after day rollover', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const now = Date.UTC(2026, 5, 24, 4, 0, 0) / 1000;

  try {
    const { accountId } = await seedPublicCheckinAccount(db);
    addMemoryBaseline(db, accountId, '2026-06-23', 100, now - 86400);
    addMemoryLog(db, accountId, 10, now - 86400);
    setMemoryAccountBalance(db, accountId, 95, now);

    await withFakeNow(now, async () => {
      const accounts = await publicCheckinTestHooks.listAccounts(db);
      assert.equal(accounts[0].dailyBalanceDisplayMode, 'none');
      assert.equal(accounts[0].dailyBalanceDisplayAmount, null);
    });
  } finally {
    await cleanup();
  }
});

test('manual balance refresh recovers a missing daily baseline', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const now = Date.UTC(2026, 5, 24, 4, 0, 0) / 1000;

  publicCheckinTestHooks.setAdapterOverride(() => ({
    getBalance: async () => ({ success: true, balance: 88 })
  } as ReturnType<typeof publicCheckinTestHooks.createAdapter>));

  try {
    const { accountId } = await seedPublicCheckinAccount(db);
    await withFakeNow(now, async () => {
      const result = await publicCheckinTestHooks.refreshBalanceForAccount(db, accountId);
      assert.equal(result.success, true);
      assert.equal(result.balance, 88);
    });

    assert.deepEqual(
      db.baselines.map((item) => ({
        account_id: item.account_id,
        local_date: item.local_date,
        baseline_balance: item.baseline_balance
      })),
      [{
        account_id: accountId,
        local_date: '2026-06-24',
        baseline_balance: 88
      }]
    );
    assert.equal(db.accounts.find((item) => item.id === accountId)?.balance, 88);
  } finally {
    publicCheckinTestHooks.setAdapterOverride(null);
    await cleanup();
  }
});

test('recovered baseline subtracts earlier same-day rewards before future usage', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const rewardAt = Date.UTC(2026, 5, 24, 2, 0, 0) / 1000;
  const recoveryAt = Date.UTC(2026, 5, 24, 4, 0, 0) / 1000;
  const laterAt = Date.UTC(2026, 5, 24, 5, 0, 0) / 1000;

  publicCheckinTestHooks.setAdapterOverride(() => ({
    getBalance: async () => ({ success: true, balance: 110 })
  } as ReturnType<typeof publicCheckinTestHooks.createAdapter>));

  try {
    const { accountId } = await seedPublicCheckinAccount(db);
    addMemoryLog(db, accountId, 10, rewardAt);

    await withFakeNow(recoveryAt, async () => {
      const result = await publicCheckinTestHooks.refreshBalanceForAccount(db, accountId);
      assert.equal(result.success, true);
    });

    assert.equal(db.baselines[0].baseline_balance, 100);
    await withFakeNow(recoveryAt, async () => {
      const accounts = await publicCheckinTestHooks.listAccounts(db);
      assert.equal(accounts[0].dailyBalanceDisplayMode, 'reward');
      assert.equal(accounts[0].dailyBalanceDisplayAmount, 10);
    });

    setMemoryAccountBalance(db, accountId, 105, laterAt);
    await withFakeNow(laterAt, async () => {
      const accounts = await publicCheckinTestHooks.listAccounts(db);
      assert.equal(accounts[0].dailyBalanceDisplayMode, 'usage');
      assert.equal(accounts[0].dailyBalanceDisplayAmount, 5);
    });
  } finally {
    publicCheckinTestHooks.setAdapterOverride(null);
    await cleanup();
  }
});

test('recovered baseline does not overwrite an existing midnight baseline', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const now = Date.UTC(2026, 5, 24, 4, 0, 0) / 1000;

  publicCheckinTestHooks.setAdapterOverride(() => ({
    getBalance: async () => ({ success: true, balance: 95 })
  } as ReturnType<typeof publicCheckinTestHooks.createAdapter>));

  try {
    const { accountId } = await seedPublicCheckinAccount(db);
    addMemoryBaseline(db, accountId, '2026-06-24', 100, now - 3600);

    await withFakeNow(now, async () => {
      const result = await publicCheckinTestHooks.refreshBalanceForAccount(db, accountId);
      assert.equal(result.success, true);
    });

    assert.equal(db.baselines.length, 1);
    assert.equal(db.baselines[0].baseline_balance, 100);
    await withFakeNow(now, async () => {
      const accounts = await publicCheckinTestHooks.listAccounts(db);
      assert.equal(accounts[0].dailyBalanceDisplayMode, 'usage');
      assert.equal(accounts[0].dailyBalanceDisplayAmount, 5);
    });
  } finally {
    publicCheckinTestHooks.setAdapterOverride(null);
    await cleanup();
  }
});

test('daily baseline capture stores only successful balance pulls for the local date', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const now = Date.UTC(2026, 5, 23, 16, 5, 0) / 1000;
  const originalWarn = console.warn;
  let calls = 0;

  console.warn = () => {};
  publicCheckinTestHooks.setAdapterOverride(() => ({
    getBalance: async () => {
      calls += 1;
      return calls === 1
        ? { success: true, balance: 100 }
        : { success: false, errorMessage: 'upstream failed' };
    }
  } as ReturnType<typeof publicCheckinTestHooks.createAdapter>));

  try {
    const first = await seedPublicCheckinAccount(db);
    const second = await seedPublicCheckinAccount(db);

    await withFakeNow(now, async () => {
      await publicCheckinTestHooks.captureDailyBalanceBaselines(db, 'Asia/Shanghai');
    });

    assert.equal(calls, 2);
    assert.deepEqual(
      db.baselines.map((item) => ({
        account_id: item.account_id,
        local_date: item.local_date,
        baseline_balance: item.baseline_balance
      })),
      [{
        account_id: first.accountId,
        local_date: '2026-06-24',
        baseline_balance: 100
      }]
    );
    assert.equal(db.accounts.find((item) => item.id === first.accountId)?.balance, 100);
    assert.equal(db.accounts.find((item) => item.id === second.accountId)?.balance, null);
  } finally {
    console.warn = originalWarn;
    publicCheckinTestHooks.setAdapterOverride(null);
    await cleanup();
  }
});

test('carries successful checkin balance details for notifications', () => {
  assert.deepEqual(
    publicCheckinTestHooks.buildCheckinResultForNotification(
      {
        success: true,
        rewardNote: '签到成功'
      },
      'success',
      12.65,
      32.84,
      45.49
    ),
    {
      success: true,
      reward: 12.65,
      rewardNote: '签到成功',
      status: 'success',
      balanceBefore: 32.84,
      balanceAfter: 45.49
    }
  );
});

test('parses public checkin balances with NewAPI quota units', () => {
  assert.equal(publicCheckinTestHooks.parseBalancePayload({ success: true, data: { balance: 1000000001319, quota: 9000000 } }), 18);
  assert.equal(publicCheckinTestHooks.parseBalancePayload({ success: true, data: { quota: 500000 } }), 1);
  assert.equal(publicCheckinTestHooks.parseBalancePayload({ success: true, data: { balance: 18.5 } }), 18.5);
  assert.equal(publicCheckinTestHooks.parseBalancePayload({ success: true, data: { balance: 1000000 } }), 2);
  assert.equal(publicCheckinTestHooks.parseBalancePayload({ success: true, data: { balance: null, quota: null } }), undefined);
});

test('extracts OpenAI compatible model ids from mixed payloads', () => {
  assert.deepEqual(
    publicCheckinTestHooks.extractModelIds({
      data: [{ id: 'gpt-5.4' }, { id: 'gpt-5.4-mini' }, { id: 'gpt-5.4' }, 'claude-haiku']
    }),
    ['gpt-5.4', 'gpt-5.4-mini', 'claude-haiku']
  );
});

test('builds an empty public checkin model response without throwing', () => {
  assert.deepEqual(
    publicCheckinTestHooks.buildPublicCheckinModelProbeResponse(7, 'Empty Models', { data: [] }, DEFAULT_PROBE_RATE_LIMIT),
    {
      accountId: 7,
      siteName: 'Empty Models',
      items: [],
      probeRateLimit: DEFAULT_PROBE_RATE_LIMIT
    }
  );
  assert.deepEqual(
    publicCheckinTestHooks.buildPublicCheckinModelProbeResponse(8, 'Unknown Shape', { ok: true }, DEFAULT_PROBE_RATE_LIMIT),
    {
      accountId: 8,
      siteName: 'Unknown Shape',
      items: [],
      probeRateLimit: DEFAULT_PROBE_RATE_LIMIT
    }
  );
});

test('builds sorted public checkin model response items', () => {
  assert.deepEqual(
    publicCheckinTestHooks.buildPublicCheckinModelProbeResponse(9, 'Mixed Models', {
      data: [{ id: 'claude-3.5-sonnet' }, { id: 'gpt-4.1' }, { id: 'gpt-4' }]
    }, DEFAULT_PROBE_RATE_LIMIT),
    {
      accountId: 9,
      siteName: 'Mixed Models',
      items: [{ model: 'gpt-4' }, { model: 'gpt-4.1' }, { model: 'claude-3.5-sonnet' }],
      probeRateLimit: DEFAULT_PROBE_RATE_LIMIT
    }
  );
});

test('extracts text from OpenAI responses payloads', () => {
  assert.equal(
    publicCheckinTestHooks.extractOpenAiResponseText({
      output_text: 'Hi from top level'
    }),
    'Hi from top level'
  );
  assert.equal(
    publicCheckinTestHooks.extractOpenAiResponseText({
      output: [
        {
          content: [
            { type: 'output_text', text: 'Hi from content' }
          ]
        }
      ]
    }),
    'Hi from content'
  );
});

test('normalizes upstream OpenAI-compatible errors', () => {
  assert.equal(
    publicCheckinTestHooks.normalizeOpenAiCompatibleErrorMessage({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      headers: new Map(),
      setCookieHeaders: [],
      text: '{"error":{"message":"model not found"}}'
    }),
    'model not found'
  );
  assert.equal(
    publicCheckinTestHooks.normalizeOpenAiCompatibleErrorMessage({
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      headers: new Map(),
      setCookieHeaders: [],
      text: 'upstream exploded'
    }),
    'upstream exploded'
  );
});

test('probes a specific OpenAI-compatible model with the clicked model name', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(async (url, init) => {
    calls.push({
      url,
      body: JSON.parse(String(init.body || '{}')) as Record<string, unknown>
    });
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Map([['content-type', 'application/json']]),
      setCookieHeaders: [],
      text: JSON.stringify({ output_text: 'Hi! How can I help you today?' })
    };
  });

  try {
    const result = await publicCheckinTestHooks.probeOpenAiCompatibleModel(
      'https://public.example.test',
      'sk-model-test',
      'claude-3.5-sonnet',
      '你能聊天吗？',
      false,
      ''
    );

    assert.equal(result.success, true);
    assert.equal(result.responseText, 'Hi! How can I help you today?');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://public.example.test/v1/responses');
    assert.equal(calls[0].body.model, 'claude-3.5-sonnet');
    assert.equal(calls[0].body.input, '你能聊天吗？');
  } finally {
    publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(null);
  }
});

test('fails model probe when upstream returns success without text', async () => {
  publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: new Map([['content-type', 'application/json']]),
    setCookieHeaders: [],
    text: JSON.stringify({ output: [] })
  }));

  try {
    const result = await publicCheckinTestHooks.probeOpenAiCompatibleModel(
      'https://public.example.test',
      'sk-model-test',
      'gpt-5.5',
      '你能回答问题吗？',
      false,
      ''
    );
    assert.deepEqual(result, {
      success: false,
      errorMessage: '接口返回成功，但没有可识别的文本回复'
    });
  } finally {
    publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(null);
  }
});

test('tracks public checkin model probe rate limit with warning on fourth accepted request', () => {
  publicCheckinTestHooks.resetProbeRateLimitState();
  publicCheckinTestHooks.setProbeRateLimitNowOverride(() => 1_000);

  try {
    assert.deepEqual(publicCheckinTestHooks.readPublicCheckinProbeRateLimit(7), DEFAULT_PROBE_RATE_LIMIT);

    const first = publicCheckinTestHooks.reservePublicCheckinProbeRateLimit(7);
    assert.equal(first.blocked, false);
    assert.equal(first.probeRateLimit.usedCount, 1);
    assert.equal(first.probeRateLimit.remainingCount, 3);
    assert.equal(first.probeRateLimit.shouldWarn, false);
    assert.equal(first.probeRateLimit.blocked, false);

    publicCheckinTestHooks.reservePublicCheckinProbeRateLimit(7);
    publicCheckinTestHooks.reservePublicCheckinProbeRateLimit(7);
    const fourth = publicCheckinTestHooks.reservePublicCheckinProbeRateLimit(7);
    assert.equal(fourth.blocked, false);
    assert.equal(fourth.probeRateLimit.usedCount, 4);
    assert.equal(fourth.probeRateLimit.remainingCount, 0);
    assert.equal(fourth.probeRateLimit.shouldWarn, true);
    assert.equal(fourth.probeRateLimit.blocked, true);
    assert.equal(fourth.probeRateLimit.retryAfterSeconds, 60);

    const fifth = publicCheckinTestHooks.reservePublicCheckinProbeRateLimit(7);
    assert.equal(fifth.blocked, true);
    assert.equal(fifth.probeRateLimit.usedCount, 4);
    assert.equal(fifth.probeRateLimit.shouldWarn, true);
    assert.equal(fifth.probeRateLimit.blocked, true);
  } finally {
    publicCheckinTestHooks.setProbeRateLimitNowOverride(null);
    publicCheckinTestHooks.resetProbeRateLimitState();
  }
});

test('expires public checkin model probe rate limit after sliding window', () => {
  let now = 2_000;
  publicCheckinTestHooks.resetProbeRateLimitState();
  publicCheckinTestHooks.setProbeRateLimitNowOverride(() => now);

  try {
    for (let index = 0; index < 4; index += 1) {
      publicCheckinTestHooks.reservePublicCheckinProbeRateLimit(9);
    }

    now = 2_061;
    const current = publicCheckinTestHooks.readPublicCheckinProbeRateLimit(9);
    assert.equal(current.usedCount, 0);
    assert.equal(current.remainingCount, 4);
    assert.equal(current.retryAfterSeconds, 0);
    assert.equal(current.blocked, false);
  } finally {
    publicCheckinTestHooks.setProbeRateLimitNowOverride(null);
    publicCheckinTestHooks.resetProbeRateLimitState();
  }
});

test('public checkin model probe route returns response text for clicked model', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const app = new Hono<{ Bindings: { DB: D1Database } }>();
  registerPublicCheckinRoutes(app);

  let probeBody: Record<string, unknown> | null = null;
  publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(async (_url, init) => {
    probeBody = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Map([['content-type', 'application/json']]),
      setCookieHeaders: [],
      text: JSON.stringify({
        output_text: `echo:${probeBody.model}`
      })
    };
  });

  try {
    const { accountId } = await seedPublicCheckinAccount(db);
    const response = await app.request(
      `http://localhost/api/public-checkin/accounts/${accountId}/models/probe`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gemini-2.5-pro' })
      },
      { DB: db }
    );

    assert.equal(response.status, 200);
    const payload = await response.json() as Record<string, unknown>;
    assert.equal(payload.accountId, accountId);
    assert.equal(payload.siteName, '测试公益站');
    assert.equal(payload.model, 'gemini-2.5-pro');
    assert.equal(payload.success, true);
    assert.ok(probeBody);
    assert.equal(probeBody.model, 'gemini-2.5-pro');
    assert.equal(payload.prompt, probeBody.input);
    assert.equal(publicCheckinTestHooks.publicCheckinModelProbePrompts.includes(String(probeBody.input)), true);
    assert.equal(payload.responseText, 'echo:gemini-2.5-pro');
    assert.equal(payload.errorMessage, null);
    assert.equal(typeof payload.latencyMs, 'number');
    assert.equal(typeof payload.checkedAt, 'number');
    assert.equal(typeof payload.probeRateLimit, 'object');
    assert.equal((payload.probeRateLimit as Record<string, unknown>).usedCount, 1);
  } finally {
    publicCheckinTestHooks.resetProbeRateLimitState();
    publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(null);
    await cleanup();
  }
});

test('public checkin model list route returns probe rate limit snapshot', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const app = new Hono<{ Bindings: { DB: D1Database } }>();
  registerPublicCheckinRoutes(app);

  publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(async (url) => {
    if (url.endsWith('/v1/models')) {
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Map([['content-type', 'application/json']]),
        setCookieHeaders: [],
        text: JSON.stringify({ data: [{ id: 'gpt-5.4' }] })
      };
    }
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Map([['content-type', 'application/json']]),
      setCookieHeaders: [],
      text: JSON.stringify({ output_text: 'ok' })
    };
  });

  try {
    const { accountId } = await seedPublicCheckinAccount(db);
    await app.request(
      `http://localhost/api/public-checkin/accounts/${accountId}/models/probe`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-5.4' })
      },
      { DB: db }
    );

    const response = await app.request(
      `http://localhost/api/public-checkin/accounts/${accountId}/models/test`,
      { method: 'POST' },
      { DB: db }
    );

    assert.equal(response.status, 200);
    const payload = await response.json() as Record<string, unknown>;
    assert.equal(Array.isArray(payload.items), true);
    assert.equal((payload.probeRateLimit as Record<string, unknown>).usedCount, 1);
  } finally {
    publicCheckinTestHooks.resetProbeRateLimitState();
    publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(null);
    await cleanup();
  }
});

test('public checkin model probe route blocks fifth request for the same site', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const app = new Hono<{ Bindings: { DB: D1Database } }>();
  registerPublicCheckinRoutes(app);

  let callCount = 0;
  publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(async (_url, init) => {
    callCount += 1;
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Map([['content-type', 'application/json']]),
      setCookieHeaders: [],
      text: JSON.stringify({
        output_text: `echo:${JSON.parse(String(init.body || '{}')).model}`
      })
    };
  });

  try {
    const { siteId, accountId } = await seedPublicCheckinAccount(db);
    const { accountId: secondAccountId } = await seedPublicCheckinAccount(db, siteId);

    for (const model of ['gpt-5.4', 'gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-5.5']) {
      const response = await app.request(
        `http://localhost/api/public-checkin/accounts/${accountId}/models/probe`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model })
        },
        { DB: db }
      );
      assert.equal(response.status, 200);
    }

    const blockedResponse = await app.request(
      `http://localhost/api/public-checkin/accounts/${secondAccountId}/models/probe`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'claude-3.5-sonnet' })
      },
      { DB: db }
    );

    assert.equal(blockedResponse.status, 429);
    const payload = await blockedResponse.json() as Record<string, unknown>;
    assert.match(String(payload.message || ''), /第 5 次检测已被禁止/);
    assert.equal((payload.probeRateLimit as Record<string, unknown>).usedCount, 4);
    assert.equal(callCount, 4);
  } finally {
    publicCheckinTestHooks.resetProbeRateLimitState();
    publicCheckinTestHooks.setOpenAiCompatibleFetchOverride(null);
    await cleanup();
  }
});

test('public checkin model probe route validates model name', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const app = new Hono<{ Bindings: { DB: D1Database } }>();
  registerPublicCheckinRoutes(app);

  try {
    const { accountId } = await seedPublicCheckinAccount(db);
    const response = await app.request(
      `http://localhost/api/public-checkin/accounts/${accountId}/models/probe`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: '   ' })
      },
      { DB: db }
    );

    assert.equal(response.status, 400);
  } finally {
    await cleanup();
  }
});

test('sorts public checkin models by vendor priority then natural order', () => {
  assert.deepEqual(
    publicCheckinTestHooks.sortPublicCheckinModelIds([
      'o4-mini',
      'claude-sonnet-4-20250514',
      'gemini-2.5-pro',
      'gpt-5.5-pro',
      'deepseek-chat',
      'gpt-4.1',
      'claude-opus-4-8',
      'Gemini-2.0-flash',
      'DeepSeek-reasoner',
      'gpt-4',
      'codex-mini'
    ]),
    [
      'gpt-4',
      'gpt-4.1',
      'gpt-5.5-pro',
      'claude-opus-4-8',
      'claude-sonnet-4-20250514',
      'Gemini-2.0-flash',
      'gemini-2.5-pro',
      'deepseek-chat',
      'DeepSeek-reasoner',
      'codex-mini',
      'o4-mini'
    ]
  );
});

test('keeps non-gpt OpenAI models in the fallback group', () => {
  assert.deepEqual(
    publicCheckinTestHooks.sortPublicCheckinModelIds([
      'o3-deep-research',
      'claude-3.5-sonnet',
      'gpt-5-mini',
      'codex-1',
      'gemini-1.5-pro'
    ]),
    [
      'gpt-5-mini',
      'claude-3.5-sonnet',
      'gemini-1.5-pro',
      'codex-1',
      'o3-deep-research'
    ]
  );
});

test('normalizes system proxy urls before request usage', () => {
  assert.equal(publicCheckinTestHooks.getProxyUrl('http:/127.0.0.1:7897'), 'http://127.0.0.1:7897/');
  assert.equal(publicCheckinTestHooks.getProxyUrl('https://127.0.0.1:7897'), 'https://127.0.0.1:7897/');
});

test('preserves upstream JSON message without HTTP prefix', () => {
  assert.throws(
    () => publicCheckinTestHooks.parseJsonResponsePayload({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      headers: new Map(),
      text: '{"message":"无权进行此操作，New-Api-User 格式错误","success":false}'
    }),
    { message: '无权进行此操作，New-Api-User 格式错误' }
  );
});

test('preserves upstream nested error message without HTTP prefix', () => {
  assert.throws(
    () => publicCheckinTestHooks.parseJsonResponsePayload({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      headers: new Map(),
      text: '{"error":{"message":"access token 无效"}}'
    }),
    { message: 'access token 无效' }
  );
});

test('falls back to HTTP status when upstream JSON has no message', () => {
  assert.throws(
    () => publicCheckinTestHooks.parseJsonResponsePayload({
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      headers: new Map(),
      setCookieHeaders: [],
      text: '{"success":false}'
    }),
    { message: 'HTTP 502: Bad Gateway' }
  );
});

test('merges shield Set-Cookie values into existing cookie header', () => {
  const merged = publicCheckinTestHooks.mergeSetCookieValues(
    'session=abc; acw_tc=old; acw_sc__v2=oldv2',
    [
      'acw_tc=new; Path=/; HttpOnly',
      'cdn_sec_tc=cdn; Path=/',
      'acw_sc__v2=newv2; Path=/'
    ]
  );

  const values = Object.fromEntries(
    merged.split(';').map((part) => {
      const [name, ...rest] = part.trim().split('=');
      return [name, rest.join('=')];
    })
  );
  assert.deepEqual(values, {
    session: 'abc',
    acw_tc: 'new',
    cdn_sec_tc: 'cdn',
    acw_sc__v2: 'newv2'
  });
});

test('detects and appends Turnstile checkin tokens', () => {
  assert.equal(publicCheckinTestHooks.isTurnstileTokenMissingMessage('Turnstile token 为空'), true);
  assert.equal(publicCheckinTestHooks.isTurnstileTokenMissingMessage('turnstile token missing'), true);
  assert.equal(publicCheckinTestHooks.isTurnstileTokenMissingMessage('签到失败'), false);
  assert.equal(
    publicCheckinTestHooks.appendTurnstileToRequestPath('/api/user/sign?foo=bar', 'token-value'),
    '/api/user/sign?foo=bar&turnstile=token-value'
  );
  assert.equal(
    publicCheckinTestHooks.withTurnstileRequestBody('{}', 'token-value'),
    '{"turnstile":"token-value"}'
  );
  assert.equal(
    publicCheckinTestHooks.extractYesCaptchaTurnstileToken({ solution: { token: 'solved' } }),
    'solved'
  );
});

test('stores YesCaptcha client key as a plain system config', async () => {
  const db = new PublicCheckinMemoryD1Database();
  const previousKey = process.env.YESCAPTCHA_CLIENT_KEY;
  const previousCompatKey = process.env.YES_CAPTCHA_CLIENT_KEY;
  delete process.env.YESCAPTCHA_CLIENT_KEY;
  delete process.env.YES_CAPTCHA_CLIENT_KEY;

  try {
    const initial = await publicCheckinTestHooks.getYesCaptchaConfig(db);
    assert.equal(initial.clientKey, '');

    const saved = await publicCheckinTestHooks.updateYesCaptchaConfig(db, { clientKey: 'yes-client-key-123' });
    assert.equal(saved.clientKey, 'yes-client-key-123');
    assert.equal(await publicCheckinTestHooks.getConfiguredYesCaptchaClientKey(db), 'yes-client-key-123');

    const stored = db.appSettings.get('yescaptcha_config') || '';
    assert.equal(stored, '{"clientKey":"yes-client-key-123"}');

    await publicCheckinTestHooks.updateYesCaptchaConfig(db, { clientKey: '' });
    assert.equal(await publicCheckinTestHooks.getConfiguredYesCaptchaClientKey(db), '');
  } finally {
    if (previousKey === undefined) {
      delete process.env.YESCAPTCHA_CLIENT_KEY;
    } else {
      process.env.YESCAPTCHA_CLIENT_KEY = previousKey;
    }
    if (previousCompatKey === undefined) {
      delete process.env.YES_CAPTCHA_CLIENT_KEY;
    } else {
      process.env.YES_CAPTCHA_CLIENT_KEY = previousCompatKey;
    }
  }
});

test('YesCaptcha config route reads and writes plain client key', async () => {
  const db = new PublicCheckinMemoryD1Database();
  const app = new Hono<{ Bindings: { DB: D1Database } }>();
  registerPublicCheckinRoutes(app);

  const saved = await app.request(
    'http://localhost/api/system/yescaptcha-config',
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientKey: 'plain-client-key' })
    },
    { DB: db }
  );
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { item: { clientKey: 'plain-client-key' } });

  const loaded = await app.request('http://localhost/api/system/yescaptcha-config', {}, { DB: db });
  assert.equal(loaded.status, 200);
  assert.deepEqual(await loaded.json(), { item: { clientKey: 'plain-client-key' } });
});

test('retries checkin with solved Turnstile token when upstream requires it', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://ioll.pp.ua', {});
  const calls: Array<{ path: string; body?: string }> = [];
  (adapter as unknown as { resolveTurnstileToken: () => Promise<string> }).resolveTurnstileToken = async () => 'solved-token';
  (adapter as unknown as {
    fetchJson: (path: string, init: { body?: string }) => Promise<Record<string, unknown>>;
  }).fetchJson = async (path, init) => {
    calls.push({ path, body: init.body });
    if (!path.includes('turnstile=solved-token')) {
      return { success: false, message: 'Turnstile token 为空' };
    }
    return { success: true, message: '签到成功，获得 25 额度', data: { reward: 25 } };
  };

  const result = await adapter.checkin({ type: 'access_token', accessToken: 'sk-test' });

  assert.equal(result.success, true);
  assert.equal(result.reward, 25);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].path, '/api/user/checkin');
  assert.equal(calls[1].path, '/api/user/checkin?turnstile=solved-token');
});

test('infers Any Router platform from name or URL', () => {
  assert.equal(
    publicCheckinTestHooks.inferPublicCheckinPlatform({
      name: 'Any Router',
      url: 'https://anyrouter.top',
      platform: 'new-api'
    }),
    'anyrouter'
  );
});

test('stores Any Router sites as NewAPI-compatible platform', () => {
  assert.equal(publicCheckinTestHooks.toStoredPublicCheckinPlatform('anyrouter'), 'new-api');
  assert.equal(publicCheckinTestHooks.toStoredPublicCheckinPlatform('new-api'), 'new-api');
  assert.equal(publicCheckinTestHooks.toStoredPublicCheckinPlatform('one-api'), 'one-api');
  assert.equal(publicCheckinTestHooks.toStoredPublicCheckinPlatform('onehub'), 'onehub');
});

test('selects Rainflow adapter only for the exact supported hostname', () => {
  assert.equal(publicCheckinTestHooks.isRainflowSite('https://platform.rainflowtb.com'), true);
  assert.equal(publicCheckinTestHooks.isRainflowSite('https://platform.rainflowtb.com/'), true);
  assert.equal(publicCheckinTestHooks.isRainflowSite('https://api.rainflowtb.com'), false);
  assert.equal(publicCheckinTestHooks.isRainflowSite('https://platform.rainflowtb.com.example.test'), false);

  const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://platform.rainflowtb.com', {});
  const headers = (adapter as unknown as {
    buildAuthHeaders(credential: unknown): Record<string, string>;
  }).buildAuthHeaders({
    type: 'access_token',
    accessToken: 'rainflow-user-token',
    platformUserId: 4203
  });

  assert.deepEqual(headers, { 'X-User-Token': 'rainflow-user-token' });
  assert.equal(headers.Authorization, undefined);
  assert.equal(headers['New-Api-User'], undefined);
});

test('reads Rainflow points balance from the checkin status endpoint', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://platform.rainflowtb.com', {});
  const calls: Array<{ path: string; method?: string; headers?: Record<string, string> }> = [];
  (adapter as unknown as {
    fetchJson: (path: string, init: { method?: string; headers?: Record<string, string> }) => Promise<Record<string, unknown>>;
  }).fetchJson = async (path, init) => {
    calls.push({ path, method: init.method, headers: init.headers });
    return {
      points: { balance: 10.51, lifetime_earned: 10.51, lifetime_spent: 0 },
      wallet: { balance_micros: 0 }
    };
  };

  const result = await adapter.getBalance({ type: 'access_token', accessToken: 'rainflow-user-token' });

  assert.deepEqual(result, { success: true, balance: 10.51 });
  assert.deepEqual(calls, [{
    path: '/user/api/checkin',
    method: undefined,
    headers: { 'X-User-Token': 'rainflow-user-token' }
  }]);
});

test('checks Rainflow status before posting checkin and parses awarded points', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://platform.rainflowtb.com', {});
  const calls: Array<{ path: string; method?: string; body?: unknown; headers?: Record<string, string> }> = [];
  (adapter as unknown as {
    fetchJson: (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> }) => Promise<Record<string, unknown>>;
  }).fetchJson = async (path, init) => {
    calls.push({ path, method: init.method, body: init.body, headers: init.headers });
    if (init.method === 'POST') {
      return {
        record: { points: 4.77 },
        status: { checked_in_today: true, today_points: 4.77 }
      };
    }
    return {
      settings: { enabled: true },
      checked_in_today: false,
      at_balance_cap: false,
      can_checkin: true
    };
  };

  const result = await adapter.checkin({ type: 'access_token', accessToken: 'rainflow-user-token' });

  assert.deepEqual(result, {
    success: true,
    reward: 4.77,
    rewardNote: '签到成功，获得 4.77 积分'
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((item) => [item.path, item.method]), [
    ['/user/api/checkin', undefined],
    ['/user/api/checkin', 'POST']
  ]);
  assert.equal(calls[1].body, undefined);
  assert.deepEqual(calls[1].headers, { 'X-User-Token': 'rainflow-user-token' });
});

test('treats an existing Rainflow checkin as idempotent without duplicating reward', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://platform.rainflowtb.com', {});
  let callCount = 0;
  (adapter as unknown as {
    fetchJson: () => Promise<Record<string, unknown>>;
  }).fetchJson = async () => {
    callCount += 1;
    return {
      settings: { enabled: true },
      checked_in_today: true,
      today_points: 4.77,
      can_checkin: false
    };
  };

  const result = await adapter.checkin({ type: 'access_token', accessToken: 'rainflow-user-token' });

  assert.deepEqual(result, { success: true, reward: 0, rewardNote: '今日已签到' });
  assert.equal(callCount, 1);
});

test('returns readable Rainflow errors for unavailable or malformed responses', async (t) => {
  const cases: Array<{
    name: string;
    status: Record<string, unknown>;
    expected: string;
  }> = [
    {
      name: 'disabled',
      status: { settings: { enabled: false }, checked_in_today: false, can_checkin: false },
      expected: '站点当前未启用签到'
    },
    {
      name: 'balance cap',
      status: { settings: { enabled: true }, checked_in_today: false, at_balance_cap: true, can_checkin: false },
      expected: '签到积分余额已达到上限'
    },
    {
      name: 'cannot check in',
      status: { settings: { enabled: true }, checked_in_today: false, at_balance_cap: false, can_checkin: false },
      expected: '站点当前不允许签到'
    }
  ];

  for (const item of cases) {
    await t.test(item.name, async () => {
      const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://platform.rainflowtb.com', {});
      (adapter as unknown as { fetchJson: () => Promise<Record<string, unknown>> }).fetchJson = async () => item.status;
      const result = await adapter.checkin({ type: 'access_token', accessToken: 'rainflow-user-token' });
      assert.equal(result.success, false);
      assert.equal(result.errorMessage, item.expected);
    });
  }

  await t.test('missing balance', async () => {
    const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://platform.rainflowtb.com', {});
    (adapter as unknown as { fetchJson: () => Promise<Record<string, unknown>> }).fetchJson = async () => ({
      points: { balance: 'not-a-number' }
    });
    const result = await adapter.getBalance({ type: 'access_token', accessToken: 'rainflow-user-token' });
    assert.deepEqual(result, { success: false, errorMessage: '余额响应中没有可识别的 points.balance 字段' });
  });

  await t.test('missing reward', async () => {
    const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://platform.rainflowtb.com', {});
    (adapter as unknown as {
      fetchJson: (path: string, init: { method?: string }) => Promise<Record<string, unknown>>;
    }).fetchJson = async (_path, init) => init.method === 'POST'
      ? { record: {} }
      : { settings: { enabled: true }, checked_in_today: false, at_balance_cap: false, can_checkin: true };
    const result = await adapter.checkin({ type: 'access_token', accessToken: 'rainflow-user-token' });
    assert.deepEqual(result, { success: false, errorMessage: '签到响应中没有可识别的 record.points 字段' });
  });

  await t.test('upstream authentication error', async () => {
    const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://platform.rainflowtb.com', {});
    (adapter as unknown as { fetchJson: () => Promise<Record<string, unknown>> }).fetchJson = async () => ({
      detail: '用户 token 无效'
    });
    const result = await adapter.getBalance({ type: 'access_token', accessToken: 'invalid-token' });
    assert.deepEqual(result, { success: false, errorMessage: '用户 token 无效' });
  });

  await t.test('upstream HTTP error', async () => {
    const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://platform.rainflowtb.com', {});
    (adapter as unknown as { fetchJson: () => Promise<Record<string, unknown>> }).fetchJson = async () => {
      throw new Error('HTTP 401: Unauthorized');
    };
    const result = await adapter.getBalance({ type: 'access_token', accessToken: 'invalid-token' });
    assert.deepEqual(result, { success: false, errorMessage: 'HTTP 401: Unauthorized' });
  });
});

test('Any Router cookie auth only sends Cookie and New-Api-User', () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  const headers = (adapter as unknown as {
    buildAuthHeaders(credential: unknown): Record<string, string>;
  }).buildAuthHeaders({
    type: 'cookie',
    cookie: 'session=abc; acw_sc__v2=shield',
    platformUserId: 174837
  });

  assert.deepEqual(headers, {
    Cookie: 'session=abc; acw_sc__v2=shield',
    'New-Api-User': '174837'
  });
});

test('Any Router sends Cookie and Authorization together for browser sessions', () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  const headers = (adapter as unknown as {
    buildAuthHeaders(credential: unknown): Record<string, string>;
  }).buildAuthHeaders({
    type: 'cookie',
    cookie: 'session=abc; new_api_has_session=1',
    accessToken: 'browser-access-token',
    platformUserId: 174837
  });

  assert.deepEqual(headers, {
    Cookie: 'session=abc; new_api_has_session=1',
    Authorization: 'Bearer browser-access-token',
    'New-Api-User': '174837'
  });
});

test('Any Router refreshes a browser session before visiting the profile', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  const calls: Array<{ path: string; headers?: Record<string, string> }> = [];
  (adapter as unknown as {
    fetchJson: (path: string, init: { headers?: Record<string, string> }, onCookies?: (cookie: string) => void) => Promise<unknown>;
  }).fetchJson = async (path, init, onCookies) => {
    calls.push({ path, headers: init.headers });
    if (path === '/api/user/auth/refresh') {
      onCookies?.('new_api_refresh=refresh-rotated');
      return { success: true, data: { access_token: 'browser-current' } };
    }
    return { success: true, data: { quota: 500000 } };
  };
  const credential = { type: 'cookie' as const, cookie: 'new_api_refresh=refresh-old', accessToken: '' };
  const result = await adapter.checkin(credential);

  assert.equal(result.success, true);
  assert.equal(result.reward, null);
  assert.equal(result.inferRewardFromBalance, false);
  assert.match(result.rewardNote || '', /登录访问/);
  assert.deepEqual(calls.map(x => x.path), ['/api/user/auth/refresh', '/api/user/self']);
  assert.equal(calls[1].headers?.Authorization, 'Bearer browser-current');
  assert.equal(credential.cookie, 'new_api_refresh=refresh-rotated');
  assert.equal(credential.accessToken, 'browser-current');
});

test('Any Router refreshes once after a revoked browser access token', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  const calls: string[] = [];
  (adapter as unknown as {
    fetchJson: (path: string) => Promise<unknown>;
  }).fetchJson = async (path) => {
    calls.push(path);
    if (calls.length === 1) throw new Error('Unauthorized, invalid access token');
    if (path === '/api/user/auth/refresh') return { success: true, data: { access_token: 'browser-current' } };
    return { success: true, data: { quota: 500000 } };
  };
  const result = await adapter.getBalance({ type: 'cookie', cookie: 'new_api_refresh=refresh-old', accessToken: 'browser-revoked' });
  assert.deepEqual(result, { success: true, balance: 1 });
  assert.deepEqual(calls, ['/api/user/self', '/api/user/auth/refresh', '/api/user/self']);
});

test('Any Router does not claim a visit reward when browser renewal fails', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  (adapter as unknown as { fetchJson: () => Promise<unknown> }).fetchJson = async () => {
    throw new Error('Unauthorized');
  };
  const result = await adapter.checkin({ type: 'cookie', cookie: 'new_api_refresh=expired' });
  assert.equal(result.success, false);
  assert.match(result.errorMessage || '', /重新登录/);
});

test('Any Router requires a browser session for daily visits with a nap token', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  (adapter as unknown as { fetchJson: () => Promise<unknown> }).fetchJson = async () => {
    throw new Error('Must not call generic checkin endpoints');
  };
  const result = await adapter.checkin({ type: 'access_token', accessToken: 'nap_test' });
  assert.equal(result.success, false);
  assert.match(result.errorMessage || '', /浏览器.*会话/);
});

test('Any Router serializes concurrent requests and waits five seconds after failures too', async () => {
  let time = 0;
  const started: number[] = [];
  const queue = new AnyRouterRequestQueue({ now: () => time, wait: async (ms) => { time += ms; } });
  const results = await Promise.allSettled([
    queue.run('https://anyrouter.top', async () => { started.push(time); time += 2000; return 1; }),
    queue.run('https://anyrouter.top/api/user/checkin', async () => { started.push(time); time += 1000; throw new Error('HTTP 429'); }),
    queue.run('https://anyrouter.top', async () => { started.push(time); return 3; })
  ]);
  assert.deepEqual(started, [0, 7000, 13000]);
  assert.deepEqual(results.map((result) => result.status), ['fulfilled', 'rejected', 'fulfilled']);
});

test('Any Router queue does not block a different site while one request is in flight', async () => {
  const queue = new AnyRouterRequestQueue();
  let finish!: () => void;
  const first = queue.run('https://anyrouter.top', () => new Promise<void>((resolve) => { finish = resolve; }));
  await Promise.resolve();
  assert.equal(await queue.run('https://other.example.test', async () => 42), 42);
  finish();
  await first;
});

test('Any Router adapter instances share the request cooldown', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const first = publicCheckinTestHooks.createAdapter('anyrouter', 'https://queue.example.test', {});
  const second = publicCheckinTestHooks.createAdapter('anyrouter', 'https://queue.example.test', {});
  const basePrototype = Object.getPrototypeOf(Object.getPrototypeOf(first));
  const started: number[] = [];
  t.mock.method(basePrototype, 'requestText', async (_path: string, init: RequestInit) => {
    assert.equal(init.signal?.aborted, false);
    started.push(Date.now());
    return { ok: true, status: 200, statusText: 'OK', headers: new Map([['content-type', 'application/json']]), setCookieHeaders: [], text: JSON.stringify({ success: true, data: { quota: 500000 } }) };
  });
  const auth = { type: 'access_token' as const, accessToken: 'nap_test', anyRouterMode: 'checkin' as const };
  assert.equal((await first.getBalance(auth)).balance, 1);
  const pending = second.getBalance(auth);
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(4999);
  await Promise.resolve();
  assert.equal(started.length, 1);
  t.mock.timers.tick(1);
  assert.equal((await pending).balance, 1);
  assert.equal(started[1] - started[0], 5000);
});

test('new Any Router checkin uses only token endpoints and keeps zero balance', async () => {
  const { db } = await createPublicCheckinDb();
  const { siteId, accountId } = await seedPublicCheckinAccount(db);
  db.sites.find((site) => site.id === siteId)!.url = 'https://anyrouter.top';
  db.accounts.find((account) => account.id === accountId)!.credential_data = publicCheckinTestHooks.encryptCredential(JSON.stringify({ type: 'access_token', accessToken: 'nap_test', anyRouterMode: 'checkin' }));
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  const calls: string[] = [];
  (adapter as unknown as { fetchJson: (path: string, init: RequestInit) => Promise<unknown> }).fetchJson = async (path, init) => {
    calls.push(`${init.method || 'GET'} ${path}`);
    assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer nap_test');
    assert.equal((init.headers as Record<string, string>).Cookie, undefined);
    if (path === '/api/user/self') return { success: true, data: { quota: 0 } };
    if (init.method === 'POST') return { success: true, data: { quota_awarded: 12500000 } };
    return { success: true, data: { enabled: true, stats: { checked_in_today: false } } };
  };
  publicCheckinTestHooks.setAdapterOverride(() => adapter);
  try {
    const result = await executeCheckin(db, accountId, 'manual');
    assert.equal(result.status, 'success');
    assert.equal(result.reward, 25);
    assert.equal(result.balanceAfter, 0);
    assert.equal(db.accounts.find((account) => account.id === accountId)!.balance, 0);
    assert.deepEqual(calls, ['GET /api/user/checkin', 'POST /api/user/checkin', 'GET /api/user/self']);
  } finally { publicCheckinTestHooks.setAdapterOverride(null); }
});

test('new Any Router already-checked-in status never posts or duplicates reward', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  const today = publicCheckinTestHooks.formatZonedLocalDate(Math.floor(Date.now() / 1000), 'Asia/Shanghai');
  let calls = 0;
  (adapter as unknown as { fetchJson: (path: string, init: RequestInit) => Promise<unknown> }).fetchJson = async (path, init) => {
    assert.equal(path, '/api/user/checkin');
    assert.equal(init.method, undefined);
    calls += 1;
    return { success: true, data: { enabled: true, stats: { checked_in_today: true, records: [{ checkin_date: today, quota_awarded: 12500000 }] } } };
  };
  const result = await adapter.checkin({ type: 'access_token', accessToken: 'nap_test', anyRouterMode: 'checkin' });
  assert.equal(result.success, true);
  assert.equal(result.reward, null);
  assert.equal(result.inferRewardFromBalance, false);
  assert.match(result.rewardNote || '', /25\.00/);
  assert.equal(calls, 1);
});

test('new Any Router token auth failure never refreshes a browser session', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  (adapter as unknown as { fetchJson: (path: string) => Promise<unknown> }).fetchJson = async (path) => {
    assert.equal(path, '/api/user/self');
    throw new Error('HTTP 401: Unauthorized');
  };
  const result = await adapter.getBalance({ type: 'access_token', accessToken: 'nap_test', anyRouterMode: 'checkin', cookie: 'new_api_refresh=stale' });
  assert.equal(result.success, false);
  assert.match(result.errorMessage || '', /新版访问令牌已失效/);
  assert.doesNotMatch(result.errorMessage || '', /Cookie/);
});

test('new Any Router reconciles a failed POST without sending a second POST', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  const calls: string[] = [];
  (adapter as unknown as { fetchJson: (path: string, init: RequestInit) => Promise<unknown> }).fetchJson = async (path, init) => {
    calls.push(`${init.method || 'GET'} ${path}`);
    if (init.method === 'POST') throw new Error('Request timed out');
    return { success: true, data: { enabled: true, stats: { checked_in_today: calls.length > 1 } } };
  };
  const result = await adapter.checkin({ type: 'access_token', accessToken: 'nap_test', anyRouterMode: 'checkin' });
  assert.equal(result.success, true);
  assert.equal(result.reward, null);
  assert.equal(result.inferRewardFromBalance, false);
  assert.deepEqual(calls, ['GET /api/user/checkin', 'POST /api/user/checkin', 'GET /api/user/checkin']);
});

test('confirmed checkin survives a failed balance refresh without showing stale balance', async () => {
  const { db } = await createPublicCheckinDb();
  const { accountId } = await seedPublicCheckinAccount(db);
  db.accounts.find((account) => account.id === accountId)!.balance = 100;
  publicCheckinTestHooks.setAdapterOverride(() => ({
    checkin: async () => ({ success: true, reward: 25, inferRewardFromBalance: false }),
    getBalance: async () => ({ success: false, errorMessage: 'HTTP 403: wallet:read denied' })
  } as ReturnType<typeof publicCheckinTestHooks.createAdapter>));
  try {
    const result = await executeCheckin(db, accountId, 'manual');
    assert.equal(result.status, 'success');
    assert.equal(result.reward, 25);
    assert.equal(result.balanceAfter, null);
    assert.match(result.balanceErrorMessage || '', /wallet:read/);
    assert.equal(db.accounts.find((account) => account.id === accountId)!.status, 'active');
    assert.equal(db.logs[0].status, 'success');
  } finally { publicCheckinTestHooks.setAdapterOverride(null); }
});

test('saves rotated browser credentials after an account balance refresh', async () => {
  const { db } = await createPublicCheckinDb();
  const { siteId, accountId } = await seedPublicCheckinAccount(db);
  db.sites.find(x => x.id === siteId)!.url = 'https://anyrouter.top';
  const row = db.accounts.find(x => x.id === accountId)!;
  row.credential_type = 'cookie';
  row.credential_data = publicCheckinTestHooks.encryptCredential(JSON.stringify({ type: 'cookie', cookie: 'new_api_refresh=old' }));
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  const prototype = Object.getPrototypeOf(adapter);
  const originalGetBalance = prototype.getBalance;
  prototype.getBalance = async (credential: { cookie: string; accessToken?: string }) => {
    credential.cookie = 'new_api_refresh=rotated';
    credential.accessToken = 'browser-current';
    return { success: true, balance: 1 };
  };
  try {
    await publicCheckinTestHooks.refreshBalanceForAccount(db, accountId, { baselineMode: 'none' });
    const saved = JSON.parse(publicCheckinTestHooks.decryptCredentialText(row.credential_data));
    assert.equal(saved.cookie, 'new_api_refresh=rotated');
    assert.equal(saved.accessToken, 'browser-current');
  } finally {
    prototype.getBalance = originalGetBalance;
  }
});

test('Any Router visit does not infer a reward from a stale stored balance', async () => {
  const { db } = await createPublicCheckinDb();
  const { siteId, accountId } = await seedPublicCheckinAccount(db);
  db.sites.find(x => x.id === siteId)!.url = 'https://anyrouter.top';
  const row = db.accounts.find(x => x.id === accountId)!;
  row.balance = 1;
  row.credential_type = 'cookie';
  row.credential_data = publicCheckinTestHooks.encryptCredential(JSON.stringify({ type: 'cookie', cookie: 'new_api_refresh=old' }));
  const prototype = Object.getPrototypeOf(publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {}));
  const originalGetBalance = prototype.getBalance;
  prototype.getBalance = async () => ({ success: true, balance: 26 });
  try {
    const result = await executeCheckin(db, accountId, 'manual');
    assert.equal(result.success, true);
    assert.equal(result.reward, null);
    assert.equal(result.balanceAfter, 26);
    assert.equal(db.logs[0].reward, null);
  } finally {
    prototype.getBalance = originalGetBalance;
  }
});

test('saves rotated session credentials even when a daily visit fails afterward', async () => {
  const { db } = await createPublicCheckinDb();
  const { siteId, accountId } = await seedPublicCheckinAccount(db);
  db.sites.find(x => x.id === siteId)!.url = 'https://anyrouter.top';
  const row = db.accounts.find(x => x.id === accountId)!;
  row.credential_type = 'cookie';
  row.credential_data = publicCheckinTestHooks.encryptCredential(JSON.stringify({ type: 'cookie', cookie: 'new_api_refresh=old' }));
  const prototype = Object.getPrototypeOf(publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {}));
  const originalCheckin = prototype.checkin;
  prototype.checkin = async (credential: { cookie: string; accessToken?: string }) => {
    credential.cookie = 'new_api_refresh=rotated';
    credential.accessToken = 'browser-current';
    return { success: false, errorMessage: 'Temporary profile failure' };
  };
  try {
    const result = await executeCheckin(db, accountId, 'manual');
    assert.equal(result.status, 'failed');
    const saved = JSON.parse(publicCheckinTestHooks.decryptCredentialText(row.credential_data));
    assert.equal(saved.cookie, 'new_api_refresh=rotated');
    assert.equal(saved.accessToken, 'browser-current');
  } finally {
    prototype.checkin = originalCheckin;
  }
});

test('retries an ACW challenge for access tokens without an initial Cookie', async () => {
  const adapter = publicCheckinTestHooks.createAdapter('anyrouter', 'https://anyrouter.top', {});
  const calls: Array<Record<string, string>> = [];
  (adapter as unknown as {
    requestText: (path: string, init: { headers?: Record<string, string> }) => Promise<unknown>;
  }).requestText = async (_path, init) => {
    calls.push(init.headers || {});
    return calls.length === 1 ? {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Map([['content-type', 'text/html']]),
      setCookieHeaders: ['acw_tc=shield; Path=/', 'cdn_sec_tc=cdn; Path=/'],
      text: '<html><script>var arg1="0123456789ABCDEF0123456789ABCDEF01234567";</script></html>'
    } : {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Map([['content-type', 'application/json']]),
      setCookieHeaders: [],
      text: JSON.stringify({ success: true, data: { quota: 500000 } })
    };
  };

  const result = await adapter.getBalance({ type: 'access_token', accessToken: 'nap-test' });
  assert.deepEqual(result, { success: true, balance: 1 });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].Authorization, 'Bearer nap-test');
  assert.match(calls[1].Cookie, /acw_tc=shield/);
  assert.match(calls[1].Cookie, /cdn_sec_tc=cdn/);
  assert.match(calls[1].Cookie, /acw_sc__v2=[0-9a-f]{40}/);
});

test('Any Router adapter is still selected when stored platform is NewAPI', () => {
  const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://example.com', {}, 'Any Router');
  const headers = (adapter as unknown as {
    buildAuthHeaders(credential: unknown): Record<string, string>;
  }).buildAuthHeaders({
    type: 'cookie',
    cookie: 'session=abc; acw_sc__v2=shield',
    platformUserId: 174837
  });

  assert.deepEqual(headers, {
    Cookie: 'session=abc; acw_sc__v2=shield',
    'New-Api-User': '174837'
  });
});

test('NewAPI auth does not duplicate New-Api-User with case variants', () => {
  const adapter = publicCheckinTestHooks.createAdapter('new-api', 'https://ai.venlacy.com', {});
  const headers = (adapter as unknown as {
    buildAuthHeaders(credential: unknown): Record<string, string>;
  }).buildAuthHeaders({
    type: 'access_token',
    accessToken: 'sk-test',
    platformUserId: 4203
  });

  assert.equal(headers['New-Api-User'], '4203');
  assert.equal(headers['New-API-User'], undefined);
});

test('validates supported cron expressions', () => {
  assert.equal(publicCheckinTestHooks.validateCronExpression('0 8 * * *'), true);
  assert.equal(publicCheckinTestHooks.validateCronExpression('*/15 0-23 * * 1-5'), true);
  assert.equal(publicCheckinTestHooks.validateCronExpression('invalid cron'), false);
});

test('extracts notification and system announcement payloads into one announcement flow', () => {
  const items = publicCheckinTestHooks.extractAnnouncementsFromNoticePayload({
    data: {
      notice: '常规通知内容',
      systemNotice: '<b>系统公告内容</b>',
      announcements: [
        {
          id: 'upstream-1',
          title: '额度规则更新',
          content: '规则正文',
          url: 'https://public.example.test/notice/1'
        },
        {
          id: 'upstream-1',
          title: '额度规则更新重复',
          content: '规则正文重复'
        }
      ]
    }
  });

  assert.equal(items.length, 3);
  assert.deepEqual(
    items.map((item) => [item.title, item.level]),
    [
      ['通知', 'info'],
      ['系统公告', 'warning'],
      ['额度规则更新', 'info']
    ]
  );
  assert.equal(items[2].sourceKey, 'id:upstream-1');
  assert.equal(items[2].sourceUrl, 'https://public.example.test/notice/1');
});

test('syncs public checkin announcements by site with insert-only notifications and read state', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const notifications: Array<{ siteName: string; title: string; content: string; sourceUrl?: string | null }> = [];
  let fetchCount = 0;

  publicCheckinTestHooks.setAdapterOverride(() => ({
    getAnnouncements: async () => {
      fetchCount += 1;
      return [
        {
          sourceKey: 'notice-1',
          title: fetchCount === 1 ? '首次公告' : '首次公告已更新',
          content: fetchCount === 1 ? '第一版正文' : '第二版正文',
          level: 'info',
          sourceUrl: 'https://public.example.test/notice'
        }
      ];
    }
  } as ReturnType<typeof publicCheckinTestHooks.createAdapter>));
  publicCheckinTestHooks.setAnnouncementNotificationSenderOverride(async (_db, item) => {
    notifications.push(item);
  });

  try {
    const { siteId, accountId } = await seedPublicCheckinAccount(db);
    await seedPublicCheckinAccount(db, siteId);

    const firstSync = await publicCheckinTestHooks.syncAnnouncementsForSite(db, siteId);
    assert.equal(fetchCount, 1);
    assert.equal(firstSync.length, 1);
    assert.equal(firstSync[0].title, '首次公告');
    assert.equal(firstSync[0].readAt, null);
    assert.deepEqual(notifications.map((item) => item.title), ['首次公告']);

    const secondSync = await publicCheckinTestHooks.syncAnnouncementsForSite(db, siteId);
    assert.equal(fetchCount, 2);
    assert.equal(secondSync.length, 1);
    assert.equal(secondSync[0].title, '首次公告已更新');
    assert.equal(secondSync[0].content, '第二版正文');
    assert.equal(notifications.length, 1);

    const accountAnnouncements = await publicCheckinTestHooks.listAnnouncementsForAccount(db, accountId);
    assert.equal(accountAnnouncements.length, 1);
    assert.equal(accountAnnouncements[0].readAt, null);

    await publicCheckinTestHooks.markAnnouncementsReadForSite(db, siteId);
    const readAnnouncements = await publicCheckinTestHooks.listAnnouncementsForAccount(db, accountId);
    assert.ok(readAnnouncements[0].readAt);
  } finally {
    publicCheckinTestHooks.setAdapterOverride(null);
    publicCheckinTestHooks.setAnnouncementNotificationSenderOverride(null);
    await cleanup();
  }
});

test('public checkin settings route saves announcement polling interval', async () => {
  const { db, cleanup } = await createPublicCheckinDb();
  const app = new Hono<{ Bindings: { DB: D1Database } }>();
  registerPublicCheckinRoutes(app);

  try {
    const response = await app.request(
      'http://localhost/api/public-checkin/settings',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checkinTime: '09:30',
          timezone: 'Asia/Shanghai',
          announcementPollingIntervalMinutes: 15
        })
      },
      { DB: db }
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      scheduleMode: 'fixed',
      randomStartTime: '10:00',
      randomEndTime: '18:00',
      maxRetries: 3,
      retryMinMinutes: 30,
      retryMaxMinutes: 90,
      checkinCron: '30 9 * * *',
      checkinTime: '09:30',
      timezone: 'Asia/Shanghai',
      announcementPollingIntervalMinutes: 15
    });

    const loaded = await app.request('http://localhost/api/public-checkin/settings', {}, { DB: db });
    assert.equal(loaded.status, 200);
    assert.equal((await loaded.json()).announcementPollingIntervalMinutes, 15);

    const invalid = await app.request(
      'http://localhost/api/public-checkin/settings',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checkinTime: '09:30',
          timezone: 'Asia/Shanghai',
          announcementPollingIntervalMinutes: 10
        })
      },
      { DB: db }
    );
    assert.equal(invalid.status, 400);
  } finally {
    await cleanup();
  }
});
