// frontend/src/components/FallDetectionLive.jsx
import React, { useRef, useEffect, useState } from 'react';

const BACKEND = 'http://localhost:4000';

export default function FallDetectionLive() {
  const videoRef = useRef(null);
  const sendingRef = useRef(false);

  // running needs to be in a ref for interval
  const runningRef = useRef(false);
  const [running, setRunning] = useState(false);

  const [status, setStatus] = useState('Idle');
  const [lastResult, setLastResult] = useState(null);
  const intervalRef = useRef(null);

  useEffect(() => {
    return () => {
      try {
        if (intervalRef.current) clearInterval(intervalRef.current);
        if (videoRef.current?.srcObject) {
          videoRef.current.srcObject.getTracks().forEach(t => t.stop());
        }
      } catch {}
    };
  }, []);

  const startCamera = async () => {
    try {
      console.log('[UI] startCamera called');

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 },
        audio: false
      });

      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      setRunning(true);
      runningRef.current = true;

      setStatus('Camera active - Monitoring');

      intervalRef.current = setInterval(async () => {
        if (!runningRef.current) {
          console.log('[UI] skipping: runningRef is false');
          return;
        }
        if (sendingRef.current) return;

        sendingRef.current = true;

        try {
          const canvas = document.createElement('canvas');
          canvas.width = 320;
          canvas.height = 240;

          const ctx = canvas.getContext('2d');
          ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);

          const frame = canvas.toDataURL('image/jpeg', 0.65);
          console.log('[UI] sending frame length =', frame.length);

          const resp = await fetch(`${BACKEND}/api/fall-detection/detect-fall`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ frame, userId: 1 })
          });

          console.log('[UI] resp status=', resp.status);
          const json = await resp.json();
          console.log('[UI] received json=', json);

          setLastResult(json);

          if (json.fallDetected) {
            setStatus('FALL DETECTED');
          } else {
            setStatus('No fall detected');
          }
        } catch (e) {
          console.error('[UI] error sending', e);
          setStatus('Error sending frame');
        } finally {
          sendingRef.current = false;
        }
      }, 1000);

      console.log('[UI] camera started, interval id=', intervalRef.current);
    } catch (err) {
      console.error('[UI] camera start error', err);
      setStatus('Camera error');
    }
  };

  const stopCamera = () => {
    runningRef.current = false;
    setRunning(false);

    if (intervalRef.current) clearInterval(intervalRef.current);

    if (videoRef.current?.srcObject) {
      videoRef.current.srcObject.getTracks().forEach(t => t.stop());
      videoRef.current.srcObject = null;
    }

    setStatus('Stopped');
  };

  return (
    <div>
      <h2>Fall Detection Live</h2>

      <video
        ref={videoRef}
        width="640"
        height="480"
        style={{ border: '1px solid #ccc' }}
        muted
        playsInline
      />

      <div style={{ marginTop: 8 }}>
        {!running ? (
          <button onClick={startCamera}>Start Camera</button>
        ) : (
          <button onClick={stopCamera}>Stop Camera</button>
        )}
      </div>

      <div style={{ marginTop: 8 }}>
        <strong>Status:</strong> {status}
      </div>

      <div style={{ marginTop: 8 }}>
        <strong>Last Result:</strong>{' '}
        <pre>{lastResult ? JSON.stringify(lastResult, null, 2) : 'none'}</pre>
      </div>
    </div>
  );
}
