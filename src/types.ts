import type { CheckinSchedulePolicy } from '../shared/checkin-schedule';
export type { CheckinSchedulerStatus } from '../shared/checkin-schedule';
export interface AccountItem {
  id: number;
  account: string;
  rowType: 'primary' | 'alias';
  rowId: string;
  primaryAccountId: number;
  primaryAccount: string;
  aliasId: number | null;
  aliases: string[];
  aliasCount: number;
  matchedAlias: string | null;
  password: string;
  clientId: string | null;
  clientSecret: string | null;
  refreshToken: string | null;
  authType: 'manual' | 'microsoft_oauth';
  remark: string | null;
  createdAt: string;
  syncStatus: string;
  syncMessage: string | null;
  refreshedAt: string | null;
  fetchedAt: string | null;
  fetchedCount: number;
  tokenStatus: TokenStatus;
  tokenMessage: string | null;
  tokenCheckedAt: string | null;
  mailFetchProvider: 'graph' | 'imap' | null;
  mailFetchScope: 'graph-mail-read' | 'graph-default' | 'imap-oauth' | null;
  mailFetchErrorCode: string | null;
  mailFetchStrategyUpdatedAt: string | null;
  tokenCountdownDays: number | null;
  tokenBaseAt: string | null;
}

export interface AccountPayload {
  account: string;
  password: string;
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  remark?: string;
}

export interface AccountAliasItem {
  id: number;
  accountId: number;
  aliasAccount: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImportResult {
  inserted: number;
  skipped: number;
  errors: Array<{ line: number; raw: string; reason: string }>;
}

export interface IngestConfig {
  delimiter: string;
  captchaField: string;
  accountField: string;
  passwordField: string;
  clientIdField: string;
  clientSecretField: string;
  tokenField: string;
}

export interface ExternalApiConfig {
  mailApiToken: string;
}

export interface SystemProxyConfig {
  proxyUrl: string;
}

export interface YesCaptchaConfig {
  clientKey: string;
}

export interface SystemProxyTestResult {
  ok: boolean;
  message: string;
  targetUrl: string;
  ip?: string;
  colo?: string;
  elapsedMs: number;
}

export interface TelegramNotificationConfig {
  enabled: boolean;
  botToken?: string;
  botTokenConfigured?: boolean;
  clearBotToken?: boolean;
  chatId: string;
  useSystemProxy: boolean;
}

export interface NotificationConfig {
  telegram: TelegramNotificationConfig;
}

export interface NotificationTestResult {
  ok: boolean;
  message: string;
}

export interface CloudMailConfig {
  apiBaseUrl: string;
  adminEmail: string;
  adminPassword: string;
  availableDomains: string[];
}

export interface CloudMailAccountItem {
  userId: number;
  email: string;
  status: number;
  receiveEmailCount: number;
  sendEmailCount: number;
  activeTime: string | null;
  createTime: string | null;
  remark: string | null;
}

export interface CloudMailAccountListResponse {
  items: CloudMailAccountItem[];
  total: number;
  page: number;
  pageSize: number;
  syncedAt?: string | null;
  cacheEmpty?: boolean;
}

export interface CloudMailCreatePayload {
  localPart: string;
  domain: string;
}

export interface CloudMailSyncResponse {
  ok: true;
  synced: number;
  syncedAt: string;
}

export interface CloudMailShareResponse {
  email: string;
  shareUrl: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface CloudMailPublicShareInboxResponse {
  account: string;
  messages: AccountMailItem[];
  readonly: true;
}

export type PublicCheckinPlatform = 'new-api' | 'one-api' | 'onehub' | 'anyrouter';
export type PublicCheckinCredentialType = 'password' | 'access_token' | 'cookie';
export type PublicCheckinAccountStatus = 'active' | 'disabled' | 'error';
export type PublicCheckinStatus = 'success' | 'failed' | 'skipped';
export type PublicCheckinTriggeredBy = 'scheduler' | 'manual';
export type PublicCheckinDailyBalanceDisplayMode = 'none' | 'reward' | 'usage';

export interface PublicCheckinSite {
  id: number;
  name: string;
  url: string;
  platform: PublicCheckinPlatform;
  createdAt: number | null;
  updatedAt: number | null;
}

export interface PublicCheckinCredential {
  type: PublicCheckinCredentialType;
  username?: string;
  password?: string;
  accessToken?: string;
  cookie?: string;
  platformUserId?: number;
}

export interface PublicCheckinAccount {
  id: number;
  siteId: number;
  label: string;
  credentialType: PublicCheckinCredentialType;
  hasCredential: boolean;
  hasApiKey: boolean;
  balance: number | null;
  balanceUpdatedAt: number | null;
  checkinEnabled: boolean;
  useProxy: boolean;
  status: PublicCheckinAccountStatus;
  lastError: string | null;
  dailyBalanceDisplayMode: PublicCheckinDailyBalanceDisplayMode;
  dailyBalanceDisplayAmount: number | null;
  announcementUnreadCount: number;
  healthState: 'normal' | 'abnormal' | 'failed' | 'unknown';
  healthMessage: string | null;
  createdAt: number | null;
  updatedAt: number | null;
  site: PublicCheckinSite;
}

export interface PublicCheckinAccountPayload {
  siteId?: number;
  site?: Pick<PublicCheckinSite, 'name' | 'url' | 'platform'>;
  label: string;
  credentialType: PublicCheckinCredentialType;
  credential?: PublicCheckinCredential | null;
  apiKey?: string | null;
  checkinEnabled: boolean;
  useProxy: boolean;
  status?: PublicCheckinAccountStatus;
}

export interface PublicCheckinLog {
  id: number;
  accountId: number;
  triggeredBy: PublicCheckinTriggeredBy;
  status: PublicCheckinStatus;
  reward: number | null;
  rewardNote: string | null;
  errorMessage: string | null;
  executedAt: number;
  accountLabel: string;
  siteName: string;
}

export interface PublicCheckinLogResponse {
  items: PublicCheckinLog[];
  total: number;
  limit: number;
  offset: number;
}

export interface PublicCheckinStats {
  totalAccounts: number;
  enabledAccounts: number;
  todaySuccess: number;
  todayReward: number;
  sevenDay: Array<{ status: PublicCheckinStatus; count: number; reward: number }>;
}

export interface PublicCheckinSettings extends CheckinSchedulePolicy {
  checkinCron: string;
  checkinTime: string;
  timezone: string;
  announcementPollingIntervalMinutes: 15 | 30 | 60;
}

export interface PublicCheckinAnnouncement {
  id: number;
  siteId: number;
  sourceKey: string;
  title: string;
  content: string;
  level: 'info' | 'warning' | 'error';
  sourceUrl: string | null;
  firstSeenAt: number | null;
  lastSeenAt: number | null;
  readAt: number | null;
}

export interface PublicCheckinBalanceResult {
  success: boolean;
  balance?: number;
  errorMessage?: string;
}

export interface PublicCheckinRunResult {
  success: boolean;
  status: PublicCheckinStatus;
  reward?: number | null;
  rewardNote?: string | null;
  errorMessage?: string | null;
  balanceBefore?: number | null;
  balanceAfter?: number | null;
}

export interface PublicCheckinAccountCredentialResponse {
  credentialType: PublicCheckinCredentialType;
  credential: PublicCheckinCredential;
  apiKey?: string;
}

export interface PublicCheckinModelProbeItem {
  model: string;
}

export interface PublicCheckinProbeRateLimit {
  windowSeconds: 60;
  warningThreshold: 4;
  blockedThreshold: 5;
  usedCount: number;
  remainingCount: number;
  retryAfterSeconds: number;
  shouldWarn: boolean;
  blocked: boolean;
}

export interface PublicCheckinModelProbeResponse {
  accountId: number;
  siteName: string;
  items: PublicCheckinModelProbeItem[];
  probeRateLimit: PublicCheckinProbeRateLimit;
}

export interface PublicCheckinSingleModelProbeRequest {
  model: string;
}

export interface PublicCheckinSingleModelProbeResponse {
  accountId: number;
  siteName: string;
  model: string;
  success: boolean;
  prompt: string;
  responseText: string | null;
  errorMessage: string | null;
  latencyMs: number;
  checkedAt: number;
  probeRateLimit: PublicCheckinProbeRateLimit;
}

export interface PublicCheckinBatchResult {
  accountId: number;
  label?: string;
  siteName?: string;
  success?: boolean;
  balance?: number;
  errorMessage?: string;
  result?: PublicCheckinRunResult;
}

export type PokemonRenewalAccountStatus = 'success' | 'skipped' | 'failed';
export type PokemonRenewalRunStatus = 'running' | 'completed' | 'failed' | 'interrupted';
export type PokemonRenewalLogLevel = 'info' | 'success' | 'warning' | 'error';

export interface PokemonRenewalAccount {
  id: number;
  email: string;
  enabled: boolean;
  expiredAt: number | null;
  lastStatus: PokemonRenewalAccountStatus | null;
  lastMessage: string | null;
  lastRunAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface PokemonRenewalConfig {
  couponCode: string;
  configured: boolean;
}

export interface PokemonRenewalLogEntry {
  at: number;
  level: PokemonRenewalLogLevel;
  accountId: number | null;
  accountEmail: string | null;
  stage: string;
  message: string;
}

export interface PokemonRenewalResult {
  id: number;
  runId: string;
  accountId: number | null;
  accountEmail: string;
  status: PokemonRenewalAccountStatus;
  reasonCode: string;
  message: string;
  expiredAtBefore: number | null;
  expiredAtAfter: number | null;
  tradeNo: string | null;
  startedAt: number;
  finishedAt: number;
}

export interface PokemonRenewalRunSnapshot {
  id: string;
  status: PokemonRenewalRunStatus;
  totalCount: number;
  successCount: number;
  skippedCount: number;
  failedCount: number;
  currentAccountId: number | null;
  progress: number;
  message: string;
  logs: PokemonRenewalLogEntry[];
  errorMessage: string | null;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  results: PokemonRenewalResult[];
}

export type GladosExchangePlan = 'plan100' | 'plan200' | 'plan500';
export type GladosCheckinStatus = 'success' | 'repeat' | 'failed';
export type GladosCheckinAccountStatus = 'active' | 'disabled' | 'error';

export interface GladosCheckinAccount {
  id: number;
  label: string;
  exchangeEnabled: boolean;
  exchangePlan: GladosExchangePlan | null;
  checkinEnabled: boolean;
  useProxy: boolean;
  points: number | null;
  leftDays: number | null;
  balanceUpdatedAt: number | null;
  todayRewardPoints: number | null;
  subscriptionUrl: string | null;
  expiresAt: number | null;
  trafficUsedBytes: number | null;
  trafficLimitGb: number | null;
  planLevel: string | null;
  lastStatus: GladosCheckinStatus | null;
  lastMessage: string | null;
  lastRunAt: number | null;
  status: GladosCheckinAccountStatus;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface GladosCheckinLog {
  id: number;
  accountId: number;
  triggeredBy: 'scheduler' | 'manual';
  status: 'success' | 'failed' | 'skipped';
  reward: number | null;
  rewardNote: string | null;
  errorMessage: string | null;
  executedAt: number;
  accountLabel: string;
  siteName: string;
}

export interface GladosCheckinLogResponse {
  items: GladosCheckinLog[];
  total: number;
  limit: number;
  offset: number;
}

export interface GladosTestResult {
  success: boolean;
  message: string;
  email?: string;
  leftDays?: number | null;
  points?: number | null;
  subscriptionUrl?: string | null;
  expiresAt?: number | null;
  trafficUsedBytes?: number | null;
  trafficLimitGb?: number | null;
  planLevel?: string | null;
}

export type TranslationProvider = 'openai' | 'deeplx';

export type Dian115CheckinMode = 'normal' | 'lucky';
export type Dian115CredentialType = 'cookie' | 'password';
export type Dian115CheckinStatus = 'success' | 'repeat' | 'failed';
export type Dian115CheckinAccountStatus = 'active' | 'disabled' | 'error';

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
}

export interface Dian115CheckinLog {
  id: number;
  accountId: number;
  triggeredBy: 'scheduler' | 'manual';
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

export interface Dian115TestResult {
  success: boolean;
  message: string;
  nickname?: string;
  email?: string;
  points?: number | null;
  lastSigninDate?: string | null;
}

export interface TranslationConfig {
  enabled: boolean;
  priorityProvider: TranslationProvider;
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  deeplxBaseUrl: string;
  deeplxApiKey: string;
}

export interface TranslationResponse {
  provider: TranslationProvider;
  model?: string;
  translatedText: string;
  translatedHtml?: string;
}

export interface TranslationTestResult {
  provider: TranslationProvider;
  ok: boolean;
  message: string;
  translatedText?: string;
  model?: string;
}

export interface TranslationTestResponse {
  results: TranslationTestResult[];
}

export interface OpenAiModelsResponse {
  items: string[];
}

export type SystemBackupStatus = 'running' | 'success' | 'error';

export interface SystemBackupJob {
  id: string;
  status: SystemBackupStatus;
  createdAt: string;
  updatedAt: string;
  progress: number;
  message: string;
  logs: string[];
  filename: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  error: string | null;
}

export interface SystemBackupJobResponse {
  item: SystemBackupJob;
}

export type TokenStatus = 'unknown' | 'valid' | 'invalid';

export type MailFetchMode = 'auto' | 'graph' | 'imap';
export type ResolvedMailFetchMode = 'graph' | 'imap';

export interface BatchActionDetail {
  id: number;
  account: string;
  ok: boolean;
  message: string;
  fetchedCount?: number;
}

export interface BatchActionResult {
  total: number;
  success: number;
  failure: number;
  details: BatchActionDetail[];
}

export type TokenRefreshStreamEvent =
  | { type: 'start'; total: number }
  | { type: 'account-start'; index: number; total: number; account: string }
  | { type: 'account-done'; index: number; total: number; detail: BatchActionDetail }
  | { type: 'done'; result: BatchActionResult }
  | { type: 'error'; message: string };

export interface AccountMailItem {
  id: string;
  subject: string;
  from: string;
  toRecipients?: MailRecipient[];
  ccRecipients?: MailRecipient[];
  matchedRecipients?: string[];
  recipientMatchKind?: 'requested' | 'other' | 'unknown';
  receivedAt: string;
  preview: string;
  contentType: string;
  content: string;
  folderKind: 'inbox' | 'junk';
  folderLabel: string;
  isRead: boolean | null;
}

export interface MailRecipient {
  name: string;
  address: string;
  display: string;
}

export interface AccountMessagesResponse {
  accountId: number;
  account: string;
  requestedEmail?: string;
  resolvedAccount?: string;
  matchedAlias?: string | null;
  mode: MailFetchMode;
  resolvedMode: ResolvedMailFetchMode;
  messages: AccountMailItem[];
}

export interface CloudMailMessagesResponse {
  account: string;
  messages: AccountMailItem[];
}

export interface LinuxDoMailConfig {
  email: string;
  displayName: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  useSystemProxy: boolean;
  authToken?: string;
  tokenConfigured: boolean;
  updatedAt: string | null;
}

export interface LinuxDoMailConnectionCheck {
  ok: boolean;
  message: string;
}

export interface LinuxDoMailConnectionTestResponse {
  ok: boolean;
  useSystemProxy: boolean;
  proxyConfigured: boolean;
  imap: LinuxDoMailConnectionCheck;
  smtp: LinuxDoMailConnectionCheck;
}

export interface LinuxDoMailMessagesResponse {
  account: string;
  messages: AccountMailItem[];
}

export interface LinuxDoMailSendPayload {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  text?: string;
  html?: string;
}

export interface LinuxDoMailSendResponse {
  ok: true;
  messageId: string;
}

export interface AuthUser {
  username: string;
}
