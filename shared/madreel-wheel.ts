export interface MadreelWheelResult {
  success: boolean;
  status: 'success' | 'skipped' | 'failed' | 'unknown';
  localDate: string;
  cost: number | null;
  reward: number | null;
  net: number | null;
  points: number | null;
  draws: number | null;
  used: number | null;
  limit: number | null;
  note: string;
  retryable: boolean;
  retryAt?: number;
  occurredAt?: number;
}

export interface MadreelWheelDay {
  state: 'preparing' | 'sending' | 'sent' | 'unknown' | 'confirmed' | 'not_sent';
  source: 'automation' | 'manual';
  result: MadreelWheelResult | null;
}
