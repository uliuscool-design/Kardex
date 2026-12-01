import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Hook unificado para escaneo de códigos de barras:
 * 1. Pistola láser USB/Bluetooth (keyboard wedge < 50 ms entre teclas + Enter)
 * 2. Cámara trasera del teléfono (html5-qrcode)
 * 3. Búsqueda manual por modelo, talla, color o código
 */
export function useBarcodeScanner({
  enabled = true,
  onScan,
  minLength = 4,
  maxIntervalMs = 50,
  cameraCooldownMs = 1300
} = {}) {
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [manualQuery, setManualQuery] = useState('');

  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const bufferRef = useRef('');
  const lastKeyTimeRef = useRef(0);
  const lastCameraScanRef = useRef({ code: '', time: 0 });

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const now = performance.now();

      if (e.key === 'Enter') {
        const code = bufferRef.current.trim();
        const elapsed = now - lastKeyTimeRef.current;
        bufferRef.current = '';
        lastKeyTimeRef.current = 0;

        if (code.length >= minLength && elapsed <= maxIntervalMs * 2) {
          e.preventDefault();
          onScanRef.current?.(code, 'laser');
        }
        return;
      }

      if (e.key.length === 1) {
        if (lastKeyTimeRef.current && now - lastKeyTimeRef.current > maxIntervalMs) {
          bufferRef.current = '';
        }
        bufferRef.current += e.key;
        lastKeyTimeRef.current = now;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, minLength, maxIntervalMs]);

  const openCamera = useCallback(() => setIsCameraOpen(true), []);
  const closeCamera = useCallback(() => setIsCameraOpen(false), []);

  const handleCameraDecode = useCallback(
    (decodedText) => {
      const code = (decodedText || '').trim();
      if (!code) return;

      const now = Date.now();
      if (
        lastCameraScanRef.current.code === code &&
        now - lastCameraScanRef.current.time < cameraCooldownMs
      ) {
        return;
      }

      lastCameraScanRef.current = { code, time: now };
      onScanRef.current?.(code, 'camera');
    },
    [cameraCooldownMs]
  );

  const triggerManualScan = useCallback((code) => {
    const clean = (code || '').trim();
    if (!clean) return;
    onScanRef.current?.(clean, 'manual');
  }, []);

  return {
    isCameraOpen,
    openCamera,
    closeCamera,
    handleCameraDecode,
    manualQuery,
    setManualQuery,
    triggerManualScan
  };
}
