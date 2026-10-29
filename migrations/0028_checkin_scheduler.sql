CREATE TABLE IF NOT EXISTS checkin_scheduler_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  activation_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS checkin_daily_batches (
  local_date TEXT PRIMARY KEY,
  timezone TEXT NOT NULL,
  settings_json TEXT NOT NULL,
  planned_at INTEGER NOT NULL,
  window_end_at INTEGER NOT NULL,
  day_end_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'running', 'completed', 'skipped')),
  initial_notified INTEGER NOT NULL DEFAULT 0,
  final_notified INTEGER NOT NULL DEFAULT 0,
  initial_summary_json TEXT,
  notification_retry_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS checkin_account_tasks (
  local_date TEXT NOT NULL REFERENCES checkin_daily_batches(local_date) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('public', 'glados', 'dian115')),
  account_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  label TEXT NOT NULL,
  site_name TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'running', 'retry', 'success', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_run_at INTEGER,
  result_json TEXT,
  had_failure INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (local_date, provider, account_id)
);

CREATE INDEX IF NOT EXISTS checkin_account_tasks_due_idx
ON checkin_account_tasks (local_date, state, next_run_at);

INSERT OR IGNORE INTO public_checkin_settings (key, value) VALUES ('scheduleMode', 'random');
INSERT OR IGNORE INTO public_checkin_settings (key, value) VALUES ('randomStartTime', '10:00');
INSERT OR IGNORE INTO public_checkin_settings (key, value) VALUES ('randomEndTime', '18:00');
INSERT OR IGNORE INTO public_checkin_settings (key, value) VALUES ('maxRetries', '3');
INSERT OR IGNORE INTO public_checkin_settings (key, value) VALUES ('retryMinMinutes', '30');
INSERT OR IGNORE INTO public_checkin_settings (key, value) VALUES ('retryMaxMinutes', '90');
