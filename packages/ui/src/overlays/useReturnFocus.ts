import { useRef } from 'react';

export function useReturnFocus(open: boolean) {
  const opener = useRef<HTMLElement | null>(null);
  if (open && opener.current === null && document.activeElement instanceof HTMLElement) {
    opener.current = document.activeElement;
  }
  return (event: Event) => {
    event.preventDefault();
    opener.current?.focus();
    opener.current = null;
  };
}
