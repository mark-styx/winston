import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/main.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Register service worker for PWA support
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        // Notify if a new SW is already waiting (e.g. from a previous page load)
        if (registration.waiting) {
          window.dispatchEvent(new CustomEvent('sw-update-waiting'));
        }

        // Listen for new service workers that finish installing
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              // A new SW is waiting — notify the app to show an update prompt
              window.dispatchEvent(new CustomEvent('sw-update-waiting'));
            }
          });
        });
      })
      .catch(() => {});
  });
}

// Unlock AudioContext on first touch (iOS requires user gesture)
document.addEventListener(
  'touchstart',
  function unlock() {
    const ctx = new AudioContext();
    ctx.resume().then(() => ctx.close());
    document.removeEventListener('touchstart', unlock);
  },
  { once: true },
);
