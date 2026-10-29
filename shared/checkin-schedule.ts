export interface CheckinSchedulePolicy {
  scheduleMode: 'fixed' | 'random';
  randomStartTime: string;
  randomEndTime: string;
  maxRetries: number;
  retryMinMinutes: number;
  retryMaxMinutes: number;
}

export const DEFAULT_CHECKIN_POLICY: CheckinSchedulePolicy = {
  scheduleMode: 'random',
  randomStartTime: '10:00',
  randomEndTime: '18:00',
  maxRetries: 3,
  retryMinMinutes: 30,
  retryMaxMinutes: 90
};

export function validateCheckinPolicy(policy: CheckinSchedulePolicy): Partial<Record<keyof CheckinSchedulePolicy, string>> {
  const errors: Partial<Record<keyof CheckinSchedulePolicy, string>> = {};
  if (!['fixed', 'random'].includes(policy.scheduleMode)) errors.scheduleMode = '请选择固定或随机模式';
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!timePattern.test(policy.randomStartTime)) errors.randomStartTime = '请选择有效的开始时间';
  if (!timePattern.test(policy.randomEndTime)) errors.randomEndTime = '请选择有效的结束时间';
  if (!errors.randomStartTime && !errors.randomEndTime && policy.randomStartTime >= policy.randomEndTime) {
    errors.randomEndTime = '结束时间必须晚于开始时间，且不能跨天';
  }
  if (!Number.isInteger(policy.maxRetries) || policy.maxRetries < 0 || policy.maxRetries > 3) errors.maxRetries = '额外重试次数应为 0～3 次';
  if (!Number.isInteger(policy.retryMinMinutes) || policy.retryMinMinutes < 1 || policy.retryMinMinutes > 1440) errors.retryMinMinutes = '最短间隔应为 1～1440 分钟';
  if (!Number.isInteger(policy.retryMaxMinutes) || policy.retryMaxMinutes < 1 || policy.retryMaxMinutes > 1440) errors.retryMaxMinutes = '最长间隔应为 1～1440 分钟';
  if (!errors.retryMinMinutes && !errors.retryMaxMinutes && policy.retryMaxMinutes < policy.retryMinMinutes) errors.retryMaxMinutes = '最长间隔不能小于最短间隔';
  return errors;
}

export interface CheckinSchedulerStatus {
  localDate: string;
  timezone: string;
  activationDate: string | null;
  state: 'pending' | 'running' | 'completed' | 'skipped' | 'inactive';
  plannedAt: number | null;
  pendingRetries: number;
  nextRunAt: number | null;
  policy: CheckinSchedulePolicy | null;
}
