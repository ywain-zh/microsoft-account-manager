export type CheckinProvider = 'public' | 'glados' | 'dian115';

const locks = new Set<string>();

// Shared by the scheduler and all manual entry points. Busy is not a failed attempt.
export async function withCheckinAccountLock<T>(
  provider: CheckinProvider,
  accountId: number,
  task: () => Promise<T>
): Promise<{ busy: true } | { busy: false; value: T }> {
  const key = `${provider}:${accountId}`;
  if (locks.has(key)) return { busy: true };
  locks.add(key);
  try {
    return { busy: false, value: await task() };
  } finally {
    locks.delete(key);
  }
}
