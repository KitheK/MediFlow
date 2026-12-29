export const canEditBeds = (role: string) => role === 'manager' || role === 'admin';

export const equipmentStatuses = [
  { value: 'available', label: 'Available' },
  { value: 'in_use', label: 'In use' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'retired', label: 'Retired' },
];

export const bedCounts = (beds: { status: string }[]) => ({
  total: beds.length,
  available: beds.filter((b) => b.status === 'available').length,
  occupied: beds.filter((b) => b.status === 'occupied').length,
  maintenance: beds.filter((b) => b.status === 'maintenance').length,
});
