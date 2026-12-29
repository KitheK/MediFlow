export const stepSeconds = 30;
const proofBytes = 16;
const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array) {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

export const stepOf = (milliseconds: number) => Math.floor(milliseconds / 1000 / stepSeconds);

export const importSecret = (bytes: Uint8Array) =>
  crypto.subtle.importKey('raw', bytes as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);

export async function makeCode(label: string, key: CryptoKey, milliseconds: number) {
  const head = `MFP1.${label}.${stepOf(milliseconds)}`;
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(head)));
  return `${head}.${toBase64Url(signature.slice(0, proofBytes))}`;
}
