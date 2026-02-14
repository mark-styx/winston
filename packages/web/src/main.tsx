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
    navigator.serviceWorker.register('/sw.js').catch(() => {});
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
