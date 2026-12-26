import { Injectable } from '@angular/core';

interface FontFaceSource {
  weight: string;
  style: string;
  url: string;
}

const SELF_HOSTED_FONTS: Record<string, FontFaceSource[]> = {
  'Noto Sans': [
    { weight: '400', style: 'normal', url: '/fonts/doc/noto-sans-normal.ttf' },
    { weight: '700', style: 'normal', url: '/fonts/doc/noto-sans-bold.ttf' },
    { weight: '400', style: 'italic', url: '/fonts/doc/noto-sans-italic.ttf' },
    { weight: '700', style: 'italic', url: '/fonts/doc/noto-sans-bolditalic.ttf' },
  ],
  'Liberation Sans': [
    { weight: '400', style: 'normal', url: '/fonts/pdf/liberation-sans-normal.ttf' },
    { weight: '700', style: 'normal', url: '/fonts/pdf/liberation-sans-bold.ttf' },
    { weight: '400', style: 'italic', url: '/fonts/pdf/liberation-sans-italic.ttf' },
    { weight: '700', style: 'italic', url: '/fonts/pdf/liberation-sans-bolditalic.ttf' },
  ],
  'Liberation Serif': [
    { weight: '400', style: 'normal', url: '/fonts/pdf/liberation-serif-normal.ttf' },
    { weight: '700', style: 'normal', url: '/fonts/pdf/liberation-serif-bold.ttf' },
    { weight: '400', style: 'italic', url: '/fonts/pdf/liberation-serif-italic.ttf' },
    { weight: '700', style: 'italic', url: '/fonts/pdf/liberation-serif-bolditalic.ttf' },
  ],
  'JetBrains Mono': [
    { weight: '400', style: 'normal', url: '/fonts/pdf/jetbrains-mono-normal.ttf' },
    { weight: '700', style: 'normal', url: '/fonts/pdf/jetbrains-mono-bold.ttf' },
    { weight: '400', style: 'italic', url: '/fonts/pdf/jetbrains-mono-italic.ttf' },
    { weight: '700', style: 'italic', url: '/fonts/pdf/jetbrains-mono-bolditalic.ttf' },
  ],
};

/**
 * Carga diferida (bajo demanda) de fuentes libres OFL auto-hospedadas en `public/fonts/`.
 * Respeta las fuentes instaladas del sistema del usuario (al estar primeras en el stack CSS)
 * y garantiza un fallback nítido, offline y 100% legal en Linux, Android, iOS y Tauri.
 */
@Injectable({ providedIn: 'root' })
export class DocumentFontLoaderService {
  private readonly loadedFamilies = new Set<string>();
  private readonly pendingLoads = new Map<string, Promise<void>>();

  /**
   * Detecta qué familias OFL auto-hospedadas están referenciadas en una pila CSS
   * (ej. `"Segoe UI", "Noto Sans", sans-serif`) y las carga bajo demanda.
   */
  async ensureFontStackLoaded(cssFontFamily: string | undefined | null): Promise<boolean> {
    if (!cssFontFamily || typeof window === 'undefined' || typeof FontFace === 'undefined' || !document.fonts) {
      return false;
    }
    const lower = cssFontFamily.toLowerCase();
    const targets: string[] = [];
    for (const family of Object.keys(SELF_HOSTED_FONTS)) {
      if (lower.includes(family.toLowerCase())) {
        targets.push(family);
      }
    }
    if (!targets.length) return false;

    let loadedAnyNew = false;
    await Promise.all(
      targets.map(async (family) => {
        if (this.loadedFamilies.has(family)) return;
        loadedAnyNew = true;
        await this.loadFamily(family);
      }),
    );
    return loadedAnyNew;
  }

  private loadFamily(family: string): Promise<void> {
    const existing = this.pendingLoads.get(family);
    if (existing) return existing;

    const sources = SELF_HOSTED_FONTS[family];
    if (!sources) return Promise.resolve();

    const task = Promise.all(
      sources.map(async (src) => {
        try {
          const face = new FontFace(family, `url(${src.url})`, {
            weight: src.weight,
            style: src.style,
            display: 'swap',
          });
          const loaded = await face.load();
          document.fonts.add(loaded);
        } catch {
          // Si el navegador bloquea o falta el archivo, el fallback del sistema sigue operando.
        }
      }),
    )
      .then(() => {
        this.loadedFamilies.add(family);
      })
      .finally(() => {
        this.pendingLoads.delete(family);
      });

    this.pendingLoads.set(family, task);
    return task;
  }
}
