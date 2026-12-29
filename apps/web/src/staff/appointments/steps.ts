export type Appointment = {
  id: string;
  version: number;
  patient_id: string;
  procedure_type: string;
  status: 'requested' | 'confirmed' | 'moved' | 'arrived' | 'completed' | 'cancelled';
  starts_at: string;
  proposed_starts_at: string | null;
  how_to_prepare: string | null;
  decline_reason: string | null;
};

export const procedureWords: Record<string, string> = {
  day_surgery: 'Day surgery',
  mri_with_contrast: 'MRI with contrast',
  blood_test: 'Blood test',
  vaccination: 'Vaccination',
  other: 'Other',
};

export const statusWords: Record<Appointment['status'], string> = {
  requested: 'Requested',
  confirmed: 'Confirmed',
  moved: 'Move asked',
  arrived: 'Arrived',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const statusKinds: Record<Appointment['status'], 'done' | 'waiting' | 'attention'> = {
  requested: 'waiting',
  confirmed: 'done',
  moved: 'attention',
  arrived: 'done',
  completed: 'done',
  cancelled: 'attention',
};

export const nextStep = (status: Appointment['status']) =>
  status === 'confirmed' ? 'arrived' : status === 'moved' ? 'confirm-move' : status === 'arrived' ? 'complete' : null;

export const stepLabel = { arrived: 'Mark arrived', 'confirm-move': 'Confirm move', complete: 'Mark completed' } as const;

export const when = (iso: string) => new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
