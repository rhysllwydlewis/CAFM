'use client';

import { useEffect, useRef, useState } from 'react';

type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorClass = new (options: { formats: string[] }) => Detector;

/** Opens the camera and calls `onCode` once with the first QR code or barcode it reads. Not every browser can. */
export function useCamera(on: boolean, onCode: (code: string) => void) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'idle' | 'running' | 'unsupported' | 'denied'>('idle');
  useEffect(() => {
    if (!on) {
      setState('idle');
      return;
    }
    const Detector = (globalThis as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setState('unsupported');
      return;
    }
    let stop = false;
    let stream: MediaStream | undefined;
    const detector = new Detector({ formats: ['qr_code', 'code_128', 'ean_13'] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then(async (s) => {
        stream = s;
        if (stop || !video.current) return s.getTracks().forEach((t) => t.stop());
        video.current.srcObject = s;
        await video.current.play();
        setState('running');
        while (!stop) {
          const found = await detector.detect(video.current).catch(() => []);
          if (found[0]?.rawValue) return onCode(found[0].rawValue);
          await new Promise((r) => setTimeout(r, 300));
        }
      })
      .catch(() => setState('denied'));
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, onCode]);
  return { video, state };
}
