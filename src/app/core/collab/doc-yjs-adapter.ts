import * as Y from 'yjs';
import type { DocumentNode } from '../../editor/pure-doc-editor/engine/document-model';
import type { CollabConnectionStatus, CollabPeer } from '../services/collab-presence.service';
import { CollabAwarenessState, CollabSessionConfig, DocAwarenessCursor } from './collab-types';
import { RafDirtyScheduler } from './raf-scheduler';
import { LOCAL_ORIGIN, YjsWsProvider } from './yjs-ws-provider';

const RICH_TEXT_BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote']);

export interface RemoteDocCursor extends DocAwarenessCursor {
  clientId: number;
  name: string;
  color: string;
}

export interface InlineFormatAttrs {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fontFamily?: string;
  fontSize?: string;
  color?: string;
  backgroundColor?: string;
  link?: string;
}

interface TextSegment {
  text: string;
  attrs: InlineFormatAttrs;
}

function parseSimpleStyleString(style: string): InlineFormatAttrs | null {
  const attrs: InlineFormatAttrs = {};
  for (const decl of style.split(';')) {
    const trimmed = decl.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon < 0) return null;
    const prop = trimmed.slice(0, colon).trim().toLowerCase();
    const val = trimmed.slice(colon + 1).trim();
    if (!val) continue;
    if (prop === 'font-weight' && (val === 'bold' || Number(val) >= 600)) attrs.bold = true;
    else if (prop === 'font-style' && val === 'italic') attrs.italic = true;
    else if (prop === 'text-decoration' && (val === 'underline' || val === 'line-through' || val === 'underline line-through' || val === 'line-through underline')) {
      if (val.includes('underline')) attrs.underline = true;
      if (val.includes('line-through')) attrs.strike = true;
    } else if (prop === 'font-family') attrs.fontFamily = val;
    else if (prop === 'font-size') attrs.fontSize = val;
    else if (prop === 'color') attrs.color = val;
    else if (prop === 'background-color') attrs.backgroundColor = val;
    else return null;
  }
  return attrs;
}

function buildStyleString(attrs: InlineFormatAttrs): string {
  const parts: string[] = [];
  if (attrs.fontFamily) parts.push(`font-family: ${attrs.fontFamily}`);
  if (attrs.fontSize) parts.push(`font-size: ${attrs.fontSize}`);
  if (attrs.color) parts.push(`color: ${attrs.color}`);
  if (attrs.backgroundColor) parts.push(`background-color: ${attrs.backgroundColor}`);
  return parts.join('; ');
}

function shallowStringRecordEqual(
  a: Record<string, string> | undefined,
  b: Record<string, string> | undefined,
): boolean {
  const recA = a ?? {};
  const recB = b ?? {};
  const keysA = Object.keys(recA);
  const keysB = Object.keys(recB);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (recA[k] !== recB[k]) return false;
  }
  return true;
}

function canRepresentAsRichText(node: DocumentNode): boolean {
  if (node.kind !== 'element' || !RICH_TEXT_BLOCKS.has(node.tag)) return false;
  if (
    node.children.length === 1 &&
    node.children[0].kind === 'element' &&
    node.children[0].tag === 'br' &&
    node.children[0].children.length === 0 &&
    Object.keys(node.children[0].attributes).length === 0
  ) {
    return true;
  }
  const check = (children: readonly DocumentNode[]): boolean => {
    for (const child of children) {
      if (child.kind === 'text') continue;
      if (['strong', 'b', 'em', 'i', 'u', 's', 'del', 'span', 'a'].includes(child.tag)) {
        for (const key of Object.keys(child.attributes)) {
          if (key === 'style') {
            if (parseSimpleStyleString(child.attributes[key]) === null) return false;
            continue;
          }
          if (child.tag === 'a' && key === 'href') continue;
          return false;
        }
        if (!check(child.children)) return false;
        continue;
      }
      return false;
    }
    return true;
  };
  return check(node.children);
}

function collectSegments(
  nodes: readonly DocumentNode[],
  inherited: InlineFormatAttrs,
  out: TextSegment[],
): void {
  for (const node of nodes) {
    if (node.kind === 'text') {
      if (node.text.length > 0) {
        const prev = out[out.length - 1];
        if (prev && attrsEqual(prev.attrs as Record<string, unknown>, inherited as Record<string, unknown>)) {
          prev.text += node.text;
        } else {
          out.push({ text: node.text, attrs: { ...inherited } });
        }
      }
      continue;
    }
    if (node.tag === 'br') continue;
    const next: InlineFormatAttrs = { ...inherited };
    if (node.tag === 'strong' || node.tag === 'b') next.bold = true;
    if (node.tag === 'em' || node.tag === 'i') next.italic = true;
    if (node.tag === 'u') next.underline = true;
    if (node.tag === 's' || node.tag === 'del') next.strike = true;
    if (node.tag === 'a' && node.attributes['href']) next.link = node.attributes['href'];
    if (node.attributes['style']) {
      const parsed = parseSimpleStyleString(node.attributes['style']);
      if (parsed) Object.assign(next, parsed);
    }
    collectSegments(node.children, next, out);
  }
}

function normalizeAttrRecord(attrs: InlineFormatAttrs): Record<string, string | boolean | null> {
  const keys: (keyof InlineFormatAttrs)[] = [
    'bold',
    'italic',
    'underline',
    'strike',
    'fontFamily',
    'fontSize',
    'color',
    'backgroundColor',
    'link',
  ];
  const out: Record<string, string | boolean | null> = {};
  for (const k of keys) {
    const v = attrs[k];
    if (v !== undefined && v !== false && v !== '') out[k] = v;
  }
  return out;
}

function attrsEqual(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
): boolean {
  const ka = a ? Object.keys(a).filter((k) => a[k] !== undefined && a[k] !== false && a[k] !== null) : [];
  const kb = b ? Object.keys(b).filter((k) => b[k] !== undefined && b[k] !== false && b[k] !== null) : [];
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (a?.[k] !== b?.[k]) return false;
  }
  return true;
}

function writeSegmentsToYText(yText: Y.Text, segments: TextSegment[]): void {
  const nextPlain = segments.map((s) => s.text).join('');
  const currentPlain = yText.toString();

  if (currentPlain !== nextPlain) {
    let prefix = 0;
    const maxPrefix = Math.min(currentPlain.length, nextPlain.length);
    while (prefix < maxPrefix && currentPlain[prefix] === nextPlain[prefix]) {
      prefix++;
    }
    let suffix = 0;
    const maxSuffix = Math.min(currentPlain.length - prefix, nextPlain.length - prefix);
    while (
      suffix < maxSuffix &&
      currentPlain[currentPlain.length - 1 - suffix] === nextPlain[nextPlain.length - 1 - suffix]
    ) {
      suffix++;
    }
    const delLen = currentPlain.length - prefix - suffix;
    if (delLen > 0) yText.delete(prefix, delLen);
    const insText = nextPlain.slice(prefix, nextPlain.length - suffix);
    if (insText.length > 0) yText.insert(prefix, insText);
  }

  // Reconciliar formato inline por rango sin tocar el texto si ya coincide
  const allFormatKeys: (keyof InlineFormatAttrs)[] = [
    'bold',
    'italic',
    'underline',
    'strike',
    'fontFamily',
    'fontSize',
    'color',
    'backgroundColor',
    'link',
  ];
  const currentDelta = yText.toDelta() as Array<{ insert: string; attributes?: Record<string, unknown> }>;
  const targetDelta = segments.map((seg) => ({
    insert: seg.text,
    attributes: normalizeAttrRecord(seg.attrs),
  }));

  let sameFormat = currentDelta.length === targetDelta.length;
  if (sameFormat) {
    for (let i = 0; i < currentDelta.length; i++) {
      if (
        currentDelta[i].insert !== targetDelta[i].insert ||
        !attrsEqual(currentDelta[i].attributes, targetDelta[i].attributes)
      ) {
        sameFormat = false;
        break;
      }
    }
  }
  if (!sameFormat && nextPlain.length > 0) {
    const clearAttrs: Record<string, null> = {};
    for (const k of allFormatKeys) clearAttrs[k] = null;
    yText.format(0, nextPlain.length, clearAttrs);
    let offset = 0;
    for (const seg of segments) {
      const attrs = normalizeAttrRecord(seg.attrs);
      if (seg.text.length > 0 && Object.keys(attrs).length > 0) {
        yText.format(offset, seg.text.length, attrs);
      }
      offset += seg.text.length;
    }
  }
}

export function serializeBlockToYMap(node: DocumentNode): Y.Map<unknown> {
  const yBlock = new Y.Map<unknown>();
  yBlock.set('id', node.id);

  if (canRepresentAsRichText(node) && node.kind === 'element') {
    yBlock.set('tag', node.tag);
    yBlock.set('attrs', { ...node.attributes });
    const yText = new Y.Text();
    const segments: TextSegment[] = [];
    collectSegments(node.children, {}, segments);
    let offset = 0;
    for (const seg of segments) {
      if (seg.text.length === 0) continue;
      const attrs = normalizeAttrRecord(seg.attrs);
      yText.insert(offset, seg.text, Object.keys(attrs).length > 0 ? attrs : undefined);
      offset += seg.text.length;
    }
    yBlock.set('text', yText);
  } else {
    yBlock.set('tag', node.kind === 'element' ? node.tag : '__text');
    yBlock.set('rawNode', JSON.stringify(node));
  }
  return yBlock;
}

export function yMapToDocumentNode(yBlock: Y.Map<unknown>, fallbackIndex = 0): DocumentNode | null {
  const raw = yBlock.get('rawNode');
  if (typeof raw === 'string' && raw.length > 0) {
    try {
      return JSON.parse(raw) as DocumentNode;
    } catch {
      return null;
    }
  }

  const id = (yBlock.get('id') as string) || `blk-${fallbackIndex}`;
  const tag = (yBlock.get('tag') as string) || 'p';
  const attrs = ((yBlock.get('attrs') as Record<string, string>) || {});
  const yText = yBlock.get('text');

  const children: DocumentNode[] = [];
  if (yText instanceof Y.Text) {
    const delta = yText.toDelta() as Array<{ insert: unknown; attributes?: InlineFormatAttrs }>;
    delta.forEach((op, i) => {
      if (typeof op.insert !== 'string' || op.insert.length === 0) return;
      let inner: DocumentNode = { id: `${id}:t${i}`, kind: 'text', text: op.insert };
      const a = op.attributes || {};
      const style = buildStyleString(a);
      if (style) {
        inner = { id: `${id}:sp${i}`, kind: 'element', tag: 'span', attributes: { style }, children: [inner] };
      }
      if (a.strike) {
        inner = { id: `${id}:s${i}`, kind: 'element', tag: 's', attributes: {}, children: [inner] };
      }
      if (a.underline) {
        inner = { id: `${id}:u${i}`, kind: 'element', tag: 'u', attributes: {}, children: [inner] };
      }
      if (a.italic) {
        inner = { id: `${id}:em${i}`, kind: 'element', tag: 'em', attributes: {}, children: [inner] };
      }
      if (a.bold) {
        inner = { id: `${id}:st${i}`, kind: 'element', tag: 'strong', attributes: {}, children: [inner] };
      }
      if (a.link) {
        inner = { id: `${id}:a${i}`, kind: 'element', tag: 'a', attributes: { href: a.link }, children: [inner] };
      }
      children.push(inner);
    });
  }

  if (children.length === 0) {
    children.push({ id: `${id}:t0`, kind: 'text', text: '' });
  }

  return {
    id,
    kind: 'element',
    tag,
    attributes: { ...attrs },
    children,
  };
}

export interface DocYjsAdapterCallbacks {
  onRemoteNodes?: (nodes: DocumentNode[]) => void;
  onRemoteSections?: (sections: Map<number, DocumentNode[]>, totalSections?: number) => void;
  onRemoteCursors?: (cursors: RemoteDocCursor[]) => void;
  onStatusChange?: (status: CollabConnectionStatus) => void;
  onPeersChange?: (peers: CollabPeer[]) => void;
  onSynced?: () => void;
}

const DOC_SCHEMA_VERSION = 2;

function sectionKey(index: number): string {
  return `sec-${index}`;
}

function parseSectionIndex(key: unknown): number | null {
  if (typeof key !== 'string' || !key.startsWith('sec-')) return null;
  const idx = Number(key.slice(4));
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

/**
 * Adaptador Yjs multi-sección para documentos (Word/Docs).
 * Esquema v2: `meta` (`schemaVersion = 2`, `sectionIds`) + `sections: Y.Map<Y.Array<Y.Map>>`.
 * Cada bloque es un `Y.Map` con un `Y.Text` enriquecido (o `rawNode` para nodos complejos).
 * Usar `Y.Map.set('sec-i', new Y.Array)` evita concatenaciones/duplicaciones ante seeds concurrentes.
 * Todos los listeners desacoplan el render usando `RafDirtyScheduler`.
 */
export class DocYjsAdapter {
  readonly ydoc: Y.Doc;
  readonly meta: Y.Map<unknown>;
  readonly sectionsMap: Y.Map<Y.Array<Y.Map<unknown>>>;
  readonly provider: YjsWsProvider | null;
  readonly scheduler: RafDirtyScheduler;

  private pendingRemoteSections = new Map<number, DocumentNode[]>();
  private pendingRemoteTotalSections: number | undefined = undefined;
  private pendingRemoteCursors: RemoteDocCursor[] | null = null;
  private cursorThrottleTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCursorPayload: DocAwarenessCursor | null = null;
  private cursorDirty = false;
  private readonly callbacks: DocYjsAdapterCallbacks;

  /** Bloque raíz de la sección 0 (compatibilidad con pruebas y documentos de una sección). */
  get yBlocks(): Y.Array<Y.Map<unknown>> {
    return this.getOrCreateSectionArray(0);
  }

  constructor(
    config?: CollabSessionConfig,
    callbacks: DocYjsAdapterCallbacks = {},
    existingDoc?: Y.Doc,
  ) {
    this.ydoc = existingDoc ?? new Y.Doc();
    this.meta = this.ydoc.getMap<unknown>('meta');
    this.sectionsMap = this.ydoc.getMap<Y.Array<Y.Map<unknown>>>('sections');
    this.callbacks = callbacks;

    this.scheduler = new RafDirtyScheduler((regions) => {
      if (regions.has('doc') && (this.pendingRemoteSections.size > 0 || this.pendingRemoteTotalSections !== undefined)) {
        const snapshot = new Map(this.pendingRemoteSections);
        const totalSections = this.pendingRemoteTotalSections;
        this.pendingRemoteSections.clear();
        this.pendingRemoteTotalSections = undefined;
        this.callbacks.onRemoteSections?.(snapshot, totalSections);
        const sec0 = snapshot.get(0);
        if (sec0) this.callbacks.onRemoteNodes?.(sec0);
      }
      if (regions.has('awareness') && this.pendingRemoteCursors) {
        const cursors = this.pendingRemoteCursors;
        this.pendingRemoteCursors = null;
        this.callbacks.onRemoteCursors?.(cursors);
      }
    });

    this.sectionsMap.observeDeep(this.handleRemoteUpdate);
    this.meta.observe(this.handleMetaUpdate);

    if (config) {
      this.provider = new YjsWsProvider(this.ydoc, config, {
        onStatusChange: callbacks.onStatusChange,
        onPeersChange: callbacks.onPeersChange,
        onSynced: callbacks.onSynced,
      });
      this.provider.awareness.on('change', this.handleAwarenessChange);
    } else {
      this.provider = null;
    }
  }

  private getOrCreateSectionArray(index: number): Y.Array<Y.Map<unknown>> {
    const key = sectionKey(index);
    let arr = this.sectionsMap.get(key);
    if (!arr) {
      arr = new Y.Array<Y.Map<unknown>>();
      this.sectionsMap.set(key, arr);
    }
    return arr;
  }

  private readonly handleMetaUpdate = (_event: Y.YMapEvent<unknown>, tx: Y.Transaction): void => {
    if (tx.origin === LOCAL_ORIGIN) return;
    const all = this.readAllSectionsMap();
    for (const [idx, nodes] of all) {
      this.pendingRemoteSections.set(idx, nodes);
    }
    this.pendingRemoteTotalSections = this.getTotalSections();
    if (all.size > 0 || this.pendingRemoteTotalSections !== undefined) {
      this.scheduler.markDirty('doc');
    }
  };

  private readonly handleRemoteUpdate = (events: Y.YEvent<any>[], tx: Y.Transaction): void => {
    if (tx.origin === LOCAL_ORIGIN) return;
    let reloadAll = false;
    let sectionMapChanged = false;
    const touched = new Set<number>();
    for (const ev of events) {
      if (ev.path.length === 0) {
        sectionMapChanged = true;
        if (ev instanceof Y.YMapEvent) {
          for (const key of ev.keysChanged) {
            const idx = parseSectionIndex(key);
            if (idx !== null) touched.add(idx);
            else reloadAll = true;
          }
        } else {
          reloadAll = true;
        }
      } else {
        const idx = parseSectionIndex(ev.path[0]);
        if (idx !== null) touched.add(idx);
        else reloadAll = true;
      }
    }
    // Solo actualiza caché en memoria y marca dirty; el flush ocurre en requestAnimationFrame.
    if (reloadAll) {
      for (const [idx, nodes] of this.readAllSectionsMap()) {
        this.pendingRemoteSections.set(idx, nodes);
      }
    } else {
      for (const idx of touched) {
        const nodes = this.readSectionNodes(idx);
        if (nodes.length > 0) {
          this.pendingRemoteSections.set(idx, nodes);
        }
      }
    }
    if (reloadAll || sectionMapChanged) {
      this.pendingRemoteTotalSections = this.getTotalSections();
    }
    if (this.pendingRemoteSections.size > 0 || this.pendingRemoteTotalSections !== undefined) {
      this.scheduler.markDirty('doc');
    }
  };

  private readonly handleAwarenessChange = (): void => {
    if (!this.provider) return;
    const cursors: RemoteDocCursor[] = [];
    this.provider.awareness.getStates().forEach((raw, clientId) => {
      if (clientId === this.ydoc.clientID) return;
      const state = raw as CollabAwarenessState;
      if (!state?.docCursor || !state.user?.name) return;
      cursors.push({
        clientId,
        name: state.user.name,
        color: state.user.color || '#2563eb',
        ...state.docCursor,
      });
    });
    this.pendingRemoteCursors = cursors;
    this.scheduler.markDirty('awareness');
  };

  isSeeded(): boolean {
    return this.meta.get('schemaVersion') === DOC_SCHEMA_VERSION && this.sectionsMap.size > 0;
  }

  /**
   * Inicializa todas las secciones en el Y.Doc si aún no existe el esquema v2.
   * Asigna un nuevo `Y.Array` por clave de sección (`Y.Map.set`), por lo que dos seeds
   * concurrentes nunca concatenan ni duplican bloques (Yjs resuelve por LWW).
   */
  seedSectionsIfEmpty(sections: readonly (readonly DocumentNode[])[]): boolean {
    if (this.isSeeded() || sections.length === 0) return false;
    this.ydoc.transact(() => {
      if (this.isSeeded()) return;
      const ids: string[] = [];
      for (let i = 0; i < sections.length; i++) {
        const key = sectionKey(i);
        ids.push(key);
        const yArr = new Y.Array<Y.Map<unknown>>();
        const blocks = sections[i].map((node) => serializeBlockToYMap(node));
        if (blocks.length > 0) yArr.insert(0, blocks);
        this.sectionsMap.set(key, yArr);
      }
      this.meta.set('sectionIds', ids);
      this.meta.set('schemaVersion', DOC_SCHEMA_VERSION);
    }, LOCAL_ORIGIN);
    return true;
  }

  readSectionNodes(sectionIndex: number): DocumentNode[] {
    const yArr = this.sectionsMap.get(sectionKey(sectionIndex));
    if (!(yArr instanceof Y.Array)) return [];
    const out: DocumentNode[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < yArr.length; i++) {
      const block = yArr.get(i);
      if (block instanceof Y.Map) {
        const node = yMapToDocumentNode(block, i);
        if (node && !seenIds.has(node.id)) {
          seenIds.add(node.id);
          out.push(node);
        }
      }
    }
    return out;
  }

  readAllSectionsMap(): Map<number, DocumentNode[]> {
    const result = new Map<number, DocumentNode[]>();
    const keys = Array.from(this.sectionsMap.keys());
    for (const key of keys) {
      const idx = parseSectionIndex(key);
      if (idx === null) continue;
      result.set(idx, this.readSectionNodes(idx));
    }
    return result;
  }

  getTotalSections(): number | undefined {
    const ids = this.meta.get('sectionIds');
    if (Array.isArray(ids) && ids.length > 0) return ids.length;
    let maxIdx = -1;
    for (const key of this.sectionsMap.keys()) {
      const idx = parseSectionIndex(key);
      if (idx !== null && idx > maxIdx) maxIdx = idx;
    }
    return maxIdx >= 0 ? maxIdx + 1 : undefined;
  }

  /**
   * Lee todas las secciones actuales y descarta eventos remotos en cola que ya
   * están reflejados en esta instantánea para evitar una doble aplicación tras sync.
   */
  consumeAllSectionsMap(): Map<number, DocumentNode[]> {
    this.pendingRemoteSections.clear();
    this.pendingRemoteTotalSections = undefined;
    return this.readAllSectionsMap();
  }

  readNodes(): DocumentNode[] {
    return this.readSectionNodes(0);
  }

  pushChangedSections(
    changedBySection: ReadonlyMap<number, readonly DocumentNode[]>,
    totalSections?: number,
  ): void {
    if (changedBySection.size === 0 && totalSections === undefined) return;
    this.ydoc.transact(() => {
      for (const [secIdx, nodes] of changedBySection) {
        const yArr = this.getOrCreateSectionArray(secIdx);
        this.syncNodesIntoArray(yArr, nodes);
      }
      if (totalSections !== undefined && totalSections > 0) {
        const ids: string[] = [];
        for (let i = 0; i < totalSections; i++) ids.push(sectionKey(i));
        for (const key of Array.from(this.sectionsMap.keys())) {
          const idx = parseSectionIndex(key);
          if (idx !== null && idx >= totalSections) {
            this.sectionsMap.delete(key);
          }
        }
        const prev = this.meta.get('sectionIds') as string[] | undefined;
        if (!prev || prev.length !== ids.length) {
          this.meta.set('sectionIds', ids);
        }
      }
      if (this.meta.get('schemaVersion') !== DOC_SCHEMA_VERSION) {
        this.meta.set('schemaVersion', DOC_SCHEMA_VERSION);
      }
    }, LOCAL_ORIGIN);
  }

  pushLocalNodes(nodes: readonly DocumentNode[]): void {
    const map = new Map<number, readonly DocumentNode[]>([[0, nodes]]);
    this.pushChangedSections(map, this.sectionsMap.size > 1 ? undefined : 1);
  }

  private syncNodesIntoArray(yArr: Y.Array<Y.Map<unknown>>, nodes: readonly DocumentNode[]): void {
    const uniqueNodes: DocumentNode[] = [];
    const nextIds = new Set<string>();
    for (const n of nodes) {
      if (!n.id || nextIds.has(n.id)) continue;
      nextIds.add(n.id);
      uniqueNodes.push(n);
    }

    // Eliminar bloques inexistentes, inválidos o con ID duplicado en yArr (de atrás hacia adelante)
    const seenInYArr = new Set<string>();
    const toDelete: number[] = [];
    for (let i = 0; i < yArr.length; i++) {
      const id = yArr.get(i)?.get('id');
      if (typeof id !== 'string' || !id || !nextIds.has(id) || seenInYArr.has(id)) {
        toDelete.push(i);
      } else {
        seenInYArr.add(id);
      }
    }
    for (let i = toDelete.length - 1; i >= 0; i--) {
      yArr.delete(toDelete[i], 1);
    }

    // Actualizar en sitio o insertar bloques nuevos en orden
    for (let i = 0; i < uniqueNodes.length; i++) {
      const node = uniqueNodes[i];
      const currentAtPos = i < yArr.length ? yArr.get(i) : undefined;
      if (currentAtPos && currentAtPos.get('id') === node.id) {
        this.updateBlockMapInPlace(currentAtPos, node);
        continue;
      }

      // Buscar si el bloque existe más adelante para reubicarlo
      let foundIndex = -1;
      for (let j = i + 1; j < yArr.length; j++) {
        if (yArr.get(j)?.get('id') === node.id) {
          foundIndex = j;
          break;
        }
      }
      if (foundIndex >= 0) {
        const cloned = serializeBlockToYMap(node);
        yArr.delete(foundIndex, 1);
        yArr.insert(i, [cloned]);
      } else {
        yArr.insert(i, [serializeBlockToYMap(node)]);
      }
    }

    if (yArr.length > uniqueNodes.length) {
      yArr.delete(uniqueNodes.length, yArr.length - uniqueNodes.length);
    }
  }

  private updateBlockMapInPlace(yBlock: Y.Map<unknown>, node: DocumentNode): void {
    const canRich = canRepresentAsRichText(node) && node.kind === 'element';
    const existingText = yBlock.get('text');

    if (canRich && existingText instanceof Y.Text) {
      if (yBlock.get('rawNode') !== undefined) yBlock.delete('rawNode');
      if (yBlock.get('tag') !== node.tag) yBlock.set('tag', node.tag);
      const prevAttrs = yBlock.get('attrs') as Record<string, string> | undefined;
      if (!shallowStringRecordEqual(prevAttrs, node.attributes)) {
        yBlock.set('attrs', { ...node.attributes });
      }
      const segments: TextSegment[] = [];
      collectSegments(node.children, {}, segments);
      writeSegmentsToYText(existingText, segments);
      return;
    }

    if (canRich && node.kind === 'element') {
      yBlock.delete('rawNode');
      yBlock.set('tag', node.tag);
      yBlock.set('attrs', { ...node.attributes });
      const yText = new Y.Text();
      yBlock.set('text', yText);
      const segments: TextSegment[] = [];
      collectSegments(node.children, {}, segments);
      writeSegmentsToYText(yText, segments);
      return;
    }

    const serialized = JSON.stringify(node);
    if (yBlock.get('rawNode') !== serialized) {
      yBlock.delete('text');
      yBlock.delete('attrs');
      yBlock.set('tag', node.kind === 'element' ? node.tag : '__text');
      yBlock.set('rawNode', serialized);
    }
  }

  setLocalCursor(cursor: DocAwarenessCursor | null): void {
    if (!this.provider) return;
    this.lastCursorPayload = cursor;
    if (this.cursorThrottleTimer) {
      this.cursorDirty = true;
      return;
    }
    this.cursorDirty = false;
    this.provider.awareness.setLocalStateField('docCursor', this.lastCursorPayload);
    this.cursorThrottleTimer = setTimeout(() => {
      this.cursorThrottleTimer = null;
      if (this.cursorDirty && this.provider) {
        this.cursorDirty = false;
        this.provider.awareness.setLocalStateField('docCursor', this.lastCursorPayload);
      }
    }, 25);
  }

  destroy(): void {
    if (this.cursorThrottleTimer) {
      clearTimeout(this.cursorThrottleTimer);
      this.cursorThrottleTimer = null;
    }
    this.sectionsMap.unobserveDeep(this.handleRemoteUpdate);
    this.meta.unobserve(this.handleMetaUpdate);
    if (this.provider) {
      this.provider.awareness.off('change', this.handleAwarenessChange);
      this.provider.destroy();
    }
    this.scheduler.destroy();
    this.ydoc.destroy();
  }
}
