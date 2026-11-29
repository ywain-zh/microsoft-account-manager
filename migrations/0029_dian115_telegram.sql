-- Keep account IDs and logs. Legacy credentials are retired, never reused.
ALTER TABLE dian115_checkin_accounts ADD COLUMN telegram_api_id INTEGER;
ALTER TABLE dian115_checkin_accounts ADD COLUMN telegram_api_hash_data TEXT;
ALTER TABLE dian115_checkin_accounts ADD COLUMN telegram_session_data TEXT;
ALTER TABLE dian115_checkin_accounts ADD COLUMN telegram_user_id TEXT;
ALTER TABLE dian115_checkin_accounts ADD COLUMN telegram_username TEXT;
ALTER TABLE dian115_checkin_accounts ADD COLUMN telegram_retry_at INTEGER;
UPDATE dian115_checkin_accounts
SET checkin_enabled = 0, cookie_data = '', password_data = NULL,
    last_error = '请连接 Telegram 并确认门户账号绑定后开启签到';
CREATE UNIQUE INDEX dian115_telegram_user_idx
ON dian115_checkin_accounts(telegram_user_id) WHERE telegram_user_id IS NOT NULL;

CREATE TABLE dian115_telegram_attempts (
  account_id INTEGER NOT NULL REFERENCES dian115_checkin_accounts(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  command TEXT NOT NULL CHECK(command IN ('/qd', '/lqd')),
  telegram_user_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('preparing', 'sending', 'sent', 'unknown', 'confirmed', 'not_sent')),
  baseline_id INTEGER,
  message_id INTEGER,
  started_at INTEGER NOT NULL,
  result_json TEXT,
  PRIMARY KEY(account_id, local_date)
);
