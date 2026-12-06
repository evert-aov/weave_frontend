import { Note } from '../../core/models/note.model';
import {
  SLIDE_THEMES,
  SlidePage,
  SlideThemeId,
  WeaveSlideDeck,
} from './slide-deck.model';
import { normalizeSheetsFromDocData } from '../../shared/utils/live-sheet-embed';

function stripTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-6]|tr|div)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function makeContentSlide(
  id: string,
  heading: string,
  bullets: string[],
  theme: SlideThemeId,
): SlidePage {
  const palette = SLIDE_THEMES[theme];
  const body = bullets
    .filter((b) => b.trim())
    .slice(0, 7)
    .map((b) => `• ${b.trim()}`)
    .join('\n');

  return {
    id,
    background: palette.background,
    elements: [
      {
        id: `${id}-accent`,
        kind: 'rect',
        x: 60,
        y: 52,
        width: 54,
        height: 6,
        fill: palette.accentColor,
      },
      {
        id: `${id}-title`,
        kind: 'text',
        x: 60,
        y: 70,
        width: 840,
        height: 60,
        text: heading.slice(0, 120),
        fontSize: 28,
        bold: true,
        color: palette.titleColor,
        align: 'left',
      },
      {
        id: `${id}-body`,
        kind: 'text',
        x: 60,
        y: 145,
        width: 840,
        height: 330,
        text: body || 'Sin detalles adicionales.',
        fontSize: 18,
        bold: false,
        color: palette.bodyColor,
        align: 'left',
      },
    ],
  };
}

function sectionsFromHtml(html: string): Array<{ heading: string; lines: string[] }> {
  const sections: Array<{ heading: string; lines: string[] }> = [];
  const tokens = html
    .replace(/<(h[1-3])[^>]*>([\s\S]*?)<\/\1>/gi, '\n@@H@@$2\n')
    .split('\n');

  let current: { heading: string; lines: string[] } | null = null;
  for (const raw of tokens) {
    if (raw.startsWith('@@H@@')) {
      if (current) sections.push(current);
      const heading = stripTags(raw.slice(5));
      current = { heading: heading || 'Sección', lines: [] };
    } else {
      const clean = stripTags(raw);
      if (!clean) continue;
      if (!current) current = { heading: 'Resumen', lines: [] };
      for (const line of clean.split('\n')) {
        if (line.trim()) current.lines.push(line.trim());
      }
    }
  }
  if (current) sections.push(current);
  return sections;
}

export function generateDeckFromNote(
  sourceNote: Note,
  theme: SlideThemeId = 'modern',
): WeaveSlideDeck {
  const palette = SLIDE_THEMES[theme];
  const slides: SlidePage[] = [
    {
      id: 'slide-cover',
      background: palette.background,
      elements: [
        {
          id: 'cover-bar',
          kind: 'rect',
          x: 120,
          y: 145,
          width: 720,
          height: 5,
          fill: palette.accentColor,
        },
        {
          id: 'cover-title',
          kind: 'text',
          x: 80,
          y: 175,
          width: 800,
          height: 110,
          text: sourceNote.title || 'Presentación',
          fontSize: 40,
          bold: true,
          color: palette.titleColor,
          align: 'center',
        },
        {
          id: 'cover-sub',
          kind: 'text',
          x: 140,
          y: 295,
          width: 680,
          height: 70,
          text: sourceNote.lead || `Espacio: ${sourceNote.space || 'Weave'}`,
          fontSize: 20,
          bold: false,
          color: palette.bodyColor,
          align: 'center',
        },
      ],
    },
  ];

  if (sourceNote.docType === 'doc' && Array.isArray(sourceNote.docData?.pages)) {
    const combinedHtml = sourceNote.docData.pages
      .map((p: { html?: string }) => String(p?.html || ''))
      .join('\n');
    const sections = sectionsFromHtml(combinedHtml);
    sections.slice(0, 15).forEach((sec, idx) => {
      slides.push(makeContentSlide(`slide-${idx + 2}`, sec.heading, sec.lines, theme));
    });
  } else if (sourceNote.docType === 'sheet') {
    const sheets = normalizeSheetsFromDocData(sourceNote.docData);
    sheets.slice(0, 12).forEach((sheet, idx) => {
      const lines: string[] = [];
      const rowMap = new Map<number, string[]>();
      for (const [key, cell] of Object.entries(sheet.data)) {
        const m = /^([A-Z]+)(\d+)$/i.exec(key);
        if (!m || !cell || typeof cell !== 'object') continue;
        const r = Number(m[2]);
        if (r > 12) continue;
        const val = String((cell as any).value ?? (cell as any).v ?? (cell as any).raw ?? '').trim();
        if (!val) continue;
        const list = rowMap.get(r) ?? [];
        list.push(`${key}: ${val}`);
        rowMap.set(r, list);
      }
      for (const row of Array.from(rowMap.keys()).sort((a, b) => a - b)) {
        lines.push((rowMap.get(row) ?? []).slice(0, 4).join(' | '));
      }
      slides.push(makeContentSlide(`slide-${idx + 2}`, sheet.name, lines, theme));
    });
  } else if (sourceNote.docType === 'latex') {
    const src = String(sourceNote.docData?.source || '');
    const sections = src.split(/\\section\*?\{([^}]+)\}/g);
    if (sections.length > 1) {
      for (let i = 1; i < sections.length && slides.length < 15; i += 2) {
        const heading = sections[i].trim();
        const bodyLines = (sections[i + 1] || '')
          .replace(/\\[a-zA-Z]+\*?(\{[^}]*\})?/g, ' ')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        slides.push(makeContentSlide(`slide-${slides.length + 1}`, heading, bodyLines, theme));
      }
    } else {
      slides.push(
        makeContentSlide(
          'slide-2',
          'Contenido LaTeX',
          src.split(/\r?\n/).filter(Boolean).slice(0, 8),
          theme,
        ),
      );
    }
  } else {
    const combinedHtml = (sourceNote.blocks ?? [])
      .map((b) => {
        if (b.type === 'text') return String(b.content?.['html'] || '');
        if (b.type === 'code') return `<p>${String(b.content?.['code'] || '').split('\n')[0]}</p>`;
        if (b.type === 'latex') return `<p>${String(b.content?.['formula'] || '')}</p>`;
        if (b.type === 'live-embed') {
          const headers = Array.isArray(b.content?.['headers']) ? b.content['headers'].join(' | ') : '';
          return headers ? `<h2>${String(b.content?.['sourceTitle'] || 'Tabla')}</h2><p>${headers}</p>` : '';
        }
        return '';
      })
      .join('\n');
    const sections = sectionsFromHtml(combinedHtml);
    sections.slice(0, 15).forEach((sec, idx) => {
      slides.push(makeContentSlide(`slide-${idx + 2}`, sec.heading, sec.lines, theme));
    });
  }

  return {
    format: 'weave-slides',
    version: 1,
    theme,
    slides,
  };
}
