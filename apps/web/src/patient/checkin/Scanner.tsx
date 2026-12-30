import { useEffect, useRef } from 'react';
import { decodeQR } from 'qr/decode.js';

interface Detector {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}

const detectorClass = () => (globalThis as unknown as { BarcodeDetector?: new (options: object) => Detector }).BarcodeDetector;

export const canScan = () => Boolean(navigator.mediaDevices?.getUserMedia);

export function Scanner({ onCode, onFail }: { onCode: (code: string) => void; onFail: () => void }) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let live = true;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const Detector = detectorClass();
    const canvas = document.createElement('canvas');
    const decodeFrame = (element: HTMLVideoElement): string | null => {
      if (!element.videoWidth) return null;
      canvas.width = element.videoWidth;
      canvas.height = element.videoHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(element, 0, 0);
      const frame = context.getImageData(0, 0, canvas.width, canvas.height);
      try {
        return decodeQR({ width: frame.width, height: frame.height, data: frame.data });
      } catch {
        return null;
      }
    };
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!live || !video.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
        const look = async () => {
          if (!live || !video.current) return;
          const found = detector ? (await detector.detect(video.current).catch(() => []))[0]?.rawValue : decodeFrame(video.current);
          if (!live) return;
          if (found) onCode(found);
          else timer = setTimeout(look, 300);
        };
        look();
      } catch {
        if (live) onFail();
      }
    }
    start();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onCode, onFail]);

  return <video ref={video} className="mf-checkin-video" muted playsInline aria-label="Camera view for scanning the clinic code" />;
}
