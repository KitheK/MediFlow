export interface HomeTreatment {
  id: string;
  status: string;
  summary: string;
  answers: { by: string }[];
}

export interface HomeAppointment {
  id: string;
  status: string;
  starts_at: string;
  procedure_type: string;
}

export const waitingTreatments = <T extends HomeTreatment>(treatments: T[]): T[] =>
  treatments.filter(
    ({ status, answers }) => status === 'proposed' || (status === 'question' && answers.at(-1)?.by === 'doctor'),
  );

export const nextAppointment = <T extends HomeAppointment>(appointments: T[], now: Date): T | undefined =>
  appointments
    .filter((appointment) => appointment.status !== 'cancelled' && appointment.status !== 'completed')
    .filter((appointment) => new Date(appointment.starts_at).getTime() >= now.getTime())
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())[0];

const procedureNames: Record<string, string> = {
  day_surgery: 'Day surgery',
  mri_with_contrast: 'MRI scan with contrast',
  blood_test: 'Blood test',
  vaccination: 'Vaccination',
  other: 'Appointment',
};

export const procedureName = (type: string) => procedureNames[type] ?? 'Appointment';

export const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export const statusNote = (status: string) =>
  status === 'requested' ? 'Waiting for the hospital to confirm.' : status === 'moved' ? 'You asked to move this visit. Waiting for the hospital to confirm.' : '';
