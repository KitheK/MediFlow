import { openDB } from 'idb';

export interface StoredPass {
  owner: string;
  passId: string;
  appointmentId: string;
  label: string;
  key: CryptoKey;
}

const open = async () =>
  openDB('mediflow-pass', 1, {
    upgrade(db) {
      db.createObjectStore('pass');
      db.createObjectStore('clock');
    },
  });

export async function savePass(pass: StoredPass) {
  await (await open()).put('pass', pass, 'current');
}

export async function loadPass(): Promise<StoredPass | null> {
  const found = await open().then((db) => db.get('pass', 'current')).catch(() => undefined);
  return (found as StoredPass | undefined) ?? null;
}

export async function forgetPass() {
  await open().then((db) => db.delete('pass', 'current')).catch(() => undefined);
}

export async function saveOffset(offset: number) {
  await (await open()).put('clock', offset, 'offset');
}

export async function loadOffset() {
  return ((await (await open()).get('clock', 'offset')) as number | undefined) ?? 0;
}
