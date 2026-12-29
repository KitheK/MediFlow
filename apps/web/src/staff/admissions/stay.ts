const DAY = 24 * 60 * 60 * 1000;

export function lengthOfStay(admittedAt: string, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - new Date(admittedAt).getTime()) / DAY));
  if (days < 1) return 'less than 1 day';
  return days === 1 ? '1 day' : `${days} days`;
}

export const dispositions = [
  { value: 'home', label: 'Went home' },
  { value: 'transfer', label: 'Transferred' },
  { value: 'rehabilitation', label: 'To rehabilitation' },
  { value: 'deceased', label: 'Died' },
  { value: 'left_against_advice', label: 'Left against advice' },
] as const;

export type Disposition = (typeof dispositions)[number]['value'];
