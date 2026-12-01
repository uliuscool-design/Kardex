import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, X } from 'lucide-react';

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.QR_CODE
];

export default function CameraScannerModal({ isOpen, onClose, onDecode }) {
  const [error, setError] = useState('');
  const scannerRef = useRef(null);
  const onDecodeRef = useRef(onDecode);
  onDecodeRef.current = onDecode;

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const elementId = 'html5-qrcode-reader';
    const html5QrCode = new Html5Qrcode(elementId, {
      formatsToSupport: SUPPORTED_FORMATS,
      verbose: false
    });
    scannerRef.current = html5QrCode;
    setError('');

    html5QrCode
      .start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 250, height: 150 },
          aspectRatio: 1.5
        },
        (decodedText) => {
          if (!cancelled) {
            onDecodeRef.current?.(decodedText);
          }
        },
        () => {}
      )
      .catch((err) => {
        if (!cancelled) {
          setError(
            err?.message ||
              'No se pudo acceder a la cámara trasera. Verifica los permisos o usa HTTPS/localhost.'
          );
        }
      });

    return () => {
      cancelled = true;
      if (scannerRef.current) {
        scannerRef.current
          .stop()
          .then(() => scannerRef.current?.clear())
          .catch(() => {});
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-3 backdrop-blur-sm sm:items-center">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-slate-900 text-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-emerald-400" />
            <span className="text-sm font-bold">Escáner de Cámara</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Cerrar cámara"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4">
          <div
            id="html5-qrcode-reader"
            className="overflow-hidden rounded-xl bg-black"
          />
          {error ? (
            <p className="mt-3 rounded-xl bg-rose-500/20 p-3 text-xs text-rose-200">
              {error}
            </p>
          ) : (
            <p className="mt-3 text-center text-xs text-slate-400">
              Apunta al código EAN-13, Code128 o QR de la caja o etiqueta.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
