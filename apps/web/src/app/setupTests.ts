import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

configure({ asyncUtilTimeout: 5000 });

Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.DOMRect = class {
  constructor(public x = 0, public y = 0, public width = 0, public height = 0) {}
} as unknown as typeof DOMRect;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
})) as unknown as typeof window.matchMedia;
