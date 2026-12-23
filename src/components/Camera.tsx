import { useEffect, useRef, useState } from 'react';
import { Flashlight } from 'lucide-react';
import { cameraError, createVideoScanner, openCamera, setTorch, tuneForBarcodes, type BarcodeHit } from '../lib/scanner';
import { Button, cx, Note } from './ui';

/** Live camera. With onBarcode it scans continuously; with onPhoto it shows a shutter button. */
export function Camera({ onBarcode, onPhoto }: { onBarcode?: (hit: BarcodeHit) => void; onPhoto?: (b: Blob) => void }) {
  const video = useRef<HTMLVideoElement>(null), cb = useRef(onBarcode), [error, setError] = useState<string>(), [ready, setReady] = useState(false), [attempt, setAttempt] = useState(0), [live, setLive] = useState<MediaStream>(), [light, setLight] = useState<'on' | 'off'>();
  cb.current = onBarcode;
  const scanning = !!onBarcode;
  useEffect(() => {
    let stop = false, stream: MediaStream | undefined, timer: ReturnType<typeof setTimeout>;
    const scan = scanning ? createVideoScanner() : undefined;
    const tick = async () => {
      const v = video.current;
      if (stop || !v) return;
      if (v.videoWidth && !document.hidden) {
        try { const hit = await scan!.read(v); if (hit && !stop) { stop = true; navigator.vibrate?.(60); return cb.current?.(hit); } }
        catch { if (!stop) setError('The barcode reader could not start. Type the number below instead.'); return; }
      }
      if (!stop) timer = setTimeout(tick, 30);
    };
    (async () => {
      try {
        const s = await openCamera();
        if (stop) return s.getTracks().forEach((t) => t.stop());
        stream = s; setLive(s);
        // iOS ends the camera when the app goes to the background; start it again on return.
        s.getVideoTracks()[0].onended = () => { if (!stop) { setReady(false); setAttempt((n) => n + 1); } };
        video.current!.srcObject = s; await video.current!.play(); setReady(true);
        if (scanning) { void tick(); setLight((await tuneForBarcodes(s)) ? 'off' : undefined); }
      } catch (e) { if (!stop) setError(cameraError(e)); }
    })();
    return () => { stop = true; clearTimeout(timer); scan?.stop(); stream?.getTracks().forEach((t) => t.stop()); };
  }, [scanning, attempt]);
  const toggle = async () => { const on = light === 'off'; try { await setTorch(live!, on); setLight(on ? 'on' : 'off'); } catch { setLight(undefined); } };
  const shoot = () => { const v = video.current!, c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d')!.drawImage(v, 0, 0); c.toBlob((b) => b && onPhoto?.(b), 'image/jpeg', 0.95); };
  if (error) return <Note tone="warn" action={<Button onClick={() => { setError(undefined); setAttempt(attempt + 1); }}>Try again</Button>}>{error}</Note>;
  return (
    <div className="space-y-3">
      <div className="relative aspect-[4/3] overflow-hidden rounded-[14px] bg-[#16201b]">
        <video ref={video} playsInline muted autoPlay aria-label="Camera preview" className="size-full object-cover" />
        {scanning && <div aria-hidden className="absolute inset-x-[10%] inset-y-[28%] rounded-xl border-2 border-white/90 shadow-[0_0_0_100vmax_rgb(0_0_0/0.35)]" />}
        {light && <button type="button" aria-label="Light" aria-pressed={light === 'on'} onClick={toggle} className={cx('absolute right-3 bottom-3 grid size-11 place-items-center rounded-full', light === 'on' ? 'bg-white text-ink' : 'bg-black/50 text-white')}><Flashlight size={20} /></button>}
        {!ready && <p className="absolute inset-0 grid place-items-center text-sm text-white">Starting camera…</p>}
      </div>
      {scanning && <p className="text-center text-sm text-muted">Hold the barcode inside the frame, about 15–20 cm away. It opens by itself when it is read.</p>}
      {onPhoto && <Button variant="primary" className="w-full" disabled={!ready} onClick={shoot}>Take photo</Button>}
    </div>
  );
}
