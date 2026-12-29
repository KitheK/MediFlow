import type { IconName } from 'ui/icons';

export interface PatientMenuItem {
  name: string;
  href: string;
  icon: IconName;
}

export const patientMenu: PatientMenuItem[] = [
  { name: 'Home', href: '/patient/home', icon: 'home' },
  { name: 'Visits', href: '/patient/appointments', icon: 'appointments' },
  { name: 'Decisions', href: '/patient/decisions', icon: 'careDecisions' },
  { name: 'Record', href: '/patient/record', icon: 'record' },
  { name: 'Details', href: '/patient/details', icon: 'person' },
];
