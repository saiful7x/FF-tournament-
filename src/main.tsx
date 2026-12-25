import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { initOtaUpdater } from './lib/otaUpdater';

registerSW({ immediate: true });
initOtaUpdater();

createRoot(document.getElementById('root')!).render(<App />);
