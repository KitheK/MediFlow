import { useEffect, useRef, useState } from 'react';
import { decodeQR } from 'qr/decode.js';

export function CameraScanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setProblem('This browser has no camera. Type the code or use a hand scanner.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      } catch {
        setProblem('The camera could not be used. Type the code or use a hand scanner.');
        return;
      }
      if (stopped || !video.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play?.().catch(() => undefined);
      timer = setInterval(() => {
        const element = video.current;
        if (!element || !element.videoWidth) return;
        canvas.width = element.videoWidth;
        canvas.height = element.videoHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        context.drawImage(element, 0, 0);
        const frame = context.getImageData(0, 0, canvas.width, canvas.height);
        let code: string;
        try {
          code = decodeQR({ width: frame.width, height: frame.height, data: frame.data });
        } catch {
          return;
        }
        if (timer) clearInterval(timer);
        onCode(code);
      }, 300);
    };
    void start();
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onCode]);

  return (
    <div>
      <video ref={video} muted playsInline aria-label="Camera view" style={{ maxWidth: '100%' }} />
      {problem && <p role="status">{problem}</p>}
    </div>
  );
}
