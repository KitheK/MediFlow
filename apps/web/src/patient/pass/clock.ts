import { loadOffset, saveOffset } from './store';

export function createClock() {
  let offset = 0;
  return {
    now: () => Date.now() + offset,
    async learn(serverDate: string | null) {
      const server = serverDate ? Date.parse(serverDate) : NaN;
      if (!Number.isFinite(server)) return;
      offset = server - Date.now();
      await saveOffset(offset).catch(() => undefined);
    },
    async restore() {
      offset = await loadOffset().catch(() => 0);
    },
  };
}

export type Clock = ReturnType<typeof createClock>;
