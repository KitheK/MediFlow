export const canOpenPatients = (role: string) => ['nurse', 'doctor', 'admin'].includes(role);
export const canDeletePatients = (role: string) => role === 'admin';
export const canSeeFinances = (role: string) => ['manager', 'analyst', 'admin'].includes(role);
