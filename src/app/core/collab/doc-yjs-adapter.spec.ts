import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { CanvasEditSession } from '../../editor/pure-doc-editor/engine/canvas-edit-session';
import { textNodes, type DocumentNode } from '../../editor/pure-doc-editor/engine/document-model';
import { DocYjsAdapter } from './doc-yjs-adapter';

function connectPair(a: Y.Doc, b: Y.Doc): void {
  a.on('update', (update, origin) => {
    if (origin !== 'pair') Y.applyUpdate(b, update, 'pair');
  });
  b.on('update', (update, origin) => {
    if (origin !== 'pair') Y.applyUpdate(a, update, 'pair');
  });
}

describe('DocYjsAdapter', () => {
  it('syncs blocks as Y.Array<Y.Map> with rich Y.Text formatting (bold, color, fontFamily)', () => {
    const d1 = new Y.Doc();
    const d2 = new Y.Doc();
    connectPair(d1, d2);

    const a1 = new DocYjsAdapter(undefined, {}, d1);
    const a2 = new DocYjsAdapter(undefined, {}, d2);

    const nodes: DocumentNode[] = [
      {
        id: 'p-1',
        kind: 'element',
        tag: 'p',
        attributes: { style: 'text-align: center' },
        children: [
          {
            id: 's-1',
            kind: 'element',
            tag: 'strong',
            attributes: {},
            children: [
              {
                id: 'sp-1',
                kind: 'element',
                tag: 'span',
                attributes: { style: 'color: #dc2626; font-family: Georgia' },
                children: [{ id: 't-1', kind: 'text', text: 'Hola ' }],
              },
            ],
          },
          { id: 't-2', kind: 'text', text: 'mundo' },
        ],
      },
    ];

    a1.pushLocalNodes(nodes);

    // Verificar estructura CRDT esperada
    expect(a1.yBlocks.length).toBe(1);
    const yBlock = a1.yBlocks.get(0);
    expect(yBlock).toBeInstanceOf(Y.Map);
    expect(yBlock.get('text')).toBeInstanceOf(Y.Text);

    // Verificar lectura reconstruida en el peer remoto
    const synced = a2.readNodes();
    expect(synced.length).toBe(1);
    const block = synced[0];
    expect(block.kind).toBe('element');
    if (block.kind === 'element') {
      expect(block.id).toBe('p-1');
      expect(block.tag).toBe('p');
      expect(block.attributes['style']).toBe('text-align: center');
      const strong = block.children[0];
      expect(strong.kind).toBe('element');
      if (strong.kind === 'element') {
        expect(strong.tag).toBe('strong');
        const span = strong.children[0];
        expect(span.kind).toBe('element');
        if (span.kind === 'element') {
          expect(span.attributes['style']).toContain('color: #dc2626');
          expect(span.attributes['style']).toContain('font-family: Georgia');
        }
      }
    }

    a1.destroy();
    a2.destroy();
  });

  it('merges concurrent edits on the same Y.Text block without losing characters', () => {
    const d1 = new Y.Doc();
    const d2 = new Y.Doc();

    const a1 = new DocYjsAdapter(undefined, {}, d1);
    const a2 = new DocYjsAdapter(undefined, {}, d2);

    a1.pushLocalNodes([
      {
        id: 'p-sync',
        kind: 'element',
        tag: 'p',
        attributes: {},
        children: [{ id: 't0', kind: 'text', text: 'base' }],
      },
    ]);
    Y.applyUpdate(d2, Y.encodeStateAsUpdate(d1));

    // Ediciones concurrentes offline sobre el mismo bloque
    a1.pushLocalNodes([
      {
        id: 'p-sync',
        kind: 'element',
        tag: 'p',
        attributes: {},
        children: [{ id: 't0', kind: 'text', text: 'AAA base' }],
      },
    ]);
    a2.pushLocalNodes([
      {
        id: 'p-sync',
        kind: 'element',
        tag: 'p',
        attributes: {},
        children: [{ id: 't0', kind: 'text', text: 'base ZZZ' }],
      },
    ]);

    const u1 = Y.encodeStateAsUpdate(d1);
    const u2 = Y.encodeStateAsUpdate(d2);
    Y.applyUpdate(d1, u2);
    Y.applyUpdate(d2, u1);

    const t1 = (a1.yBlocks.get(0).get('text') as Y.Text).toString();
    const t2 = (a2.yBlocks.get(0).get('text') as Y.Text).toString();
    expect(t1).toBe('AAA base ZZZ');
    expect(t2).toBe('AAA base ZZZ');

    a1.destroy();
    a2.destroy();
  });

  it('syncs edits in any section (multi-section v2) without touching untouched sections', () => {
    const d1 = new Y.Doc();
    const d2 = new Y.Doc();
    connectPair(d1, d2);

    const a1 = new DocYjsAdapter(undefined, {}, d1);
    const a2 = new DocYjsAdapter(undefined, {}, d2);

    const makeParagraph = (id: string, text: string): DocumentNode => ({
      id,
      kind: 'element',
      tag: 'p',
      attributes: {},
      children: [{ id: `${id}-t`, kind: 'text', text }],
    });

    const sec0 = [makeParagraph('p0', 'Portada')];
    const sec1 = [makeParagraph('p1', 'Capítulo 1')];
    const sec2 = [makeParagraph('p2', 'Conclusiones originales')];

    expect(a1.seedSectionsIfEmpty([sec0, sec1, sec2])).toBe(true);
    expect(a1.isSeeded()).toBe(true);
    expect(a2.isSeeded()).toBe(true);

    // Observar eventos únicamente en sec-0 y sec-1 del peer remoto
    let sec0Events = 0;
    let sec1Events = 0;
    a2.sectionsMap.get('sec-0')!.observeDeep(() => sec0Events++);
    a2.sectionsMap.get('sec-1')!.observeDeep(() => sec1Events++);

    // Editar únicamente la sección 2 (índice 2)
    a1.pushChangedSections(
      new Map([[2, [makeParagraph('p2', 'Conclusiones editadas en vivo')]]]),
      3,
    );

    expect(sec0Events).toBe(0);
    expect(sec1Events).toBe(0);

    const remoteMap = a2.readAllSectionsMap();
    expect(remoteMap.size).toBe(3);
    const remoteSec2 = remoteMap.get(2)!;
    expect(remoteSec2.length).toBe(1);
    expect((a2.sectionsMap.get('sec-2')!.get(0).get('text') as Y.Text).toString()).toBe(
      'Conclusiones editadas en vivo',
    );
    expect((a2.sectionsMap.get('sec-0')!.get(0).get('text') as Y.Text).toString()).toBe('Portada');

    a1.destroy();
    a2.destroy();
  });

  it('never duplicates blocks when two collaborators concurrently seed the same section', () => {
    const d1 = new Y.Doc();
    const d2 = new Y.Doc();

    const a1 = new DocYjsAdapter(undefined, {}, d1);
    const a2 = new DocYjsAdapter(undefined, {}, d2);

    // Ambos clientes parsean el HTML localmente con IDs distintos antes de sincronizarse
    a1.seedSectionsIfEmpty([
      [
        {
          id: 'host-p1',
          kind: 'element',
          tag: 'p',
          attributes: {},
          children: [{ id: 'ht1', kind: 'text', text: 'Portada anfitrión' }],
        },
      ],
    ]);
    a2.seedSectionsIfEmpty([
      [
        {
          id: 'guest-p1',
          kind: 'element',
          tag: 'p',
          attributes: {},
          children: [{ id: 'gt1', kind: 'text', text: 'Portada invitado' }],
        },
      ],
    ]);

    const u1 = Y.encodeStateAsUpdate(d1);
    const u2 = Y.encodeStateAsUpdate(d2);
    Y.applyUpdate(d1, u2);
    Y.applyUpdate(d2, u1);

    // Y.Map.set('sec-0', new Y.Array) aplica LWW: exactamente 1 bloque, jamás 2 ni 3
    expect(a1.readSectionNodes(0).length).toBe(1);
    expect(a2.readSectionNodes(0).length).toBe(1);
    expect(a1.readSectionNodes(0)[0].id).toBe(a2.readSectionNodes(0)[0].id);

    a1.destroy();
    a2.destroy();
  });

  it('deduplicates corrupted duplicate-ID blocks in Y.Array on read and cleans them on sync', () => {
    const d1 = new Y.Doc();
    const a1 = new DocYjsAdapter(undefined, {}, d1);

    const p1: DocumentNode = {
      id: 'sec-0:node-1',
      kind: 'element',
      tag: 'p',
      attributes: {},
      children: [{ id: 't1', kind: 'text', text: 'Capítulo 1' }],
    };
    const p2: DocumentNode = {
      id: 'sec-0:node-2',
      kind: 'element',
      tag: 'p',
      attributes: {},
      children: [{ id: 't2', kind: 'text', text: 'Contenido principal' }],
    };

    a1.seedSectionsIfEmpty([[p1, p2]]);

    // Simula un Y.Array corrompido con IDs duplicados (p.ej. por inserciones concurrentes legacy)
    const yArr = a1.sectionsMap.get('sec-0')!;
    const dup1 = new Y.Map<unknown>();
    dup1.set('id', 'sec-0:node-1');
    dup1.set('tag', 'p');
    const dupText = new Y.Text();
    dupText.insert(0, 'Capítulo 1 duplicado');
    dup1.set('text', dupText);
    yArr.push([dup1]);
    expect(yArr.length).toBe(3);

    // readSectionNodes jamás entrega nodos con IDs repetidos
    const read = a1.readSectionNodes(0);
    expect(read.map((n) => n.id)).toEqual(['sec-0:node-1', 'sec-0:node-2']);

    // pushChangedSections limpia duplicados y trunca el exceso en Y.Array
    a1.pushChangedSections(new Map([[0, [p1, p2]]]), 1);
    expect(yArr.length).toBe(2);
    expect(a1.readSectionNodes(0).map((n) => n.id)).toEqual(['sec-0:node-1', 'sec-0:node-2']);

    a1.destroy();
  });

  it('preserves heading number spans and inline <br> tags losslessly without stripping attributes', () => {
    const d1 = new Y.Doc();
    const d2 = new Y.Doc();
    connectPair(d1, d2);

    const a1 = new DocYjsAdapter(undefined, {}, d1);
    const a2 = new DocYjsAdapter(undefined, {}, d2);

    const numberedHeading: DocumentNode = {
      id: 'h1-1',
      kind: 'element',
      tag: 'h1',
      attributes: {},
      children: [
        {
          id: 'h1-1-outline-prefix',
          kind: 'element',
          tag: 'span',
          attributes: { 'data-word-heading-number': 'true', contenteditable: 'false' },
          children: [{ id: 'h1-1-outline-number', kind: 'text', text: '1. ' }],
        },
        { id: 'h1-t', kind: 'text', text: 'Fundamentación' },
      ],
    };
    const softBreakPara: DocumentNode = {
      id: 'p-br',
      kind: 'element',
      tag: 'p',
      attributes: {},
      children: [
        { id: 't-a', kind: 'text', text: 'Línea 1' },
        { id: 'br-1', kind: 'element', tag: 'br', attributes: {}, children: [] },
        { id: 't-b', kind: 'text', text: 'Línea 2' },
      ],
    };

    a1.seedSectionsIfEmpty([[numberedHeading, softBreakPara]]);
    const synced = a2.readSectionNodes(0);
    expect(synced).toEqual([numberedHeading, softBreakPara]);

    a1.destroy();
    a2.destroy();
  });

  it('removes stale sections from sectionsMap when totalSections shrinks', () => {
    const d1 = new Y.Doc();
    const a1 = new DocYjsAdapter(undefined, {}, d1);
    const makeP = (id: string, text: string): DocumentNode => ({
      id,
      kind: 'element',
      tag: 'p',
      attributes: {},
      children: [{ id: `${id}-t`, kind: 'text', text }],
    });

    a1.seedSectionsIfEmpty([[makeP('p0', 'A')], [makeP('p1', 'B')], [makeP('p2', 'C')]]);
    expect(a1.readAllSectionsMap().size).toBe(3);

    a1.pushChangedSections(new Map([[0, [makeP('p0', 'A+')]]]), 2);
    expect(a1.readAllSectionsMap().size).toBe(2);
    expect(a1.sectionsMap.has('sec-2')).toBe(false);

    a1.destroy();
  });

  it('keeps page and block counts stable when guest types repeatedly in a multi-page session', () => {
    const geometry = { width: 600, height: 420, top: 40, right: 40, bottom: 40, left: 40 };
    const bodyParagraphs = Array.from(
      { length: 25 },
      (_, i) => `<p>Párrafo ${i + 1} del documento de ingeniería de software para validar paginación estable.</p>`,
    ).join('');
    const initialPages = [
      { id: 'p-cover', html: '<h1>Portada</h1><p>Universidad Autónoma</p>' },
      { id: 'p-body', html: `<h1>1. Capítulo 1</h1>${bodyParagraphs}`, breakBefore: 'manual' as const },
    ];

    const hostSession = new CanvasEditSession(geometry, {});
    const guestSession = new CanvasEditSession(geometry, {});
    hostSession.load(initialPages);
    guestSession.load(initialPages);
    const baselinePages = hostSession.displayLists.length;
    expect(baselinePages).toBeGreaterThan(2);

    const dHost = new Y.Doc();
    const dGuest = new Y.Doc();
    connectPair(dHost, dGuest);

    let hostRemoteApplies = 0;
    let guestRemoteApplies = 0;

    const aHost = new DocYjsAdapter(undefined, {}, dHost);
    const aGuest = new DocYjsAdapter(undefined, {}, dGuest);

    // Host siembra las secciones y Guest reconcilia desde Yjs
    aHost.seedSectionsIfEmpty(hostSession.getSectionsSnapshot().map((s) => s.model.state.roots));
    guestSession.applyRemoteSectionRoots(aGuest.consumeAllSectionsMap());
    expect(guestSession.displayLists.length).toBe(baselinePages);

    // Guest coloca el cursor en la sección 1 y escribe 12 caracteres seguidos
    const sec1Leaves = textNodes(guestSession.getSectionsSnapshot()[1].model.state.roots);
    const targetLeaf = sec1Leaves[2];
    guestSession.setSelection(1, {
      anchor: { nodeId: targetLeaf.id, offset: 0 },
      focus: { nodeId: targetLeaf.id, offset: 0 },
    });

    for (const ch of 'Hola mundo!!') {
      expect(guestSession.insert(ch)).toBe(true);
      const guestSec1 = guestSession.getSectionsSnapshot()[1].model.state.roots;
      aGuest.pushChangedSections(new Map([[1, guestSec1]]), guestSession.getSectionsSnapshot().length);

      // Host aplica el cambio remoto recibido en Yjs sin re-empujar nada
      if (hostSession.applyRemoteSectionRoots(aHost.readAllSectionsMap())) {
        hostRemoteApplies++;
      }
      // Verificar que una segunda lectura idéntica no re-aplica ni dispara bucles
      if (guestSession.applyRemoteSectionRoots(aGuest.readAllSectionsMap())) {
        guestRemoteApplies++;
      }
    }

    expect(hostRemoteApplies).toBe(12);
    expect(guestRemoteApplies).toBe(0);
    expect(hostSession.displayLists.length).toBe(baselinePages);
    expect(guestSession.displayLists.length).toBe(baselinePages);
    expect(hostSession.pages.length).toBe(baselinePages);
    expect(guestSession.pages.length).toBe(baselinePages);
    expect(hostSession.engine.getSourcePages()[1].html).toContain('Hola mundo!!');
    expect(guestSession.engine.getSourcePages()[1].html).toContain('Hola mundo!!');

    aHost.destroy();
    aGuest.destroy();
  });

  it('truncates orphaned trailing local sections when remote Yjs has fewer sections (prevents 2x duplication)', () => {
    const geometry = { width: 600, height: 420, top: 40, right: 40, bottom: 40, left: 40 };
    const bodyHtml = Array.from(
      { length: 20 },
      (_, i) => `<p>Sección cuerpo párrafo ${i + 1} con texto de prueba.</p>`,
    ).join('');

    // Host tiene 2 secciones: [Portada+TOC, Cuerpo]
    const hostSession = new CanvasEditSession(geometry, {});
    hostSession.load([
      { id: 'p-cover', html: '<h1>Portada</h1><p>Índice</p>' },
      { id: 'p-body', html: `<h1>Capítulo 1</h1>${bodyHtml}`, breakBefore: 'manual' },
    ]);

    // Guest cargó 3 secciones locales: [Portada, TOC, Cuerpo] (por ejemplo de un snapshot previo)
    const guestSession = new CanvasEditSession(geometry, {});
    guestSession.load([
      { id: 'p-cover', html: '<h1>Portada</h1>' },
      { id: 'p-toc', html: '<div class="word-toc-page-section"><p>Índice</p></div>', breakBefore: 'manual' },
      { id: 'p-body', html: `<h1>Capítulo 1</h1>${bodyHtml}`, breakBefore: 'manual' },
    ]);
    expect(hostSession.getSectionsSnapshot()).toHaveLength(2);
    expect(guestSession.getSectionsSnapshot()).toHaveLength(3);

    const dHost = new Y.Doc();
    const dGuest = new Y.Doc();
    connectPair(dHost, dGuest);

    const aHost = new DocYjsAdapter(undefined, {}, dHost);
    const aGuest = new DocYjsAdapter(undefined, {}, dGuest);

    aHost.seedSectionsIfEmpty(hostSession.getSectionsSnapshot().map((s) => s.model.state.roots));

    const remoteAll = aGuest.consumeAllSectionsMap();
    const totalSections = aGuest.getTotalSections();
    expect(totalSections).toBe(2);

    guestSession.applyRemoteSectionRoots(remoteAll, totalSections);

    // Guest debe quedar exactamente con 2 secciones y las mismas páginas que Host, sin IDs duplicados
    expect(guestSession.getSectionsSnapshot()).toHaveLength(2);
    expect(guestSession.displayLists.length).toBe(hostSession.displayLists.length);
    const a11yIds = guestSession.getAccessibleBlocks().map((b) => b.id);
    expect(new Set(a11yIds).size).toBe(a11yIds.length);

    aHost.destroy();
    aGuest.destroy();
  });
});
