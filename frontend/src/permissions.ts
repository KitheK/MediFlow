// What the web app offers each role. The server enforces the same rules in
// backend/app/core/permissions.py; this only keeps closed doors out of sight.
export const canOpenPatients = (role: string) => ['nurse', 'doctor', 'admin'].includes(role);
export const canDeletePatients = (role: string) => role === 'admin';
export const canSeeFinances = (role: string) => ['manager', 'analyst', 'admin'].includes(role);
