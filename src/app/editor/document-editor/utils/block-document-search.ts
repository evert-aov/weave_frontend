import type { Block, BlockType } from '../../../core/models/block.model';

export interface BlockSearchMatch {
  blockId: string;
  blockIndex: number;
  blockType: BlockType;
  start: number;
  end: number;
  snippet: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSearchRegex(query: string, matchCase: boolean, wholeWord: boolean): RegExp {
  const escaped = escapeRegExp(query);
  const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
  return new RegExp(pattern, matchCase ? 'g' : 'gi');
}

function htmlToPlainText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

export function extractBlockSearchableText(block: Block): string {
  const content = (block.content || {}) as Record<string, unknown>;
  switch (block.type) {
    case 'text': {
      if (typeof block.content === 'string') return htmlToPlainText(block.content);
      const html = String(content['html'] ?? '');
      if (html.trim()) return htmlToPlainText(html);
      const docData = content['docData'] as { pages?: { html?: string }[] } | undefined;
      if (Array.isArray(docData?.pages) && docData.pages.length) {
        return docData.pages.map((p) => htmlToPlainText(String(p?.html ?? ''))).join('\n');
      }
      if (typeof content['markdown'] === 'string') return content['markdown'];
      return '';
    }
    case 'code':
      return String(content['code'] ?? '');
    case 'latex':
      return String(content['formula'] ?? '');
    case 'mermaid':
      return String(content['chart'] ?? '');
    case 'image':
      return String(content['caption'] ?? '');
    case 'file':
      return String(content['originalName'] ?? content['fileName'] ?? '');
    case 'live-embed':
      return String(content['label'] ?? '');
    case 'sheet': {
      const sheetsRaw = content['sheets'];
      const sheetList = Array.isArray(sheetsRaw)
        ? sheetsRaw
        : (sheetsRaw && typeof sheetsRaw === 'object' ? Object.values(sheetsRaw) : []);
      const parts: string[] = [];
      const collectGrid = (grid: unknown) => {
        if (!grid || typeof grid !== 'object') return;
        for (const cell of Object.values(grid as Record<string, { v?: unknown; raw?: unknown }>)) {
          const val = cell?.v !== undefined && cell?.v !== null && String(cell.v) !== ''
            ? cell.v
            : cell?.raw;
          if (val !== undefined && val !== null && String(val) !== '') {
            parts.push(String(val));
          }
        }
      };
      if (sheetList.length > 0) {
        for (const sheet of sheetList) {
          if (sheet && typeof sheet === 'object') {
            collectGrid((sheet as { data?: unknown }).data);
          }
        }
      } else {
        const workbook = content['workbookData'] as { data?: unknown } | undefined;
        collectGrid(content['data'] ?? workbook?.data);
      }
      return parts.join(' ');
    }
    default:
      return '';
  }
}

export function findBlockDocumentMatches(
  blocks: readonly Block[],
  query: string,
  matchCase = false,
  wholeWord = false,
): BlockSearchMatch[] {
  const q = (query || '').trim();
  if (!q) return [];
  const regex = buildSearchRegex(q, matchCase, wholeWord);
  const matches: BlockSearchMatch[] = [];

  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
    const block = blocks[blockIndex];
    const text = extractBlockSearchableText(block);
    if (!text) continue;
    regex.lastIndex = 0;
    let hit: RegExpExecArray | null;
    while ((hit = regex.exec(text)) !== null) {
      if (!hit[0].length) {
        regex.lastIndex++;
        continue;
      }
      const start = hit.index;
      const end = start + hit[0].length;
      const snipStart = Math.max(0, start - 24);
      const snipEnd = Math.min(text.length, end + 32);
      const prefix = snipStart > 0 ? '…' : '';
      const suffix = snipEnd < text.length ? '…' : '';
      matches.push({
        blockId: block.id,
        blockIndex,
        blockType: block.type,
        start,
        end,
        snippet: `${prefix}${text.slice(snipStart, snipEnd).replace(/\s+/g, ' ')}${suffix}`,
      });
      if (matches.length >= 2000) return matches;
    }
  }

  return matches;
}

function replaceHtmlTextNodes(
  html: string,
  query: string,
  replacement: string,
  matchCase: boolean,
  wholeWord: boolean,
  replaceAll: boolean,
): { html: string; count: number } {
  if (typeof DOMParser === 'undefined') {
    const regex = buildSearchRegex(query, matchCase, wholeWord);
    const single = new RegExp(regex.source, matchCase ? '' : 'i');
    let count = 0;
    const next = html.replace(replaceAll ? regex : single, () => {
      count++;
      return replacement;
    });
    return { html: next, count };
  }

  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement | null;
  if (!root) return { html, count: 0 };

  const regex = buildSearchRegex(query, matchCase, wholeWord);
  const single = new RegExp(regex.source, matchCase ? '' : 'i');
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    textNodes.push(current as Text);
    current = walker.nextNode();
  }

  let count = 0;
  for (const node of textNodes) {
    const val = node.nodeValue || '';
    if (!val) continue;
    if (replaceAll) {
      regex.lastIndex = 0;
      if (regex.test(val)) {
        regex.lastIndex = 0;
        node.nodeValue = val.replace(regex, () => {
          count++;
          return replacement;
        });
      }
    } else if (count === 0 && single.test(val)) {
      node.nodeValue = val.replace(single, () => {
        count++;
        return replacement;
      });
      break;
    }
  }

  return { html: root.innerHTML, count };
}

export function replaceInBlockContent(
  block: Block,
  query: string,
  replacement: string,
  matchCase: boolean,
  wholeWord: boolean,
  replaceAll: boolean,
): { patch: Record<string, unknown> | null; count: number } {
  const q = (query || '').trim();
  if (!q) return { patch: null, count: 0 };
  const content = (block.content || {}) as Record<string, unknown>;
  const regex = buildSearchRegex(q, matchCase, wholeWord);
  const single = new RegExp(regex.source, matchCase ? '' : 'i');

  const replacePlain = (raw: string): { next: string; count: number } => {
    let count = 0;
    const next = raw.replace(replaceAll ? regex : single, () => {
      count++;
      return replacement;
    });
    return { next, count };
  };

  switch (block.type) {
    case 'text': {
      const rawHtml =
        typeof block.content === 'string' ? block.content : String(content['html'] ?? '');
      const docData = content['docData'] as { pages?: { id: string; html: string }[] } | undefined;
      if (docData && Array.isArray(docData.pages) && docData.pages.length) {
        let totalCount = 0;
        const nextPages = docData.pages.map((p) => {
          if (!replaceAll && totalCount > 0) return p;
          const r = replaceHtmlTextNodes(String(p.html ?? ''), q, replacement, matchCase, wholeWord, replaceAll);
          totalCount += r.count;
          return r.count > 0 ? { ...p, html: r.html } : p;
        });
        if (totalCount === 0) return { patch: null, count: 0 };
        const combinedHtml = nextPages.map((p) => p.html).join('\n');
        return {
          patch: {
            html: combinedHtml,
            docData: { ...docData, pages: nextPages, modelSections: undefined },
          },
          count: totalCount,
        };
      }
      const res = replaceHtmlTextNodes(rawHtml, q, replacement, matchCase, wholeWord, replaceAll);
      return res.count > 0 ? { patch: { html: res.html }, count: res.count } : { patch: null, count: 0 };
    }
    case 'code': {
      const res = replacePlain(String(content['code'] ?? ''));
      return res.count > 0 ? { patch: { code: res.next }, count: res.count } : { patch: null, count: 0 };
    }
    case 'latex': {
      const res = replacePlain(String(content['formula'] ?? ''));
      return res.count > 0 ? { patch: { formula: res.next }, count: res.count } : { patch: null, count: 0 };
    }
    case 'mermaid': {
      const res = replacePlain(String(content['chart'] ?? ''));
      return res.count > 0 ? { patch: { chart: res.next }, count: res.count } : { patch: null, count: 0 };
    }
    case 'image': {
      const res = replacePlain(String(content['caption'] ?? ''));
      return res.count > 0 ? { patch: { caption: res.next }, count: res.count } : { patch: null, count: 0 };
    }
    default:
      return { patch: null, count: 0 };
  }
}
