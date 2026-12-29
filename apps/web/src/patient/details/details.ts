export interface MyDetails {
  version: number;
  first_name: string;
  last_name: string;
  birth_date: string;
  sex: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  insurance_provider: string | null;
  insurance_number: string | null;
}

export const toValue = (text: string) => (text.trim() === '' ? null : text.trim());

export const changedOnly = <T extends object>(before: T, after: Partial<Record<keyof T, string | boolean | null>>) =>
  Object.fromEntries(
    Object.entries(after).filter(([key, value]) => (before as Record<string, unknown>)[key] !== value),
  );

export const birthDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export const refusal = (error: unknown) =>
  (error as { message?: string } | undefined)?.message ?? 'That could not be saved. Please try again.';

export interface MyContact {
  id: string;
  version: number;
  name: string;
  relationship: string;
  phone: string | null;
  email: string | null;
  emergency: boolean;
}
