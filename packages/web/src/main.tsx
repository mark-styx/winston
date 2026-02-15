import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/main.css';
import { registerServiceWorker } from './sw-register';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

registerServiceWorker();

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
