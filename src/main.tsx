import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

function lockBrowserZoom(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  // Block Ctrl/Cmd + (+, -, =, 0) zoom shortcuts on PC & MacBook
  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '_', '0'].includes(e.key)) {
        e.preventDefault();
      }
    },
    { passive: false },
  );

  // Block Ctrl/Cmd + scroll wheel / trackpad pinch zoom
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    },
    { passive: false },
  );

  // Block Safari / iOS gesture pinch zoom
  const blockGesture = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', blockGesture, { passive: false });
  document.addEventListener('gesturechange', blockGesture, { passive: false });
  document.addEventListener('gestureend', blockGesture, { passive: false });

  // Block multi-touch pinch zoom on Android/iOS (never block 1-finger scrolling)
  let touchStartX = 0;
  let touchStartY = 0;
  let touchMoved = false;

  document.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchMoved = false;
      } else {
        touchMoved = true;
      }
    },
    { passive: true },
  );

  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) {
        e.preventDefault();
        return;
      }
      if (e.touches.length === 1) {
        const dx = Math.abs(e.touches[0].clientX - touchStartX);
        const dy = Math.abs(e.touches[0].clientY - touchStartY);
        if (dx > 8 || dy > 8) {
          touchMoved = true;
        }
      }
    },
    { passive: false },
  );

  // Block double-tap zoom only on stationary taps (never interrupt swipe scrolling)
  let lastTouchEnd = 0;
  document.addEventListener(
    'touchend',
    (e) => {
      if (touchMoved) return;
      const now = Date.now();
      const target = e.target as HTMLElement | null;
      const isInteractive = target?.closest('input, select, textarea, button, a, label');
      if (!isInteractive && now - lastTouchEnd <= 300) {
        e.preventDefault();
      }
      lastTouchEnd = now;
    },
    { passive: false },
  );
}

lockBrowserZoom();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
