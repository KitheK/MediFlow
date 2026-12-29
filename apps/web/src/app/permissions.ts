export const canOpenPatients = (role: string) => ['nurse', 'doctor', 'admin'].includes(role);
export const canDeletePatients = (role: string) => role === 'admin';
export const canSeeFinances = (role: string) => ['manager', 'analyst', 'admin'].includes(role);
export const homeFor = (role: string) => (role === 'patient' ? '/patient/home' : '/staff/dashboard');
export const isSafeAddress = (address: unknown): address is string =>
  typeof address === 'string' && address.startsWith('/') && !address.startsWith('//');
