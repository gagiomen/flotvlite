-- Flo Lite TV 5.0 — Unified Accounts, Cloud Sync & Commerce Schema (Cloudflare D1)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  label TEXT,
  email TEXT,
  role TEXT NOT NULL DEFAULT 'customer',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_id TEXT NOT NULL UNIQUE,
  pairing_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'trial',
  trial_used INTEGER NOT NULL DEFAULT 1,
  plan_days INTEGER NOT NULL DEFAULT 2,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  account_code TEXT NOT NULL UNIQUE,
  identifier TEXT UNIQUE,
  email TEXT,
  pin_hash TEXT,
  password_hash TEXT,
  plan TEXT NOT NULL DEFAULT 'trial',
  max_devices INTEGER NOT NULL DEFAULT 5,
  status TEXT NOT NULL DEFAULT 'trial_pending',
  trial_started_at INTEGER,
  trial_already_claimed INTEGER NOT NULL DEFAULT 0,
  device_fingerprint TEXT,
  expires_at INTEGER,
  promo_code TEXT,
  legacy_pairing_code TEXT UNIQUE,
  last_seen_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_accounts_code ON accounts(account_code);
CREATE INDEX IF NOT EXISTS idx_accounts_identifier ON accounts(identifier);
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_email_uq ON accounts(email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_accounts_legacy_pair ON accounts(legacy_pairing_code);
CREATE INDEX IF NOT EXISTS idx_accounts_status ON accounts(status);

CREATE TABLE IF NOT EXISTS account_devices (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  device_id TEXT NOT NULL UNIQUE,
  device_label TEXT NOT NULL,
  client_type TEXT NOT NULL DEFAULT 'web',
  device_fingerprint TEXT,
  session_jti TEXT NOT NULL,
  last_seen_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id)
);

CREATE INDEX IF NOT EXISTS idx_accdev_account ON account_devices(account_id);
CREATE INDEX IF NOT EXISTS idx_accdev_device ON account_devices(device_id);
CREATE INDEX IF NOT EXISTS idx_accdev_fp ON account_devices(device_fingerprint);

CREATE TABLE IF NOT EXISTS trial_devices (
  device_fingerprint TEXT PRIMARY KEY,
  first_flo_id TEXT NOT NULL,
  first_ip TEXT,
  claimed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trial_devices_ip ON trial_devices(first_ip, claimed_at);

CREATE TABLE IF NOT EXISTS tv_link_codes (
  code TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT 'Android TV',
  client_type TEXT NOT NULL DEFAULT 'tv',
  status TEXT NOT NULL DEFAULT 'pending',
  account_id TEXT,
  session_jti TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tvlink_device ON tv_link_codes(device_id);

CREATE TABLE IF NOT EXISTS cloud_sync (
  account_id TEXT PRIMARY KEY,
  favorites_json TEXT NOT NULL DEFAULT '[]',
  vod_progress_json TEXT NOT NULL DEFAULT '[]',
  watchlist_json TEXT NOT NULL DEFAULT '[]',
  prefs_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS stream_reports (
  id TEXT PRIMARY KEY,
  account_id TEXT,
  device_id TEXT,
  platform TEXT NOT NULL DEFAULT 'web',
  channel_id TEXT,
  channel_name TEXT NOT NULL,
  stream_url TEXT,
  reason TEXT DEFAULT 'Stream nefuncțional',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON stream_reports(status, created_at);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  account_id TEXT,
  license_id TEXT,
  provider TEXT NOT NULL,
  external_tx_id TEXT UNIQUE,
  plan TEXT NOT NULL DEFAULT 'family',
  promo_code TEXT,
  amount_ron REAL NOT NULL DEFAULT 20.0,
  currency TEXT NOT NULL DEFAULT 'EUR',
  amount_charged TEXT,
  status TEXT NOT NULL,
  pending_verification INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payments_account ON payments(account_id);
CREATE INDEX IF NOT EXISTS idx_payments_pending ON payments(pending_verification, status);
CREATE INDEX IF NOT EXISTS idx_payments_tx ON payments(external_tx_id);

CREATE TABLE IF NOT EXISTS activation_codes (
  code TEXT PRIMARY KEY,
  days INTEGER NOT NULL DEFAULT 30,
  plan TEXT NOT NULL DEFAULT 'family',
  status TEXT NOT NULL DEFAULT 'unused',
  used_by_license_id TEXT,
  used_by_account_id TEXT,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stream_catalog (
  id TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS device_hardware_locks (
  hardware_fp TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  mac_address TEXT,
  last_ip_hash TEXT,
  client_type TEXT NOT NULL DEFAULT 'web',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hwlock_mac ON device_hardware_locks(mac_address);
CREATE INDEX IF NOT EXISTS idx_hwlock_account ON device_hardware_locks(account_id);

CREATE TABLE IF NOT EXISTS ip_trial_locks (
  ip_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  client_type TEXT NOT NULL DEFAULT 'web',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  account_id TEXT,
  account_code TEXT,
  author_name TEXT NOT NULL,
  plan_badge TEXT NOT NULL DEFAULT 'Trial',
  is_admin INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL,
  ip_hash TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_created ON chat_messages(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_pinned ON chat_messages(is_pinned, created_at DESC);
