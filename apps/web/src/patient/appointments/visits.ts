export interface Visit {
  id: string;
  version: number;
  hospital_id: string;
  procedure_type: string;
  status: 'requested' | 'confirmed' | 'moved' | 'arrived' | 'completed' | 'cancelled';
  starts_at: string;
  proposed_starts_at: string | null;
  how_to_prepare: string | null;
  decline_reason: string | null;
}

export interface Hospital {
  id: string;
  title: string;
}

export const procedureOptions = [
  { value: 'day_surgery', label: 'Day surgery' },
  { value: 'mri_with_contrast', label: 'MRI scan with contrast' },
  { value: 'blood_test', label: 'Blood test' },
  { value: 'vaccination', label: 'Vaccination' },
  { value: 'other', label: 'Other' },
];

export const procedureLabel = (type: string) => procedureOptions.find((option) => option.value === type)?.label ?? 'Appointment';

export const isRequest = (visit: Visit) => visit.status === 'requested' || visit.status === 'moved';
export const isBooked = (visit: Visit) => visit.status === 'confirmed' || visit.status === 'arrived';
export const canCancel = (visit: Visit) => visit.status === 'requested' || visit.status === 'confirmed';
export const canMove = (visit: Visit) => visit.status === 'confirmed';

export const requestNote = (visit: Visit) =>
  visit.status === 'moved' ? 'You asked to move this visit. The old time stays until the hospital confirms.' : 'This is a request. It is not booked until the hospital confirms it.';

export const usualHospital = (visits: Visit[], hospitals: Hospital[]) => {
  const latest = visits.find((visit) => visit.status !== 'cancelled') ?? visits[0];
  const usual = hospitals.length === 1 ? hospitals[0] : hospitals.find((one) => one.id === latest?.hospital_id);
  return usual?.id ?? '';
};

export const toUtc = (local: string) => {
  const time = new Date(local);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
};

export const dayAndTime = (iso: string) =>
  `${new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
