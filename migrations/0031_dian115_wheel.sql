ALTER TABLE dian115_checkin_accounts ADD COLUMN wheel_enabled INTEGER NOT NULL DEFAULT 0;
CREATE TABLE dian115_wheel_attempts (
  account_id INTEGER NOT NULL REFERENCES dian115_checkin_accounts(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  command TEXT NOT NULL DEFAULT '/zp 20' CHECK(command = '/zp 20'),
  source TEXT NOT NULL DEFAULT 'automation' CHECK(source IN ('automation','manual')),
  telegram_user_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('preparing','sending','sent','unknown','confirmed','not_sent')),
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  baseline_id INTEGER,
  message_id INTEGER,
  result_json TEXT,
  PRIMARY KEY(account_id,local_date)
);
