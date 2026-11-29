import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

export interface TelegramWorkerInput {
  action: 'login_start' | 'login_code' | 'login_password' | 'status' | 'command' | 'reconcile';
  apiId: number;
  apiHash: string;
  session?: string;
  expectedUserId?: string;
  proxyUrl?: string;
  phone?: string;
  code?: string;
  password?: string;
  phoneCodeHash?: string;
  command?: '/qd' | '/lqd' | '/me' | '/balance';
  baselineId?: number;
  messageId?: number;
  startedAt?: number;
}
export interface TelegramWorkerEvent {
  event: 'ready' | 'sent';
  baselineId?: number;
  messageId?: number;
}
export interface TelegramWorkerResult {
  ok: boolean;
  code?: string;
  message?: string;
  retryAfter?: number;
  sent?: boolean;
  step?: 'code' | 'password' | 'connected';
  session?: string;
  phoneCodeHash?: string;
  userId?: string;
  username?: string;
  phone?: string;
  messages?: Array<{ id: number; text: string }>;
}
export type TelegramWorker = (
  input: TelegramWorkerInput,
  event?: (event: TelegramWorkerEvent) => Promise<void>,
) => Promise<TelegramWorkerResult>;

// No stderr, credentials or child exception strings are exposed to logs or callers.
export const runTelegramWorker: TelegramWorker = (input, onEvent) =>
  new Promise((resolve) => {
    const here = fileURLToPath(new URL('.', import.meta.url));
    const script = [`${here}telegram_checkin.py`, `${here}runtime/telegram_checkin.py`].find(existsSync);
    if (!script) return resolve({ ok: false, code: 'worker_missing', message: 'Telegram 运行组件缺失' });
    const child = spawn(
      process.env.DIAN115_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
      ['-u', script],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    let done = false;
    let chain = Promise.resolve();
    const finish = (result: TelegramWorkerResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      resolve(result);
    };
    const timer = setTimeout(
      () => finish({ ok: false, code: 'worker_timeout', message: 'Telegram 请求超时，请确认结果后再操作' }),
      90_000,
    );
    child.on('error', () =>
      finish({
        ok: false,
        code: 'worker_unavailable',
        message: '无法启动 Telegram 组件，请检查 Python 和 Telethon 安装',
      }),
    );
    child.stdin.on('error', () => {});
    child.stderr.resume();
    createInterface({ input: child.stdout }).on('line', (line) => {
      chain = chain
        .then(async () => {
          if (done) return;
          if (line.length > 100_000) throw new Error('Invalid worker output');
          const payload = JSON.parse(line);
          if (payload.event) {
            if (!['ready', 'sent'].includes(payload.event)) throw new Error('Invalid worker event');
            await onEvent?.(payload);
            // The database must acknowledge each boundary before the child proceeds.
            child.stdin.write('{"ack":true}\n');
          } else finish(payload as TelegramWorkerResult);
        })
        .catch(() =>
          finish({ ok: false, code: 'worker_protocol', message: 'Telegram 执行状态保存失败，已停止请求' }),
        );
    });
    child.on('close', () => {
      void chain.then(() =>
        finish({ ok: false, code: 'worker_closed', message: 'Telegram 组件意外退出，请确认执行结果' }),
      );
    });
    child.stdin.write(JSON.stringify(input) + '\n');
  });

export interface MadreelReply {
  outcome: 'success' | 'repeat' | 'profile' | 'blocked' | 'unknown';
  reward: number | null;
  points: number | null;
  message: string;
}
function numeric(value: string | undefined): number | null {
  if (value === undefined) return null;
  const n = Number(value.replace(/[,，\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}
export function parseMadreelReply(text: string, kind: 'checkin' | 'profile'): MadreelReply {
  const clean = text.replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, '').replace(/−/g, '-')
    .replace(/<\/?(?:b|strong|i|em|u|s|code|pre|span)\b[^>]*>/gi, '')
    .replace(/&nbsp;|&#160;/gi, ' ');
  const currentPayout = clean.match(/(?:普通|运气|幸运)签到\s*[:：][^\r\n]*?([+-][\d,，]+)\s*积分\s*[（(]\s*当前\s*[:：]?\s*([+-]?[\d,，]+)\s*[,，)）]/);
  const points = numeric(
    clean.match(/(?:当前积分|积分余额|剩余积分|余额|积分)\s*[:：]\s*([+-]?[\d,，]+)/)?.[1] ??
      clean.match(/余额\s*[:：]?\s*([+-]?[\d,，]+)\s*积分/)?.[1] ?? currentPayout?.[2],
  );
  let outcome: MadreelReply['outcome'] = 'unknown';
  let reward: number | null = null;
  if (
    /(?:未绑定|尚未绑定|没有绑定|先绑定|绑定.*(?:失败|失效)|未授权|未登录|重新登录|验证码|人机验证|签到\s*[:：]?\s*失败|权限不足|禁止签到|封禁)/.test(
      clean,
    )
  )
    outcome = 'blocked';
  else if (kind === 'checkin') {
    if (/(?:今日|今天|当天).{0,12}(?:已.{0,3}签到|签过)|already_signed/.test(clean)) outcome = 'repeat';
    else if (currentPayout || /(?:普通|运气|幸运)?签到\s*(?:成功|完成)|(?:空签|倒霉签)/.test(clean)) {
      outcome = 'success';
      reward = numeric(
        currentPayout?.[1] ?? clean.match(/(?:获得|奖励|倒霉签|扣除|扣了|扣分)\s*[:：]?\s*([+-]?[\d,，]+)\s*(?:积分|分)/)?.[1] ??
          clean.match(/([+-][\d,，]+)\s*积分/)?.[1],
      );
      if (reward !== null && /(?:扣除|扣了|扣分)\s*[:：]?\s*\d/.test(clean)) reward = -Math.abs(reward);
      if (reward === null && /空签/.test(clean)) reward = 0;
    }
  } else if (points !== null) outcome = 'profile';
  return { outcome, reward, points, message: clean.slice(0, 1500) };
}
