import type { IconName } from 'ui/icons';
import { canOpenPatients } from './permissions';

export interface MenuItem {
  name: string;
  href: string;
  icon: IconName;
  allowed?: (role: string) => boolean;
}

export interface MenuGroup {
  name: string;
  items: MenuItem[];
}

export const menuGroups: MenuGroup[] = [
  {
    name: 'Care',
    items: [
      { name: 'Dashboard', href: '/staff/dashboard', icon: 'dashboard' },
      { name: 'Patients', href: '/staff/patients', icon: 'patients', allowed: canOpenPatients },
      { name: 'Appointments', href: '/staff/appointments', icon: 'appointments', allowed: canOpenPatients },
    ],
  },
  {
    name: 'Hospital',
    items: [
      { name: 'Staff', href: '/staff/people', icon: 'staff' },
      { name: 'Beds and equipment', href: '/staff/beds', icon: 'beds' },
    ],
  },
  { name: 'Insight', items: [{ name: 'Analytics', href: '/staff/analytics', icon: 'analytics' }] },
];

export const settingsItem: MenuItem = { name: 'Settings', href: '/staff/settings', icon: 'settings' };

export const menuFor = (role: string): MenuGroup[] =>
  menuGroups
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.allowed || item.allowed(role)) }))
    .filter((group) => group.items.length > 0);

export const oldAddresses: Record<string, string> = {
  '/dashboard': '/staff/dashboard',
  '/patients': '/staff/patients',
  '/appointments': '/staff/appointments',
  '/doctors': '/staff/people',
  '/analytics': '/staff/analytics',
  '/resources': '/staff/beds',
  '/settings': '/staff/settings',
};
