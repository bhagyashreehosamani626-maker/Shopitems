import type { ExpiryStatus } from '../types.ts';

export type ExpiryBucketId =
  | 'expired'
  | 'today'
  | 'tomorrow'
  | 'within_7'
  | 'within_15'
  | 'within_30'
  | 'safe';

export interface ExpiryBucketMeta {
  id: ExpiryBucketId;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  dotClass: string;
}

export const EXPIRY_BUCKETS: ExpiryBucketMeta[] = [
  {
    id: 'expired',
    label: 'Already Expired Products',
    shortLabel: 'Already Expired',
    description: 'Past printed expiry date — remove from sale/prep immediately',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClass: 'bg-rose-600'
  },
  {
    id: 'today',
    label: 'Expiring Today',
    shortLabel: 'Expiring Today',
    description: 'Expires on the current business date (0 days left)',
    badgeClass: 'bg-red-50 text-red-700 border-red-300',
    dotClass: 'bg-red-600'
  },
  {
    id: 'tomorrow',
    label: 'Expiring Tomorrow',
    shortLabel: 'Expiring Tomorrow',
    description: 'Expires in 1 day — prioritize clearance or kitchen use',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
    dotClass: 'bg-amber-500'
  },
  {
    id: 'within_7',
    label: 'Expiring Within 7 Days',
    shortLabel: 'Within 7 Days',
    description: '2 to 7 days remaining before expiry',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    dotClass: 'bg-amber-500'
  },
  {
    id: 'within_15',
    label: 'Expiring Within 15 Days',
    shortLabel: 'Within 15 Days',
    description: '8 to 15 days remaining before expiry',
    badgeClass: 'bg-yellow-50 text-yellow-800 border-yellow-200',
    dotClass: 'bg-yellow-500'
  },
  {
    id: 'within_30',
    label: 'Expiring Within 30 Days',
    shortLabel: 'Within 30 Days',
    description: '16 to 30 days remaining before expiry',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    dotClass: 'bg-sky-500'
  },
  {
    id: 'safe',
    label: 'Safe Products',
    shortLabel: 'Safe (>30 Days)',
    description: 'More than 30 days of shelf life remaining',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500'
  }
];

export function classifyExpiryBucket(daysRemaining: number): ExpiryBucketId {
  if (daysRemaining < 0) return 'expired';
  if (daysRemaining === 0) return 'today';
  if (daysRemaining === 1) return 'tomorrow';
  if (daysRemaining <= 7) return 'within_7';
  if (daysRemaining <= 15) return 'within_15';
  if (daysRemaining <= 30) return 'within_30';
  return 'safe';
}

export function getExpiryBucketMeta(bucketId: ExpiryBucketId): ExpiryBucketMeta {
  return EXPIRY_BUCKETS.find(b => b.id === bucketId) || EXPIRY_BUCKETS[6];
}

export function calculateDaysRemaining(expiryDate: string, currentDate: string): number {
  if (!expiryDate || !currentDate) return 0;

  const expiry = new Date(expiryDate);
  const current = new Date(currentDate);

  const utc1 = Date.UTC(expiry.getFullYear(), expiry.getMonth(), expiry.getDate());
  const utc2 = Date.UTC(current.getFullYear(), current.getMonth(), current.getDate());

  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((utc1 - utc2) / msPerDay);
}

export function getExpiryStatus(daysRemaining: number, threshold = 30): ExpiryStatus {
  if (daysRemaining < 0) {
    return 'expired';
  } else if (daysRemaining <= threshold) {
    return 'expiring_soon';
  }
  return 'fresh';
}

export function getDaysRemainingLabel(daysRemaining: number): {
  text: string;
  badgeClass: string;
  dotClass: string;
  urgency: 'critical' | 'warning' | 'normal' | 'expired';
} {
  if (daysRemaining < 0) {
    const abs = Math.abs(daysRemaining);
    return {
      text: abs === 1 ? 'Expired yesterday' : `Expired ${abs}d ago`,
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 font-semibold',
      dotClass: 'bg-rose-500',
      urgency: 'expired'
    };
  } else if (daysRemaining === 0) {
    return {
      text: 'Expires today',
      badgeClass: 'bg-red-50 text-red-700 border-red-300 font-bold',
      dotClass: 'bg-red-600',
      urgency: 'critical'
    };
  } else if (daysRemaining === 1) {
    return {
      text: 'Expires tomorrow',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-300 font-semibold',
      dotClass: 'bg-amber-500',
      urgency: 'critical'
    };
  } else if (daysRemaining <= 7) {
    return {
      text: `${daysRemaining}d left (≤7d)`,
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 font-semibold',
      dotClass: 'bg-amber-500',
      urgency: 'warning'
    };
  } else if (daysRemaining <= 15) {
    return {
      text: `${daysRemaining}d left (≤15d)`,
      badgeClass: 'bg-yellow-50 text-yellow-800 border-yellow-200',
      dotClass: 'bg-yellow-500',
      urgency: 'warning'
    };
  } else if (daysRemaining <= 30) {
    return {
      text: `${daysRemaining}d left (≤30d)`,
      badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
      dotClass: 'bg-sky-500',
      urgency: 'warning'
    };
  } else {
    return {
      text: `${daysRemaining}d left (Safe)`,
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      dotClass: 'bg-emerald-500',
      urgency: 'normal'
    };
  }
}

export function formatDate(dateString: string): string {
  if (!dateString) return '-';
  try {
    const [year, month, day] = dateString.split('-');
    const date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return dateString;
  }
}

export function formatCurrency(amount: number, currency = '₹'): string {
  return `${currency}${Number(amount || 0).toLocaleString('en-IN')}`;
}
