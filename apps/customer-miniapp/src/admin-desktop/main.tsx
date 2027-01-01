import { createRoot } from 'react-dom/client';
import { windowsHost } from './core/host';
import { Store } from './core/store';
import { App } from './ui/App';
import './ui/styles.css';

/** DS Admin for Windows: the page inside DsAdmin.exe (apps/admin-windows). Without the exe (development only) sample data answers. */
async function start(): Promise<void> {
  const view = window.chrome?.webview;
  const host = view ? windowsHost(view) : import.meta.env.DEV ? (await import('./demo')).demoHost() : null;
  const root = createRoot(document.getElementById('root')!);
  if (!host) { root.render(<p>Bu sahifa DS Admin dasturi içida oçiladi.</p>); return; }
  const store = new Store(host);
  root.render(<App store={store} />);
  await store.start();
}
void start();
