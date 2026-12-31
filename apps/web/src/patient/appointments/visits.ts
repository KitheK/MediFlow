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
  kind: 'hospital' | 'clinic';
}

export const placeName = ({ title, kind }: Hospital) => (title.toLowerCase().includes(kind) ? title : `${title} (${kind})`);

export const procedureOptions = [
  { value: 'day_surgery', label: 'Day surgery' },
  { value: 'mri_with_contrast', label: 'MRI scan with contrast' },
  { value: 'blood_test', label: 'Blood test' },
  { value: 'vaccination', label: 'Vaccination' },
  { value: 'other', label: 'Other' },
];

export const procedureLabel = (type: string) => procedureOptions.find((option) => option.value === type)?.label ?? 'Appointment';

export const isRequest = (visit: Visit) => visit.status === 'requested';
export const isBooked = (visit: Visit) => ['confirmed', 'moved', 'arrived'].includes(visit.status);
export const canCancel = (visit: Visit) => visit.status === 'requested' || visit.status === 'confirmed';
export const canMove = (visit: Visit) => visit.status === 'confirmed';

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
  `${new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
