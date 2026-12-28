import toast, { Toaster as HotToaster } from 'react-hot-toast';
import './overlays.css';

export function Toaster() {
  return (
    <HotToaster
      position="top-right"
      toastOptions={{
        className: 'mf-toast',
        error: { duration: 8000 },
      }}
    />
  );
}

export const notify = {
  success: (message: string) => toast.success(message),
  error: (message: string) => toast.error(message, { ariaProps: { role: 'alert', 'aria-live': 'assertive' } }),
  dismiss: () => toast.dismiss(),
};
