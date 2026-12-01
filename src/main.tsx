import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {registerFrontendSupabaseDiagnostic} from './utils/supabaseDiagnostics';
import {registerAuthSecurityAuditDiagnostic} from './utils/authSecurityAudit';

// Un onglet ouvert avant un déploiement peut encore référencer un ancien chunk Vite.
// On recharge une seule fois sur erreur de préchargement, afin de récupérer le nouvel index.
const CHUNK_RELOAD_KEY = 'lumareel:chunk-reload';
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    try {
      if (window.sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1') return;
      window.sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
      window.location.reload();
    } catch {
      window.location.reload();
    }
  });

  window.addEventListener(
    'load',
    () => {
      try {
        window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {
        // Le stockage peut être indisponible en navigation privée.
      }
    },
    { once: true }
  );
}

registerFrontendSupabaseDiagnostic();
registerAuthSecurityAuditDiagnostic();
createRoot(document.getElementById('root')!).render(<App />);
