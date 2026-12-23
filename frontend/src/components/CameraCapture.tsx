import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, SwitchCamera, X } from 'lucide-react';

interface CameraCaptureProps {
  onCapture: (file: File, previewUrl: string) => void;
  onClose: () => void;
  retakeLabel?: string;
}

export const CameraCapture: React.FC<CameraCaptureProps> = ({
  onCapture,
  onClose,
  retakeLabel,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);

  useEffect(() => {
    let cancelled = false;
    const startCamera = async () => {
      setError(null);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera API is not supported in this browser. Use gallery or PDF upload instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? `Unable to access camera: ${err.message}`
            : 'Camera permission was denied.'
        );
      }
    };

    if (!capturedUrl) {
      startCamera();
    }

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [facingMode, capturedUrl]);

  const handleSnap = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `capture-${Date.now()}.jpg`, { type: 'image/jpeg' });
        const url = URL.createObjectURL(blob);
        setCapturedFile(file);
        setCapturedUrl(url);
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
      },
      'image/jpeg',
      0.92
    );
  };

  const handleRetake = () => {
    if (capturedUrl) URL.revokeObjectURL(capturedUrl);
    setCapturedUrl(null);
    setCapturedFile(null);
  };

  const handleUsePhoto = () => {
    if (capturedFile && capturedUrl) {
      onCapture(capturedFile, capturedUrl);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/80 p-4">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-ink-200 px-5 py-3.5">
          <div>
            <h3 className="text-base font-semibold text-ink-900">
              {retakeLabel ? `Retake ${retakeLabel}` : 'Capture Handwritten Answer Page'}
            </h3>
            <p className="text-xs text-ink-500">
              Align the full sheet flat under bright lighting for better OCR accuracy.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 hover:text-ink-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative bg-ink-950">
          {error ? (
            <div className="flex h-80 items-center justify-center p-6 text-center text-sm text-red-200">
              {error}
            </div>
          ) : capturedUrl ? (
            <img
              src={capturedUrl}
              alt="Captured answer page preview"
              className="mx-auto max-h-[60vh] w-full object-contain"
            />
          ) : (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="mx-auto max-h-[60vh] w-full object-contain"
            />
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-ink-200 bg-ink-50 px-5 py-4">
          {capturedUrl ? (
            <>
              <button type="button" onClick={handleRetake} className="btn-secondary">
                <RefreshCw className="h-4 w-4" /> Retake
              </button>
              <button type="button" onClick={handleUsePhoto} className="btn-primary">
                Use This Page
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() =>
                  setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                }
                className="btn-secondary"
              >
                <SwitchCamera className="h-4 w-4" /> Flip Camera
              </button>
              <button
                type="button"
                onClick={handleSnap}
                disabled={Boolean(error)}
                className="btn-primary"
              >
                <Camera className="h-4 w-4" /> Capture Page
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
