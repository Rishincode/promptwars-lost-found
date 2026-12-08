import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app.js';
import './styles.css';

const root = document.getElementById('root');
const Admin = lazy(() => import('./admin.js'));

if (!root) {
  throw new Error('Could not find the application root');
}

createRoot(root).render(
  <StrictMode>
    {/^\/admin\/?$/.test(window.location.pathname) ? (
      <Suspense fallback={<p role="status">Loading admin page…</p>}>
        <Admin />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
