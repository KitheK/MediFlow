import encodeQR from 'qr';

export function joinAddress(origin: string, code: string) {
  return `${origin}/patient/join#${code}`;
}

export function qrPath(text: string) {
  const rows = encodeQR(text, 'raw', { ecc: 'medium', border: 1 });
  const parts: string[] = [];
  rows.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) parts.push(`M${x} ${y}h1v1h-1z`);
    });
  });
  return { size: rows.length, d: parts.join('') };
}
