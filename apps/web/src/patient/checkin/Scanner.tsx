import { useEffect, useRef } from 'react';

interface Detector {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}

const detectorClass = () => (globalThis as unknown as { BarcodeDetector?: new (options: object) => Detector }).BarcodeDetector;

export const canScan = () => Boolean(detectorClass() && navigator.mediaDevices?.getUserMedia);

export function Scanner({ onCode, onFail }: { onCode: (code: string) => void; onFail: () => void }) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let live = true;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const Detector = detectorClass();
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!live || !video.current || !Detector) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new Detector({ formats: ['qr_code'] });
        const look = async () => {
          if (!live || !video.current) return;
          const found = await detector.detect(video.current).catch(() => []);
          if (!live) return;
          if (found[0]?.rawValue) onCode(found[0].rawValue);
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
