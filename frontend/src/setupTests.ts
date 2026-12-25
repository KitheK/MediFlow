import '@testing-library/jest-dom';

// Browser features that the test browser (jsdom) lacks: the charts measure and
// watch their own size, and the pop-up messages ask about reduced motion.
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
global.DOMRect = class {
  constructor(public x = 0, public y = 0, public width = 0, public height = 0) {}
} as unknown as typeof DOMRect;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
})) as unknown as typeof window.matchMedia;
