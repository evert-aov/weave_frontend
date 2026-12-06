// Polyfills globales requeridos para dependencias CommonJS/Node en navegador
if (typeof window !== 'undefined') {
  (window as any).global = window;
  (window as any).process = (window as any).process || {
    env: { NODE_ENV: 'production', BASE_API_URL: '' },
  };
}

import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

const fonts = document.querySelector<HTMLLinkElement>('#weave-fonts');
if (fonts) fonts.media = 'all';

bootstrapApplication(App, appConfig)
  .catch((err) => {
    console.error(err);
    const root = document.querySelector('app-root');
    if (root) {
      const message = document.createElement('p');
      message.setAttribute('role', 'alert');
      message.textContent = 'No se pudo iniciar Weave. Comprueba tu conexión y recarga la página.';
      root.replaceChildren(message);
    }
  });
