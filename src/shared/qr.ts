// Screen to camera, the only channel between the two phones.
import QRCode from 'qrcode';
import QrScanner from 'qr-scanner';

export async function drawQr(canvas: HTMLCanvasElement, text: string): Promise<void> {
  const width = Math.min(380, Math.max(220, window.innerWidth - 48));
  await QRCode.toCanvas(canvas, text, { errorCorrectionLevel: 'M', margin: 3, width, color: { dark: '#000000', light: '#ffffff' } });
}

export interface Scan {
  stop(): void;
}

/** Start the rear camera and call onText once per distinct code until stopped. */
export async function startScan(video: HTMLVideoElement, onText: (text: string) => void): Promise<Scan> {
  let last = '';
  const scanner = new QrScanner(
    video,
    (result) => {
      if (result.data && result.data !== last) {
        last = result.data;
        onText(result.data);
      }
    },
    {
      preferredCamera: 'environment',
      maxScansPerSecond: 12,
      highlightCodeOutline: true,
      returnDetailedScanResult: true,
      // Scan the whole frame, not the default centre square: a phone held
      // close to the camera fills the view, and its code's edges would fall outside.
      calculateScanRegion: (v) => {
        const scale = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
        return { x: 0, y: 0, width: v.videoWidth, height: v.videoHeight, downScaledWidth: Math.round(v.videoWidth * scale), downScaledHeight: Math.round(v.videoHeight * scale) };
      },
    },
  );
  await scanner.start();
  return {
    stop() {
      scanner.stop();
      scanner.destroy();
    },
  };
}
