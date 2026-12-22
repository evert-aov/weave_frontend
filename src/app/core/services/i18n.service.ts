import { Injectable, signal } from '@angular/core';
import { EN_TRANSLATIONS } from '../i18n/translations.en';
import { ES_TRANSLATIONS } from '../i18n/translations.es';

export type Language = 'es' | 'en';

const TRANSLATIONS: Record<Language, Record<string, string>> = {
  es: ES_TRANSLATIONS,
  en: EN_TRANSLATIONS,
};

/**
 * Servicio de Internacionalización (i18n).
 * Permite alternar de forma reactiva entre Español e Inglés sin recargar la aplicación.
 */
@Injectable({
  providedIn: 'root',
})
export class I18nService {
  private readonly defaultLang: Language = this.readLanguage();

  readonly currentLang = signal<Language>(this.defaultLang);

  /**
   * Obtiene la traducción para una clave dada, con soporte opcional para interpolación de parámetros.
   */
  t(key: string, params?: Record<string, string | number>): string {
    const lang: Language = this.currentLang();
    const table = TRANSLATIONS[lang] || TRANSLATIONS.es;
    let text = table[key] ?? TRANSLATIONS.es[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return text;
  }

  /**
   * Traduce una clave con fallback opcional y/o parámetros de interpolación.
   */
  tf(key: string, paramsOrFallback?: Record<string, string | number> | string, fallback?: string): string {
    if (typeof paramsOrFallback === 'string') {
      const translated = this.t(key);
      return translated !== key ? translated : paramsOrFallback;
    }
    const translated = this.t(key, paramsOrFallback);
    return translated !== key || !fallback ? translated : fallback;
  }

  /**
   * Devuelve la cadena correspondiente al idioma activo cuando aún no existe clave en diccionario.
   */
  pick(es: string, en: string): string {
    return this.currentLang() === 'es' ? es : en;
  }

  /**
   * Cambia el idioma activo y guarda la preferencia en localStorage.
   */
  setLanguage(lang: Language): void {
    this.currentLang.set(lang);
    try {
      localStorage.setItem('weave_lang', lang);
    } catch {
      // La interfaz sigue funcionando si el almacenamiento local está deshabilitado.
    }
  }

  /**
   * Alterna entre Español e Inglés.
   */
  toggleLanguage(): void {
    const nextLang = this.currentLang() === 'es' ? 'en' : 'es';
    this.setLanguage(nextLang);
  }

  private readLanguage(): Language {
    try {
      return localStorage.getItem('weave_lang') === 'en' ? 'en' : 'es';
    } catch {
      return 'es';
    }
  }
}
