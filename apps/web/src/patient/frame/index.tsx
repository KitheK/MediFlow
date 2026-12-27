import { Outlet } from 'react-router-dom';

export default function PatientFrame() {
  return (
    <main className="p-4">
      <Outlet />
    </main>
  );
}
