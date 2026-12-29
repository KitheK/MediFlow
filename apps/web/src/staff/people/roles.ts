export const jobs = [
  { value: 'doctor', label: 'Doctor' },
  { value: 'nurse', label: 'Nurse' },
  { value: 'technician', label: 'Technician' },
  { value: 'administrator', label: 'Administrator' },
  { value: 'support', label: 'Support' },
] as const;

export const departmentTypes = [
  'emergency', 'surgery', 'cardiology', 'neurology', 'oncology', 'pediatrics', 'icu', 'general',
].map((value) => ({ value, label: value === 'icu' ? 'ICU' : value[0].toUpperCase() + value.slice(1) }));

export type Job = (typeof jobs)[number]['value'];

export const jobLabel = (job: string) => jobs.find((j) => j.value === job)?.label ?? job;

export const canEditPeople = (role: string) => role === 'manager' || role === 'admin';

export const filterByJob = <T extends { role: string }>(members: T[], job: string) =>
  job === '' ? members : members.filter((member) => member.role === job);
