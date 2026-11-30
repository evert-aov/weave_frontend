/**
 * Motor nativo de diagramas SVG de Weave (sin Mermaid/ELK/Cytoscape).
 * Soporta diagramas jerárquicos/árbol y de flujo (`graph`/`flowchart` TD/TB/BT/LR/RL),
 * mapas mentales (`mindmap`) y diagramas de secuencia básicos (`sequenceDiagram`).
 */

export interface NativeDiagramOptions {
  dark?: boolean;
  fontFamily?: string;
}

type Direction = 'TD' | 'TB' | 'BT' | 'LR' | 'RL';
type NodeShape =
  | 'rect'
  | 'round'
  | 'stadium'
  | 'circle'
  | 'double-circle'
  | 'diamond'
  | 'hexagon'
  | 'cylinder'
  | 'subroutine'
  | 'parallelogram';
type EdgeStyle = 'solid' | 'dashed' | 'thick';

interface DiagramNode {
  id: string;
  label: string;
  lines: string[];
  shape: NodeShape;
  explicitShape: boolean;
  subgraphId?: string;
  order: number;
  width: number;
  height: number;
  x: number; // left
  y: number; // top
  cx: number;
  cy: number;
  rank: number;
}

interface DiagramEdge {
  from: string;
  to: string;
  label: string;
  style: EdgeStyle;
  arrowEnd: boolean;
  arrowStart: boolean;
  isBackEdge?: boolean;
}

interface DiagramSubgraph {
  id: string;
  title: string;
  nodeIds: string[];
  parentId?: string;
}

interface DiagramPalette {
  nodeFill: string;
  rootFill: string;
  nodeStroke: string;
  rootStroke: string;
  text: string;
  mutedText: string;
  edgeStroke: string;
  edgeLabelBg: string;
  edgeLabelBorder: string;
  subgraphBg: string;
  subgraphBorder: string;
  subgraphTitle: string;
  accentColors: string[];
}

interface ParsedFlowchart {
  direction: Direction;
  nodes: Map<string, DiagramNode>;
  edges: DiagramEdge[];
  subgraphs: DiagramSubgraph[];
}

interface MindmapNode {
  id: string;
  label: string;
  shape: NodeShape;
  depth: number;
  children: MindmapNode[];
  width: number;
  height: number;
  x: number;
  y: number;
  cx: number;
  cy: number;
  subtreeSpan: number;
}

const DEFAULT_FONT = '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
let markerCounter = 0;

function nextMarkerPrefix(): string {
  markerCounter = (markerCounter + 1) % 1_000_000;
  return `wvdiag-${markerCounter}`;
}

function getPalette(dark: boolean): DiagramPalette {
  if (dark) {
    return {
      nodeFill: '#1e293b',
      rootFill: '#1e1b4b',
      nodeStroke: '#475569',
      rootStroke: '#818cf8',
      text: '#f1f5f9',
      mutedText: '#cbd5e1',
      edgeStroke: '#94a3b8',
      edgeLabelBg: '#0f172a',
      edgeLabelBorder: '#334155',
      subgraphBg: '#0f172a',
      subgraphBorder: '#334155',
      subgraphTitle: '#94a3b8',
      accentColors: ['#818cf8', '#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa'],
    };
  }
  return {
    nodeFill: '#ffffff',
    rootFill: '#eef2ff',
    nodeStroke: '#cbd5e1',
    rootStroke: '#4f46e5',
    text: '#0f172a',
    mutedText: '#475569',
    edgeStroke: '#64748b',
    edgeLabelBg: '#f8fafc',
    edgeLabelBorder: '#e2e8f0',
    subgraphBg: '#f8fafc',
    subgraphBorder: '#cbd5e1',
    subgraphTitle: '#475569',
    accentColors: ['#4f46e5', '#0284c7', '#059669', '#d97706', '#db2777', '#7c3aed'],
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '_');
  return cleaned || 'n';
}

function normalizeSource(source: string): string {
  let text = (source || '').replace(/\r\n/g, '\n').trim();
  const fenceMatch = text.match(/^```(?:mermaid)?\s*\n([\s\S]*?)\n```$/i);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }
  // Remove Mermaid init blocks %%{ ... }%%
  text = text.replace(/%%\{[\s\S]*?\}%%/g, '');
  return text.trim();
}

function normalizeLabelText(raw: string): string {
  let s = raw.trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    s = s.slice(1, -1);
  }
  return s.replace(/<br\s*\/?>/gi, '\n').replace(/\\n/g, '\n').trim();
}

function wrapLines(label: string, maxChars = 28): string[] {
  const rawLines = label.split('\n');
  const result: string[] = [];
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      result.push('');
      continue;
    }
    if (trimmed.length <= maxChars) {
      result.push(trimmed);
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ' ' + word;
      } else {
        result.push(current);
        current = word;
      }
    }
    if (current) result.push(current);
  }
  return result.length > 0 ? result : [''];
}

function estimateTextWidth(text: string, fontSize = 13.5): number {
  let units = 0;
  for (const ch of text) {
    if ('ilIjtf1.,:;|!'.includes(ch)) units += 0.34;
    else if ('mwMWQG@#%&'.includes(ch)) units += 0.86;
    else if (ch === ch.toUpperCase() && ch !== ch.toLowerCase()) units += 0.68;
    else if (ch === ' ') units += 0.32;
    else units += 0.56;
  }
  return Math.max(12, Math.ceil(units * fontSize));
}

function measureNodeBox(lines: string[], shape: NodeShape): { width: number; height: number } {
  const fontSize = 13.5;
  const lineHeight = 19;
  const maxTextW = Math.max(...lines.map((l) => estimateTextWidth(l, fontSize)), 24);
  const textH = Math.max(1, lines.length) * lineHeight;

  let padX = 32;
  let padY = 18;
  if (shape === 'stadium' || shape === 'subroutine' || shape === 'parallelogram') {
    padX = 42;
  } else if (shape === 'hexagon') {
    padX = 46;
  } else if (shape === 'cylinder') {
    padY = 26;
  }

  let width = Math.max(76, maxTextW + padX);
  let height = Math.max(40, textH + padY);

  if (shape === 'diamond') {
    // Diamond loses ~half width/height at corners; enlarge box proportionally
    const dw = Math.max(96, Math.ceil(maxTextW * 1.45 + 48));
    const dh = Math.max(66, Math.ceil(textH * 1.55 + 36));
    width = dw;
    height = dh;
  } else if (shape === 'circle' || shape === 'double-circle') {
    const side = Math.max(60, Math.ceil(Math.max(maxTextW, textH) + (shape === 'double-circle' ? 32 : 24)));
    width = side;
    height = side;
  }

  return { width: Math.ceil(width), height: Math.ceil(height) };
}

/** Splits statements by newline or top-level semicolon (outside quotes/brackets). */
function splitStatements(body: string): string[] {
  const statements: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let bracketDepth = 0;
  let parenDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    const next = body[i + 1];

    // Strip %% comments outside quotes
    if (!quote && ch === '%' && next === '%') {
      while (i < body.length && body[i] !== '\n') i++;
      if (current.trim()) {
        statements.push(current.trim());
        current = '';
      }
      bracketDepth = 0;
      parenDepth = 0;
      braceDepth = 0;
      continue;
    }

    if (quote) {
      if (ch === '\\' && i + 1 < body.length) {
        current += ch + body[i + 1];
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      current += ch;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }

    if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '{') braceDepth++;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);

    const topLevel = bracketDepth === 0 && parenDepth === 0 && braceDepth === 0;
    if (ch === '\n' || (ch === ';' && topLevel)) {
      if (current.trim()) statements.push(current.trim());
      current = '';
      if (ch === '\n') {
        bracketDepth = 0;
        parenDepth = 0;
        braceDepth = 0;
      }
      continue;
    }

    current += ch;
  }

  if (current.trim()) statements.push(current.trim());
  return statements;
}

interface ParsedNodeToken {
  id: string;
  label?: string;
  shape?: NodeShape;
}

function parseNodeSpec(rawToken: string): ParsedNodeToken | null {
  let token = rawToken.trim();
  if (!token) return null;

  // Remove optional Mermaid class attachment :::className
  token = token.replace(/:::[A-Za-z0-9_-]+$/g, '').trim();
  if (!token) return null;

  const patterns: Array<{ re: RegExp; shape: NodeShape }> = [
    { re: /^([A-Za-z0-9_.-]+)\(\(\(([\s\S]+)\)\)\)$/, shape: 'double-circle' },
    { re: /^([A-Za-z0-9_.-]+)\(\[([\s\S]+)\]\)$/, shape: 'stadium' },
    { re: /^([A-Za-z0-9_.-]+)\(\(([\s\S]+)\)\)$/, shape: 'circle' },
    { re: /^([A-Za-z0-9_.-]+)\[\(([\s\S]+)\)\]$/, shape: 'cylinder' },
    { re: /^([A-Za-z0-9_.-]+)\[\[([\s\S]+)\]\]$/, shape: 'subroutine' },
    { re: /^([A-Za-z0-9_.-]+)\{\{([\s\S]+)\}\}$/, shape: 'hexagon' },
    { re: /^([A-Za-z0-9_.-]+)\[\/([\s\S]+)\/\]$/, shape: 'parallelogram' },
    { re: /^([A-Za-z0-9_.-]+)\[\\([\s\S]+)\\\]$/, shape: 'parallelogram' },
    { re: /^([A-Za-z0-9_.-]+)\{([\s\S]+)\}$/, shape: 'diamond' },
    { re: /^([A-Za-z0-9_.-]+)\[([\s\S]+)\]$/, shape: 'rect' },
    { re: /^([A-Za-z0-9_.-]+)\(([\s\S]+)\)$/, shape: 'round' },
  ];

  for (const { re, shape } of patterns) {
    const m = token.match(re);
    if (m) {
      return {
        id: m[1],
        label: normalizeLabelText(m[2]),
        shape,
      };
    }
  }

  const bare = token.match(/^([A-Za-z0-9_.-]+)$/);
  if (bare) {
    return { id: bare[1] };
  }

  return null;
}

/** Splits `&`-separated node expressions outside brackets/parens/quotes. */
function splitAmpersandGroup(expr: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let depth = 0;

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      if (ch === quote && expr[i - 1] !== '\\') quote = null;
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '[' || ch === '(' || ch === '{') depth++;
    else if (ch === ']' || ch === ')' || ch === '}') depth = Math.max(0, depth - 1);

    if (ch === '&' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

interface MatchedOperator {
  index: number;
  length: number;
  style: EdgeStyle;
  arrowEnd: boolean;
  arrowStart: boolean;
  label: string;
}

/** Finds the next top-level Mermaid edge operator starting from `startIndex`. */
function findNextEdgeOperator(stmt: string, startIndex: number): MatchedOperator | null {
  let quote: '"' | "'" | null = null;
  let bDepth = 0;
  let pDepth = 0;
  let cDepth = 0;

  for (let i = startIndex; i < stmt.length; i++) {
    const ch = stmt[i];
    if (quote) {
      if (ch === quote && stmt[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '[') bDepth++;
    else if (ch === ']') bDepth = Math.max(0, bDepth - 1);
    else if (ch === '(') pDepth++;
    else if (ch === ')') pDepth = Math.max(0, pDepth - 1);
    else if (ch === '{') cDepth++;
    else if (ch === '}') cDepth = Math.max(0, cDepth - 1);

    if (bDepth !== 0 || pDepth !== 0 || cDepth !== 0) continue;

    const rest = stmt.slice(i);

    // Inline labels: -- text --> , -- text --- , -. text .-> , == text ==>
    let m = rest.match(/^--\s+([^->\n|][^\n|]*?)\s+--(>|-)/);
    if (m) {
      return {
        index: i,
        length: m[0].length,
        style: 'solid',
        arrowStart: false,
        arrowEnd: m[2] === '>',
        label: normalizeLabelText(m[1]),
      };
    }
    m = rest.match(/^-\.\s*([^\n|]+?)\s*\.->/);
    if (m) {
      return {
        index: i,
        length: m[0].length,
        style: 'dashed',
        arrowStart: false,
        arrowEnd: true,
        label: normalizeLabelText(m[1]),
      };
    }
    m = rest.match(/^==\s+([^\n|]+?)\s+==>/);
    if (m) {
      return {
        index: i,
        length: m[0].length,
        style: 'thick',
        arrowStart: false,
        arrowEnd: true,
        label: normalizeLabelText(m[1]),
      };
    }

    // Standard operators + optional |label|
    m = rest.match(/^(<-->|<==>|-\.-?>|==+>|--+>|===+|---+)(?:\s*\|([^|]*)\|)?/);
    if (m) {
      const op = m[1];
      const label = m[2] ? normalizeLabelText(m[2]) : '';
      const style: EdgeStyle = op.includes('.')
        ? 'dashed'
        : op.includes('=')
          ? 'thick'
          : 'solid';
      const arrowStart = op.startsWith('<');
      const arrowEnd = op.endsWith('>');
      return {
        index: i,
        length: m[0].length,
        style,
        arrowStart,
        arrowEnd,
        label,
      };
    }
  }

  return null;
}

function parseFlowchart(headerLine: string, restLines: string[]): ParsedFlowchart {
  const headerMatch = headerLine.match(/^(?:graph|flowchart)(?:\s+(TD|TB|BT|LR|RL))?\s*$/i);
  if (!headerMatch) {
    throw new Error(`Encabezado de diagrama no válido: "${headerLine}"`);
  }
  const direction = ((headerMatch[1] || 'TD').toUpperCase()) as Direction;

  const nodes = new Map<string, DiagramNode>();
  const edges: DiagramEdge[] = [];
  const subgraphs: DiagramSubgraph[] = [];
  const subgraphStack: DiagramSubgraph[] = [];
  let nodeOrder = 0;

  const ensureNode = (spec: ParsedNodeToken): DiagramNode => {
    const existing = nodes.get(spec.id);
    if (existing) {
      if (spec.label !== undefined && (!existing.explicitShape || spec.shape !== undefined)) {
        existing.label = spec.label;
        existing.lines = wrapLines(spec.label);
        if (spec.shape) {
          existing.shape = spec.shape;
          existing.explicitShape = true;
        }
        const size = measureNodeBox(existing.lines, existing.shape);
        existing.width = size.width;
        existing.height = size.height;
      }
      if (!existing.subgraphId && subgraphStack.length > 0) {
        const activeSub = subgraphStack[subgraphStack.length - 1];
        existing.subgraphId = activeSub.id;
        if (!activeSub.nodeIds.includes(existing.id)) activeSub.nodeIds.push(existing.id);
      }
      return existing;
    }

    const label = spec.label ?? spec.id;
    const shape = spec.shape ?? 'rect';
    const lines = wrapLines(label);
    const size = measureNodeBox(lines, shape);
    const activeSub = subgraphStack.length > 0 ? subgraphStack[subgraphStack.length - 1] : undefined;
    const node: DiagramNode = {
      id: spec.id,
      label,
      lines,
      shape,
      explicitShape: spec.shape !== undefined,
      subgraphId: activeSub?.id,
      order: nodeOrder++,
      width: size.width,
      height: size.height,
      x: 0,
      y: 0,
      cx: 0,
      cy: 0,
      rank: 0,
    };
    nodes.set(spec.id, node);
    if (activeSub && !activeSub.nodeIds.includes(node.id)) {
      activeSub.nodeIds.push(node.id);
    }
    return node;
  };

  const statements = splitStatements(restLines.join('\n'));
  for (const stmt of statements) {
    if (!stmt) continue;

    // Ignore styling/interaction directives cleanly
    if (/^(?:classDef|class|style|linkStyle|click|accTitle|accDescr)\b/i.test(stmt)) {
      continue;
    }
    if (/^direction\s+(TD|TB|BT|LR|RL)\b/i.test(stmt)) {
      continue;
    }

    // Subgraph handling
    const subMatch = stmt.match(/^subgraph\s+(.+)$/i);
    if (subMatch) {
      const rawSub = subMatch[1].trim();
      const bracketTitle = rawSub.match(/^([A-Za-z0-9_.-]+)\s*\[([\s\S]+)\]$/);
      const id = bracketTitle ? bracketTitle[1] : `sg_${subgraphs.length + 1}`;
      const title = bracketTitle ? normalizeLabelText(bracketTitle[2]) : normalizeLabelText(rawSub);
      const sg: DiagramSubgraph = {
        id,
        title: title || id,
        nodeIds: [],
        parentId: subgraphStack[subgraphStack.length - 1]?.id,
      };
      subgraphs.push(sg);
      subgraphStack.push(sg);
      continue;
    }

    if (/^end$/i.test(stmt)) {
      if (subgraphStack.length > 0) subgraphStack.pop();
      continue;
    }

    // Parse node / edge chain
    let cursor = 0;
    const segments: string[] = [];
    const ops: MatchedOperator[] = [];

    while (cursor <= stmt.length) {
      const op = findNextEdgeOperator(stmt, cursor);
      if (!op) {
        segments.push(stmt.slice(cursor).trim());
        break;
      }
      segments.push(stmt.slice(cursor, op.index).trim());
      ops.push(op);
      cursor = op.index + op.length;
    }

    if (ops.length > 0) {
      const groupNodes: DiagramNode[][] = [];
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (!seg) {
          throw new Error(`Falta un nodo junto al conector en: "${stmt}"`);
        }
        const parts = splitAmpersandGroup(seg);
        const resolved: DiagramNode[] = [];
        for (const p of parts) {
          const parsed = parseNodeSpec(p);
          if (!parsed) {
            throw new Error(`Sintaxis de nodo no reconocida: "${p}"`);
          }
          resolved.push(ensureNode(parsed));
        }
        groupNodes.push(resolved);
      }

      for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        const sources = groupNodes[i];
        const targets = groupNodes[i + 1];
        for (const src of sources) {
          for (const dst of targets) {
            edges.push({
              from: src.id,
              to: dst.id,
              label: op.label,
              style: op.style,
              arrowEnd: op.arrowEnd,
              arrowStart: op.arrowStart,
            });
          }
        }
      }
    } else {
      const parts = splitAmpersandGroup(stmt);
      for (const p of parts) {
        const parsed = parseNodeSpec(p);
        if (!parsed) {
          throw new Error(`Instrucción no reconocida en el diagrama: "${stmt}"`);
        }
        ensureNode(parsed);
      }
    }
  }

  if (nodes.size === 0) {
    throw new Error('El diagrama no contiene nodos para dibujar.');
  }

  return { direction, nodes, edges, subgraphs };
}

/**
 * Computes layout coordinates (x, y, cx, cy) for all nodes in a flowchart/tree.
 * Uses pure subtree centering when the forward graph is a tree/forest,
 * and layered barycenter relaxation when nodes have multiple parents.
 */
function layoutFlowchart(chart: ParsedFlowchart): { width: number; height: number } {
  const isHorizontal = chart.direction === 'LR' || chart.direction === 'RL';
  const isReversed = chart.direction === 'BT' || chart.direction === 'RL';

  const nodeList = [...chart.nodes.values()].sort((a, b) => a.order - b.order);
  const childrenMap = new Map<string, string[]>();
  const parentsMap = new Map<string, string[]>();
  for (const n of nodeList) {
    childrenMap.set(n.id, []);
    parentsMap.set(n.id, []);
  }

  // Detect back-edges via DFS so cycles never trap ranking/tree layout
  const adjRaw = new Map<string, DiagramEdge[]>();
  for (const n of nodeList) adjRaw.set(n.id, []);
  for (const e of chart.edges) {
    adjRaw.get(e.from)?.push(e);
  }

  const visitState = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  const dfsVisit = (id: string) => {
    visitState.set(id, 1);
    for (const edge of adjRaw.get(id) ?? []) {
      if (edge.from === edge.to) {
        edge.isBackEdge = true;
        continue;
      }
      const st = visitState.get(edge.to) ?? 0;
      if (st === 1) {
        edge.isBackEdge = true;
      } else if (st === 0) {
        dfsVisit(edge.to);
      }
    }
    visitState.set(id, 2);
  };

  // Start DFS from natural roots (inDegree == 0) first, then remaining nodes
  const rawInDegree = new Map<string, number>();
  for (const n of nodeList) rawInDegree.set(n.id, 0);
  for (const e of chart.edges) {
    if (e.from !== e.to) rawInDegree.set(e.to, (rawInDegree.get(e.to) ?? 0) + 1);
  }
  for (const n of nodeList) {
    if ((rawInDegree.get(n.id) ?? 0) === 0 && (visitState.get(n.id) ?? 0) === 0) {
      dfsVisit(n.id);
    }
  }
  for (const n of nodeList) {
    if ((visitState.get(n.id) ?? 0) === 0) {
      dfsVisit(n.id);
    }
  }

  for (const e of chart.edges) {
    if (e.isBackEdge) continue;
    const ch = childrenMap.get(e.from)!;
    if (!ch.includes(e.to)) ch.push(e.to);
    const pr = parentsMap.get(e.to)!;
    if (!pr.includes(e.from)) pr.push(e.from);
  }

  // Assign longest-path topological ranks
  const indeg = new Map<string, number>();
  for (const n of nodeList) {
    indeg.set(n.id, parentsMap.get(n.id)!.length);
    n.rank = 0;
  }
  const queue: string[] = nodeList.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const topo: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    topo.push(id);
    const parentRank = chart.nodes.get(id)!.rank;
    for (const childId of childrenMap.get(id)!) {
      const child = chart.nodes.get(childId)!;
      if (child.rank < parentRank + 1) child.rank = parentRank + 1;
      const nextDeg = (indeg.get(childId) ?? 1) - 1;
      indeg.set(childId, nextDeg);
      if (nextDeg === 0) queue.push(childId);
    }
  }

  const primaryGap = isHorizontal ? 68 : 54;
  const siblingGap = isHorizontal ? 26 : 30;
  const hasEdgeLabels = chart.edges.some((e) => !e.isBackEdge && e.label.length > 0);
  const effectivePrimaryGap = hasEdgeLabels ? primaryGap + 18 : primaryGap;

  const nodePrimarySize = (n: DiagramNode) => (isHorizontal ? n.width : n.height);
  const nodeCrossSize = (n: DiagramNode) => (isHorizontal ? n.height : n.width);

  // Check if graph is a pure forest/tree (every node has at most 1 DAG parent)
  const isPureTree = nodeList.every((n) => (parentsMap.get(n.id)?.length ?? 0) <= 1);
  const crossCenter = new Map<string, number>();

  if (isPureTree) {
    const subtreeSpan = new Map<string, number>();
    const calcSpan = (id: string): number => {
      const node = chart.nodes.get(id)!;
      const children = childrenMap.get(id)!;
      if (children.length === 0) {
        const span = nodeCrossSize(node);
        subtreeSpan.set(id, span);
        return span;
      }
      let childrenTotal = 0;
      for (let i = 0; i < children.length; i++) {
        childrenTotal += calcSpan(children[i]);
        if (i > 0) childrenTotal += siblingGap;
      }
      const span = Math.max(nodeCrossSize(node), childrenTotal);
      subtreeSpan.set(id, span);
      return span;
    };

    const roots = nodeList.filter((n) => parentsMap.get(n.id)!.length === 0);
    let cursor = 0;

    const placeSubtree = (id: string, leftOffset: number) => {
      const node = chart.nodes.get(id)!;
      const span = subtreeSpan.get(id)!;
      const children = childrenMap.get(id)!;

      if (children.length === 0) {
        crossCenter.set(id, leftOffset + span / 2);
        return;
      }

      let childrenTotal = 0;
      for (let i = 0; i < children.length; i++) {
        childrenTotal += subtreeSpan.get(children[i])!;
        if (i > 0) childrenTotal += siblingGap;
      }

      let childStart = leftOffset + Math.max(0, (span - childrenTotal) / 2);
      for (const childId of children) {
        const cSpan = subtreeSpan.get(childId)!;
        placeSubtree(childId, childStart);
        childStart += cSpan + siblingGap;
      }

      const firstCenter = crossCenter.get(children[0])!;
      const lastCenter = crossCenter.get(children[children.length - 1])!;
      crossCenter.set(id, (firstCenter + lastCenter) / 2);
    };

    for (let i = 0; i < roots.length; i++) {
      const rootSpan = calcSpan(roots[i].id);
      placeSubtree(roots[i].id, cursor);
      cursor += rootSpan + siblingGap * 1.4;
    }
  } else {
    // General DAG: group by rank and run barycenter relaxation
    const maxRank = Math.max(...nodeList.map((n) => n.rank), 0);
    const layers: DiagramNode[][] = Array.from({ length: maxRank + 1 }, () => []);
    for (const n of nodeList) layers[n.rank].push(n);

    const placeLayerWithoutOverlap = (layer: DiagramNode[], desired: Map<string, number>) => {
      layer.sort((a, b) => (desired.get(a.id) ?? a.order) - (desired.get(b.id) ?? b.order));
      let prevRight = -Infinity;
      for (const n of layer) {
        const half = nodeCrossSize(n) / 2;
        const target = desired.get(n.id) ?? 0;
        const center = Math.max(target, prevRight === -Infinity ? target : prevRight + siblingGap + half);
        crossCenter.set(n.id, center);
        prevRight = center + half;
      }
      // Shift layer left so its midpoint stays close to desired midpoint
      if (layer.length > 0) {
        const first = layer[0];
        const last = layer[layer.length - 1];
        const actualMid = (crossCenter.get(first.id)! + crossCenter.get(last.id)!) / 2;
        const desiredMid =
          layer.reduce((acc, n) => acc + (desired.get(n.id) ?? crossCenter.get(n.id)!), 0) /
          layer.length;
        const shift = desiredMid - actualMid;
        for (const n of layer) crossCenter.set(n.id, crossCenter.get(n.id)! + shift);
      }
    };

    // Initial placement
    for (const layer of layers) {
      let cur = 0;
      for (const n of layer) {
        const half = nodeCrossSize(n) / 2;
        crossCenter.set(n.id, cur + half);
        cur += nodeCrossSize(n) + siblingGap;
      }
      const total = cur - siblingGap;
      for (const n of layer) crossCenter.set(n.id, crossCenter.get(n.id)! - total / 2);
    }

    // 4 forward/backward barycenter sweeps
    for (let iter = 0; iter < 4; iter++) {
      for (let r = 1; r <= maxRank; r++) {
        const desired = new Map<string, number>();
        for (const n of layers[r]) {
          const parents = parentsMap.get(n.id)!;
          if (parents.length > 0) {
            const avg =
              parents.reduce((sum, pid) => sum + (crossCenter.get(pid) ?? 0), 0) / parents.length;
            desired.set(n.id, avg);
          } else {
            desired.set(n.id, crossCenter.get(n.id) ?? 0);
          }
        }
        placeLayerWithoutOverlap(layers[r], desired);
      }

      for (let r = maxRank - 1; r >= 0; r--) {
        const desired = new Map<string, number>();
        for (const n of layers[r]) {
          const children = childrenMap.get(n.id)!;
          if (children.length > 0) {
            const avg =
              children.reduce((sum, cid) => sum + (crossCenter.get(cid) ?? 0), 0) / children.length;
            desired.set(n.id, avg);
          } else {
            desired.set(n.id, crossCenter.get(n.id) ?? 0);
          }
        }
        placeLayerWithoutOverlap(layers[r], desired);
      }
    }
  }

  // Primary-axis coordinates per rank
  const maxRank = Math.max(...nodeList.map((n) => n.rank), 0);
  const rankMaxExtent: number[] = Array(maxRank + 1).fill(0);
  for (const n of nodeList) {
    rankMaxExtent[n.rank] = Math.max(rankMaxExtent[n.rank], nodePrimarySize(n));
  }

  const rankCenter = Array(maxRank + 1).fill(0);
  let primaryCursor = 0;
  for (let r = 0; r <= maxRank; r++) {
    const idx = isReversed ? maxRank - r : r;
    const ext = rankMaxExtent[idx];
    rankCenter[idx] = primaryCursor + ext / 2;
    primaryCursor += ext + effectivePrimaryGap;
  }

  // Normalize min coordinates with generous canvas margin
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodeList) {
    const cx = isHorizontal ? rankCenter[n.rank] : (crossCenter.get(n.id) ?? 0);
    const cy = isHorizontal ? (crossCenter.get(n.id) ?? 0) : rankCenter[n.rank];
    n.cx = cx;
    n.cy = cy;
    n.x = cx - n.width / 2;
    n.y = cy - n.height / 2;
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }

  const padX = chart.subgraphs.length > 0 ? 48 : 30;
  const padY = chart.subgraphs.length > 0 ? 52 : 30;
  const shiftX = padX - minX;
  const shiftY = padY - minY;

  for (const n of nodeList) {
    n.x += shiftX;
    n.y += shiftY;
    n.cx += shiftX;
    n.cy += shiftY;
  }

  const width = Math.ceil(maxX - minX + padX * 2);
  const height = Math.ceil(maxY - minY + padY * 2);
  return { width, height };
}

function renderNodeShapeSvg(
  node: DiagramNode,
  isRoot: boolean,
  palette: DiagramPalette,
  fontFamily: string,
): string {
  const { x, y, width: w, height: h, cx, cy, shape, lines } = node;
  const fill = isRoot ? palette.rootFill : palette.nodeFill;
  const stroke = isRoot ? palette.rootStroke : palette.nodeStroke;
  const sw = isRoot ? 1.8 : 1.4;

  let shapeSvg = '';
  switch (shape) {
    case 'round':
      shapeSvg = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" ry="12" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`;
      break;
    case 'stadium':
      shapeSvg = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`;
      break;
    case 'circle': {
      const r = Math.min(w, h) / 2;
      shapeSvg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`;
      break;
    }
    case 'double-circle': {
      const r = Math.min(w, h) / 2;
      shapeSvg =
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />` +
        `<circle cx="${cx}" cy="${cy}" r="${Math.max(4, r - 5)}" fill="none" stroke="${stroke}" stroke-width="1.2" />`;
      break;
    }
    case 'diamond': {
      const pts = `${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}`;
      shapeSvg = `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`;
      break;
    }
    case 'hexagon': {
      const inset = 14;
      const pts = `${x + inset},${y} ${x + w - inset},${y} ${x + w},${cy} ${x + w - inset},${y + h} ${x + inset},${y + h} ${x},${cy}`;
      shapeSvg = `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`;
      break;
    }
    case 'parallelogram': {
      const skew = 14;
      const pts = `${x + skew},${y} ${x + w},${y} ${x + w - skew},${y + h} ${x},${y + h}`;
      shapeSvg = `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`;
      break;
    }
    case 'subroutine': {
      const bar = 8;
      shapeSvg =
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" ry="6" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />` +
        `<line x1="${x + bar}" y1="${y}" x2="${x + bar}" y2="${y + h}" stroke="${stroke}" stroke-width="1.2" />` +
        `<line x1="${x + w - bar}" y1="${y}" x2="${x + w - bar}" y2="${y + h}" stroke="${stroke}" stroke-width="1.2" />`;
      break;
    }
    case 'cylinder': {
      const ry = 7;
      const bodyTop = y + ry;
      const bodyBot = y + h - ry;
      shapeSvg =
        `<path d="M ${x},${bodyTop} L ${x},${bodyBot} A ${w / 2} ${ry} 0 0 0 ${x + w},${bodyBot} L ${x + w},${bodyTop} Z" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />` +
        `<ellipse cx="${cx}" cy="${bodyTop}" rx="${w / 2}" ry="${ry}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`;
      break;
    }
    default:
      shapeSvg = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" ry="7" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`;
      break;
  }

  const lineHeight = 19;
  const startY = cy - ((lines.length - 1) * lineHeight) / 2;
  const textWeight = isRoot ? '600' : '500';
  const tspans = lines
    .map(
      (line, idx) =>
        `<tspan x="${cx}" y="${(startY + idx * lineHeight).toFixed(1)}">${escapeXml(line)}</tspan>`,
    )
    .join('');

  const textSvg = `<text text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(fontFamily)}" font-size="13.5" font-weight="${textWeight}" fill="${palette.text}">${tspans}</text>`;

  return `<g class="wv-node" data-node-id="${escapeXml(node.id)}">${shapeSvg}${textSvg}</g>`;
}

function renderFlowchartEdgeSvg(
  edge: DiagramEdge,
  src: DiagramNode,
  dst: DiagramNode,
  direction: Direction,
  palette: DiagramPalette,
  fontFamily: string,
  markerId: string,
  markerStartId: string,
): string {
  const isHorizontal = direction === 'LR' || direction === 'RL';
  const isReversed = direction === 'BT' || direction === 'RL';

  let sx: number;
  let sy: number;
  let tx: number;
  let ty: number;
  let pathD: string;
  let labelX: number;
  let labelY: number;

  if (src.id === dst.id) {
    // Self-loop on the right side
    sx = src.x + src.width;
    sy = src.cy - 8;
    tx = src.x + src.width;
    ty = src.cy + 8;
    const loopW = 36;
    pathD = `M ${sx},${sy} C ${sx + loopW},${sy - 24} ${tx + loopW},${ty + 24} ${tx},${ty}`;
    labelX = sx + loopW;
    labelY = src.cy;
  } else if (edge.isBackEdge) {
    // Curve outside the right/bottom side so back edges stay readable
    if (isHorizontal) {
      sx = src.cx;
      sy = src.y + src.height;
      tx = dst.cx;
      ty = dst.y + dst.height;
      const bow = Math.max(sy, ty) + 40;
      pathD = `M ${sx},${sy} C ${sx},${bow} ${tx},${bow} ${tx},${ty}`;
      labelX = (sx + tx) / 2;
      labelY = bow - 6;
    } else {
      sx = src.x + src.width;
      sy = src.cy;
      tx = dst.x + dst.width;
      ty = dst.cy;
      const bow = Math.max(sx, tx) + 46;
      pathD = `M ${sx},${sy} C ${bow},${sy} ${bow},${ty} ${tx},${ty}`;
      labelX = bow - 6;
      labelY = (sy + ty) / 2;
    }
  } else if (isHorizontal) {
    if (!isReversed) {
      sx = src.x + src.width;
      tx = dst.x;
    } else {
      sx = src.x;
      tx = dst.x + dst.width;
    }
    sy = src.cy;
    ty = dst.cy;
    const dx = Math.abs(tx - sx) * 0.5;
    const c1x = isReversed ? sx - dx : sx + dx;
    const c2x = isReversed ? tx + dx : tx - dx;
    pathD = `M ${sx},${sy} C ${c1x},${sy} ${c2x},${ty} ${tx},${ty}`;
    labelX = (sx + tx) / 2;
    labelY = (sy + ty) / 2;
  } else {
    if (!isReversed) {
      sy = src.y + src.height;
      ty = dst.y;
    } else {
      sy = src.y;
      ty = dst.y + dst.height;
    }
    sx = src.cx;
    tx = dst.cx;
    const dy = Math.abs(ty - sy) * 0.5;
    const c1y = isReversed ? sy - dy : sy + dy;
    const c2y = isReversed ? ty + dy : ty - dy;
    pathD = `M ${sx},${sy} C ${sx},${c1y} ${tx},${c2y} ${tx},${ty}`;
    labelX = (sx + tx) / 2;
    labelY = (sy + ty) / 2;
  }

  const strokeWidth = edge.style === 'thick' ? '2.4' : '1.6';
  const dashAttr = edge.style === 'dashed' ? ' stroke-dasharray="5 4"' : '';
  const mEndAttr = edge.arrowEnd ? ` marker-end="url(#${markerId})"` : '';
  const mStartAttr = edge.arrowStart ? ` marker-start="url(#${markerStartId})"` : '';

  let labelSvg = '';
  if (edge.label) {
    const labelW = estimateTextWidth(edge.label, 11.5) + 14;
    const labelH = 20;
    labelSvg =
      `<rect x="${(labelX - labelW / 2).toFixed(1)}" y="${(labelY - labelH / 2).toFixed(1)}" width="${labelW}" height="${labelH}" rx="5" fill="${palette.edgeLabelBg}" stroke="${palette.edgeLabelBorder}" stroke-width="1" />` +
      `<text x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(fontFamily)}" font-size="11.5" font-weight="500" fill="${palette.mutedText}">${escapeXml(edge.label)}</text>`;
  }

  return `<path d="${pathD}" fill="none" stroke="${palette.edgeStroke}" stroke-width="${strokeWidth}" stroke-linecap="round"${dashAttr}${mEndAttr}${mStartAttr} />${labelSvg}`;
}

function renderFlowchartSvg(
  headerLine: string,
  restLines: string[],
  palette: DiagramPalette,
  fontFamily: string,
): string {
  const chart = parseFlowchart(headerLine, restLines);
  const { width, height } = layoutFlowchart(chart);
  const prefix = nextMarkerPrefix();
  const markerId = `${prefix}-arrow`;
  const markerStartId = `${prefix}-arrow-start`;

  // Roots (no incoming forward edges) get subtle accent tint
  const hasIncoming = new Set<string>();
  for (const e of chart.edges) {
    if (!e.isBackEdge && e.from !== e.to) hasIncoming.add(e.to);
  }

  const subgraphsSvg = chart.subgraphs
    .map((sg) => {
      const members = sg.nodeIds
        .map((id) => chart.nodes.get(id))
        .filter((n): n is DiagramNode => Boolean(n));
      if (members.length === 0) return '';
      const minX = Math.min(...members.map((n) => n.x)) - 18;
      const minY = Math.min(...members.map((n) => n.y)) - 34;
      const maxX = Math.max(...members.map((n) => n.x + n.width)) + 18;
      const maxY = Math.max(...members.map((n) => n.y + n.height)) + 16;
      return (
        `<g class="wv-subgraph">` +
        `<rect x="${minX}" y="${minY}" width="${maxX - minX}" height="${maxY - minY}" rx="10" fill="${palette.subgraphBg}" fill-opacity="0.72" stroke="${palette.subgraphBorder}" stroke-width="1.2" stroke-dasharray="5 3" />` +
        `<text x="${minX + 12}" y="${minY + 18}" font-family="${escapeXml(fontFamily)}" font-size="11.5" font-weight="600" fill="${palette.subgraphTitle}">${escapeXml(sg.title)}</text>` +
        `</g>`
      );
    })
    .join('');

  const edgesSvg = chart.edges
    .map((edge) => {
      const src = chart.nodes.get(edge.from);
      const dst = chart.nodes.get(edge.to);
      if (!src || !dst) return '';
      return renderFlowchartEdgeSvg(
        edge,
        src,
        dst,
        chart.direction,
        palette,
        fontFamily,
        markerId,
        markerStartId,
      );
    })
    .join('');

  const nodesSvg = [...chart.nodes.values()]
    .map((n) => renderNodeShapeSvg(n, !hasIncoming.has(n.id), palette, fontFamily))
    .join('');

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="max-width: 100%; height: auto;">` +
    `<defs>` +
    `<marker id="${markerId}" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">` +
    `<path d="M 1 1.5 L 8.8 5 L 1 8.5 z" fill="${palette.edgeStroke}" />` +
    `</marker>` +
    `<marker id="${markerStartId}" viewBox="0 0 10 10" refX="1.2" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">` +
    `<path d="M 9 1.5 L 1.2 5 L 9 8.5 z" fill="${palette.edgeStroke}" />` +
    `</marker>` +
    `</defs>` +
    subgraphsSvg +
    edgesSvg +
    nodesSvg +
    `</svg>`
  );
}

function parseMindmapNodeText(raw: string): { label: string; shape: NodeShape } {
  const cleaned = raw.trim().replace(/^root/, 'root').replace(/:::[A-Za-z0-9_-]+$/g, '');
  const spec = parseNodeSpec(cleaned.startsWith('(') || cleaned.startsWith('[') || cleaned.startsWith('{') ? `node${cleaned}` : cleaned);
  if (spec && spec.label !== undefined) {
    return { label: spec.label, shape: spec.shape ?? 'round' };
  }
  const parenMatch = cleaned.match(/^\(\(([\s\S]+)\)\)$/) ?? cleaned.match(/^\(([\s\S]+)\)$/);
  if (parenMatch) return { label: normalizeLabelText(parenMatch[1]), shape: 'round' };
  const bracketMatch = cleaned.match(/^\[([\s\S]+)\]$/);
  if (bracketMatch) return { label: normalizeLabelText(bracketMatch[1]), shape: 'rect' };
  return { label: normalizeLabelText(cleaned), shape: 'round' };
}

function renderMindmapSvg(
  restLines: string[],
  palette: DiagramPalette,
  fontFamily: string,
): string {
  const stack: Array<{ indent: number; node: MindmapNode }> = [];
  let root: MindmapNode | null = null;
  let seq = 0;

  for (const rawLine of restLines) {
    const withoutComment = rawLine.replace(/%%.*$/, '');
    if (!withoutComment.trim()) continue;
    const indent = withoutComment.match(/^\s*/)?.[0].replace(/\t/g, '  ').length ?? 0;
    const { label, shape } = parseMindmapNodeText(withoutComment.trim());
    const lines = wrapLines(label, 24);
    const size = measureNodeBox(lines, shape);

    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }

    const parent = stack[stack.length - 1]?.node;
    const node: MindmapNode = {
      id: `mm_${seq++}`,
      label,
      shape: !parent ? 'stadium' : shape,
      depth: parent ? parent.depth + 1 : 0,
      children: [],
      width: size.width,
      height: size.height,
      x: 0,
      y: 0,
      cx: 0,
      cy: 0,
      subtreeSpan: 0,
    };

    if (!parent) {
      if (!root) {
        root = node;
      } else {
        node.depth = 1;
        root.children.push(node);
      }
    } else {
      parent.children.push(node);
    }
    stack.push({ indent, node });
  }

  if (!root) {
    throw new Error('El mapa mental está vacío.');
  }

  // Layout left-to-right tree for mindmap
  const hGap = 56;
  const vGap = 20;

  const computeSpan = (n: MindmapNode): number => {
    if (n.children.length === 0) {
      n.subtreeSpan = n.height;
      return n.subtreeSpan;
    }
    let total = 0;
    for (let i = 0; i < n.children.length; i++) {
      total += computeSpan(n.children[i]);
      if (i > 0) total += vGap;
    }
    n.subtreeSpan = Math.max(n.height, total);
    return n.subtreeSpan;
  };
  computeSpan(root);

  const allNodes: MindmapNode[] = [];
  const edgeSvgs: string[] = [];

  const place = (n: MindmapNode, xLeft: number, yTop: number, branchIdx: number) => {
    n.x = xLeft;
    n.cx = xLeft + n.width / 2;
    n.cy = yTop + n.subtreeSpan / 2;
    n.y = n.cy - n.height / 2;
    allNodes.push(n);

    if (n.children.length === 0) return;
    let totalChildrenH = 0;
    for (let i = 0; i < n.children.length; i++) {
      totalChildrenH += n.children[i].subtreeSpan;
      if (i > 0) totalChildrenH += vGap;
    }
    let cursorY = yTop + Math.max(0, (n.subtreeSpan - totalChildrenH) / 2);
    for (let i = 0; i < n.children.length; i++) {
      const ch = n.children[i];
      const nextBranch = n.depth === 0 ? i : branchIdx;
      place(ch, n.x + n.width + hGap, cursorY, nextBranch);
      const sx = n.x + n.width;
      const sy = n.cy;
      const tx = ch.x;
      const ty = ch.cy;
      const dx = (tx - sx) * 0.5;
      const branchColor = palette.accentColors[nextBranch % palette.accentColors.length];
      edgeSvgs.push(
        `<path d="M ${sx},${sy} C ${sx + dx},${sy} ${tx - dx},${ty} ${tx},${ty}" fill="none" stroke="${branchColor}" stroke-width="1.8" stroke-opacity="0.85" />`,
      );
      cursorY += ch.subtreeSpan + vGap;
    }
  };

  place(root, 28, 28, 0);

  const maxX = Math.max(...allNodes.map((n) => n.x + n.width)) + 28;
  const maxY = Math.max(...allNodes.map((n) => n.y + n.height)) + 28;

  const nodesSvg = allNodes
    .map((n, idx) => {
      const dummy: DiagramNode = {
        id: n.id,
        label: n.label,
        lines: wrapLines(n.label, 24),
        shape: n.shape,
        explicitShape: true,
        order: idx,
        width: n.width,
        height: n.height,
        x: n.x,
        y: n.y,
        cx: n.cx,
        cy: n.cy,
        rank: n.depth,
      };
      return renderNodeShapeSvg(dummy, n.depth === 0, palette, fontFamily);
    })
    .join('');

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="${Math.ceil(maxX)}" height="${Math.ceil(maxY)}" viewBox="0 0 ${Math.ceil(maxX)} ${Math.ceil(maxY)}" style="max-width: 100%; height: auto;">` +
    edgeSvgs.join('') +
    nodesSvg +
    `</svg>`
  );
}

function renderSequenceSvg(
  restLines: string[],
  palette: DiagramPalette,
  fontFamily: string,
): string {
  const participants: Array<{ id: string; label: string }> = [];
  const pIndex = new Map<string, number>();
  const messages: Array<{ from: number; to: number; text: string; dashed: boolean }> = [];

  const ensureParticipant = (id: string, label?: string): number => {
    const existing = pIndex.get(id);
    if (existing !== undefined) return existing;
    const idx = participants.length;
    participants.push({ id, label: label || id });
    pIndex.set(id, idx);
    return idx;
  };

  for (const rawLine of restLines) {
    const line = rawLine.replace(/%%.*$/, '').trim();
    if (!line) continue;

    const partMatch = line.match(/^(?:participant|actor)\s+([A-Za-z0-9_.-]+)(?:\s+as\s+(.+))?$/i);
    if (partMatch) {
      ensureParticipant(partMatch[1], partMatch[2]?.trim());
      continue;
    }

    const msgMatch = line.match(/^([A-Za-z0-9_.-]+)\s*(-->>|->>|-->|->)\s*([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (msgMatch) {
      const from = ensureParticipant(msgMatch[1]);
      const to = ensureParticipant(msgMatch[3]);
      messages.push({
        from,
        to,
        dashed: msgMatch[2].startsWith('--'),
        text: msgMatch[4].trim(),
      });
    }
  }

  if (participants.length === 0) {
    throw new Error('El diagrama de secuencia no define participantes ni mensajes.');
  }

  const boxW = participants.map((p) => Math.max(96, estimateTextWidth(p.label, 13.5) + 28));
  const boxH = 38;
  const colGap = 44;
  const msgStep = 46;
  const pad = 28;

  const centers: number[] = [];
  let cxCursor = pad;
  for (let i = 0; i < participants.length; i++) {
    centers.push(cxCursor + boxW[i] / 2);
    cxCursor += boxW[i] + colGap;
  }

  const topY = pad;
  const bodyTop = topY + boxH + 22;
  const bodyHeight = Math.max(1, messages.length) * msgStep + 16;
  const botY = bodyTop + bodyHeight;
  const totalW = Math.ceil(cxCursor - colGap + pad);
  const totalH = Math.ceil(botY + boxH + pad);
  const prefix = nextMarkerPrefix();
  const markerId = `${prefix}-seq-arrow`;

  const lifelines = centers
    .map(
      (cx) =>
        `<line x1="${cx}" y1="${topY + boxH}" x2="${cx}" y2="${botY}" stroke="${palette.nodeStroke}" stroke-width="1.3" stroke-dasharray="5 4" />`,
    )
    .join('');

  const boxes = participants
    .map((p, i) => {
      const w = boxW[i];
      const x = centers[i] - w / 2;
      const topBox =
        `<rect x="${x}" y="${topY}" width="${w}" height="${boxH}" rx="7" fill="${palette.nodeFill}" stroke="${palette.nodeStroke}" stroke-width="1.4" />` +
        `<text x="${centers[i]}" y="${topY + boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(fontFamily)}" font-size="13.5" font-weight="600" fill="${palette.text}">${escapeXml(p.label)}</text>`;
      const botBox =
        `<rect x="${x}" y="${botY}" width="${w}" height="${boxH}" rx="7" fill="${palette.nodeFill}" stroke="${palette.nodeStroke}" stroke-width="1.4" />` +
        `<text x="${centers[i]}" y="${botY + boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(fontFamily)}" font-size="13.5" font-weight="600" fill="${palette.text}">${escapeXml(p.label)}</text>`;
      return topBox + botBox;
    })
    .join('');

  const msgsSvg = messages
    .map((m, idx) => {
      const y = bodyTop + 20 + idx * msgStep;
      const x1 = centers[m.from];
      const x2 = centers[m.to];
      const dashAttr = m.dashed ? ' stroke-dasharray="5 4"' : '';
      if (m.from === m.to) {
        return (
          `<path d="M ${x1},${y - 8} C ${x1 + 36},${y - 8} ${x1 + 36},${y + 12} ${x1},${y + 12}" fill="none" stroke="${palette.edgeStroke}" stroke-width="1.5"${dashAttr} marker-end="url(#${markerId})" />` +
          `<text x="${x1 + 42}" y="${y + 2}" dominant-baseline="central" font-family="${escapeXml(fontFamily)}" font-size="12" fill="${palette.text}">${escapeXml(m.text)}</text>`
        );
      }
      const midX = (x1 + x2) / 2;
      return (
        `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${palette.edgeStroke}" stroke-width="1.6"${dashAttr} marker-end="url(#${markerId})" />` +
        `<text x="${midX}" y="${y - 10}" text-anchor="middle" font-family="${escapeXml(fontFamily)}" font-size="12" fill="${palette.text}">${escapeXml(m.text)}</text>`
      );
    })
    .join('');

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" style="max-width: 100%; height: auto;">` +
    `<defs><marker id="${markerId}" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M 1 1.5 L 8.8 5 L 1 8.5 z" fill="${palette.edgeStroke}" /></marker></defs>` +
    lifelines +
    boxes +
    msgsSvg +
    `</svg>`
  );
}

/** Renders a Mermaid-compatible tree/flowchart/mindmap/sequence definition into standalone SVG. */
export function renderNativeDiagramSvg(
  source: string,
  options: NativeDiagramOptions = {},
): string {
  const clean = normalizeSource(source);
  if (!clean) {
    throw new Error('El diagrama está vacío.');
  }

  const lines = clean.split('\n');
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].replace(/%%.*$/, '').trim();
    if (trimmed) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) {
    throw new Error('El diagrama está vacío.');
  }

  const rawHeaderLine = lines[headerIdx].replace(/%%.*$/, '').trim();
  // Support inline header + statements separated by semicolon: "graph TD; A-->B;"
  const semiIdx = rawHeaderLine.indexOf(';');
  const header = semiIdx >= 0 ? rawHeaderLine.slice(0, semiIdx).trim() : rawHeaderLine;
  const remainderFromHeader = semiIdx >= 0 ? rawHeaderLine.slice(semiIdx + 1) : '';
  const restLines = [
    ...(remainderFromHeader ? [remainderFromHeader] : []),
    ...lines.slice(headerIdx + 1),
  ];

  const palette = getPalette(Boolean(options.dark));
  const fontFamily = options.fontFamily || DEFAULT_FONT;

  if (/^(?:graph|flowchart)\b/i.test(header)) {
    return renderFlowchartSvg(header, restLines, palette, fontFamily);
  }
  if (/^mindmap\b/i.test(header)) {
    return renderMindmapSvg(restLines, palette, fontFamily);
  }
  if (/^sequenceDiagram\b/i.test(header)) {
    return renderSequenceSvg(restLines, palette, fontFamily);
  }

  throw new Error(
    `Tipo de diagrama no soportado: "${header}". Usa graph/flowchart (árbol/flujo), mindmap o sequenceDiagram.`,
  );
}
