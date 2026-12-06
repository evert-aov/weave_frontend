export type SlideThemeId = 'modern' | 'slate' | 'academic' | 'warm';
export type SlideElementKind = 'text' | 'rect' | 'ellipse' | 'image';

export interface SlideElement {
  id: string;
  kind: SlideElementKind;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  fontSize?: number;
  bold?: boolean;
  color?: string;
  fill?: string;
  stroke?: string;
  align?: 'left' | 'center' | 'right';
  src?: string;
}

export interface SlidePage {
  id: string;
  background?: string;
  elements: SlideElement[];
}

export interface WeaveSlideDeck {
  format: 'weave-slides';
  version: number;
  theme: SlideThemeId;
  slides: SlidePage[];
}

export interface SlideThemePalette {
  id: SlideThemeId;
  label: string;
  background: string;
  titleColor: string;
  bodyColor: string;
  accentColor: string;
  shapeFill: string;
}

export const SLIDE_THEMES: Record<SlideThemeId, SlideThemePalette> = {
  modern: {
    id: 'modern',
    label: 'Moderno',
    background: '#ffffff',
    titleColor: '#0f172a',
    bodyColor: '#334155',
    accentColor: '#2563eb',
    shapeFill: '#dbeafe',
  },
  slate: {
    id: 'slate',
    label: 'Pizarra Oscura',
    background: '#0f172a',
    titleColor: '#f8fafc',
    bodyColor: '#cbd5e1',
    accentColor: '#38bdf8',
    shapeFill: '#1e293b',
  },
  academic: {
    id: 'academic',
    label: 'Académico',
    background: '#fafaf9',
    titleColor: '#1c1917',
    bodyColor: '#44403c',
    accentColor: '#1e4b9e',
    shapeFill: '#e7e5e4',
  },
  warm: {
    id: 'warm',
    label: 'Cálido',
    background: '#fffbeb',
    titleColor: '#451a03',
    bodyColor: '#78350f',
    accentColor: '#d97706',
    shapeFill: '#fef3c7',
  },
};

export function createDefaultSlideDeck(title?: string): WeaveSlideDeck {
  return {
    format: 'weave-slides',
    version: 1,
    theme: 'modern',
    slides: [
      {
        id: 'slide-1',
        background: SLIDE_THEMES.modern.background,
        elements: [
          {
            id: 'el-1',
            kind: 'text',
            x: 80,
            y: 160,
            width: 800,
            height: 90,
            text: title || 'Nueva Presentación',
            fontSize: 40,
            bold: true,
            color: SLIDE_THEMES.modern.titleColor,
            align: 'center',
          },
          {
            id: 'el-2',
            kind: 'text',
            x: 140,
            y: 265,
            width: 680,
            height: 60,
            text: 'Haz doble clic para editar el subtítulo',
            fontSize: 20,
            bold: false,
            color: SLIDE_THEMES.modern.bodyColor,
            align: 'center',
          },
        ],
      },
    ],
  };
}
