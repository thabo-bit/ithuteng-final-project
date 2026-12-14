import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

registerSW({
  immediate: false,
  onNeedReload() {
    // Keep active user sessions uninterrupted; apply SW update on next natural launch
  },
  onNeedRefresh() {
    // Keep active user sessions uninterrupted; apply SW update on next natural launch
  },
});

createRoot(document.getElementById('root')!).render(<App />);
