// Aforia · Demo: prepara cada pantalla (panel o celular) antes de que cargue la app.
// Guarda todo en este navegador con una "nube" simulada; nada sale a internet.
(() => {
  // 1) Almacenamiento: si el navegador no deja usar localStorage, se usa una memoria compartida por la demo.
  let ok = true;
  try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); sessionStorage.setItem('__t', '1'); sessionStorage.removeItem('__t'); } catch { ok = false; }
  if (!ok) {
    const top = (() => { try { return window.parent.__demoMem ? window.parent : window; } catch { return window; } })();
    const mem = top.__demoMem ||= { local: new Map(), session: new Map() };
    const hacer = (m, avisar) => ({
      getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => { m.set(k, String(v)); avisar && avisar(k); },
      removeItem: k => { m.delete(k); avisar && avisar(k); }, clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length() { return m.size; },
    });
    const avisar = k => { for (const f of [top, ...Array.from(top.frames)]) if (f !== window) try { f.dispatchEvent(new StorageEvent('storage', { key: k })); } catch {} };
    Object.defineProperty(window, 'localStorage', { configurable: true, value: hacer(mem.local, avisar) });
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: hacer(mem.session) });
  }
  // 2) La sesión del dueño de la demo sobrevive a cerrar la pestaña.
  try { if (!sessionStorage.getItem('MOCK_USER') && localStorage.getItem('DEMO_USER')) sessionStorage.setItem('MOCK_USER', localStorage.getItem('DEMO_USER')); } catch {}
  // 3) La vista no permite ventanas de confirmación: en la demo se aceptan solas.
  window.confirm = () => true; window.alert = m => console.log('Aviso:', m); window.prompt = () => null;
  // 4) La demo no trabaja sin conexión: no se instala el modo offline (su archivo no viene en la demo).
  try { if (navigator.serviceWorker) Object.defineProperty(navigator.serviceWorker, 'register', { configurable: true, value: () => new Promise(() => {}) }); } catch {}
  // 5) Configuración de nube simulada.
  window.SMR_CONFIG = { supabaseUrl: 'https://demo.aforia', supabaseKey: 'demo' };
})();
