import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NotesService } from '../../../core/services/notes.service';
import { I18nService } from '../../../core/services/i18n.service';
import { IconComponent } from '../icon/icon.component';
import { KnowledgeGraphEdge, KnowledgeGraphNode } from '../../../core/models/note.model';

export interface SimGraphNode extends KnowledgeGraphNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const NODE_COLORS: Record<string, string> = {
  block: '#2563eb',
  doc: '#0ea5e9',
  sheet: '#10b981',
  latex: '#8b5cf6',
  canvas: '#f59e0b',
  slide: '#ec4899',
};

export function runForceLayout(
  rawNodes: KnowledgeGraphNode[],
  edges: KnowledgeGraphEdge[],
  width = 860,
  height = 520,
  iterations = 120,
): SimGraphNode[] {
  const n = rawNodes.length;
  if (n === 0) return [];
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.34;
  const nodes: SimGraphNode[] = rawNodes.map((item, idx) => {
    const angle = (2 * Math.PI * idx) / n;
    return {
      ...item,
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius,
      vx: 0,
      vy: 0,
    };
  });

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const repulsion = 4200;
  const springLen = 130;
  const springK = 0.04;
  const gravity = 0.02;

  for (let step = 0; step < iterations; step++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const distSq = dx * dx + dy * dy + 0.01;
        const dist = Math.sqrt(distSq);
        const force = repulsion / distSq;
        dx /= dist;
        dy /= dist;
        a.vx -= dx * force;
        a.vy -= dy * force;
        b.vx += dx * force;
        b.vy += dy * force;
      }
    }

    for (const edge of edges) {
      const a = byId.get(edge.source);
      const b = byId.get(edge.target);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const delta = (dist - springLen) * springK;
      const fx = (dx / dist) * delta;
      const fy = (dy / dist) * delta;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    for (const node of nodes) {
      node.vx += (cx - node.x) * gravity;
      node.vy += (cy - node.y) * gravity;
      node.vx *= 0.82;
      node.vy *= 0.82;
      node.x = Math.max(40, Math.min(width - 40, node.x + node.vx));
      node.y = Math.max(40, Math.min(height - 40, node.y + node.vy));
    }
  }
  return nodes;
}

@Component({
  selector: 'app-knowledge-graph-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './knowledge-graph-modal.component.html',
  styleUrl: './knowledge-graph-modal.component.css',
})
export class KnowledgeGraphModalComponent implements OnInit, OnDestroy {
  @Output() close = new EventEmitter<void>();
  @Output() openNote = new EventEmitter<string>();

  @ViewChild('graphCanvas') graphCanvas?: ElementRef<HTMLCanvasElement>;

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);

  readonly isLoading = signal<boolean>(true);
  readonly spaceFilter = signal<string>('all');
  readonly simNodes = signal<SimGraphNode[]>([]);
  readonly edges = signal<KnowledgeGraphEdge[]>([]);
  readonly hoveredNodeId = signal<string | null>(null);
  readonly zoom = signal<number>(1);
  readonly pan = signal<{ x: number; y: number }>({ x: 0, y: 0 });

  private isPanning = false;
  private dragMoved = false;
  private lastPointer = { x: 0, y: 0 };

  readonly hoveredNeighbors = computed<Set<string>>(() => {
    const hovered = this.hoveredNodeId();
    const set = new Set<string>();
    if (!hovered) return set;
    set.add(hovered);
    for (const e of this.edges()) {
      if (e.source === hovered) set.add(e.target);
      if (e.target === hovered) set.add(e.source);
    }
    return set;
  });

  ngOnInit(): void {
    this.loadGraph();
  }

  ngOnDestroy(): void {
    this.isPanning = false;
  }

  loadGraph(): void {
    this.isLoading.set(true);
    this.notesService.getKnowledgeGraph(this.spaceFilter()).subscribe({
      next: (payload) => {
        this.edges.set(payload.edges ?? []);
        this.simNodes.set(runForceLayout(payload.nodes ?? [], payload.edges ?? []));
        this.isLoading.set(false);
        queueMicrotask(() => this.draw());
      },
      error: () => {
        this.isLoading.set(false);
      },
    });
  }

  onSpaceChange(space: string): void {
    this.spaceFilter.set(space);
    this.loadGraph();
  }

  onCanvasWheel(event: WheelEvent): void {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 0.9;
    this.zoom.update((z) => Math.max(0.4, Math.min(2.8, z * factor)));
    this.draw();
  }

  onCanvasMouseDown(event: MouseEvent): void {
    this.isPanning = true;
    this.dragMoved = false;
    this.lastPointer = { x: event.clientX, y: event.clientY };
  }

  onCanvasMouseMove(event: MouseEvent): void {
    if (this.isPanning) {
      const dx = event.clientX - this.lastPointer.x;
      const dy = event.clientY - this.lastPointer.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.dragMoved = true;
      this.lastPointer = { x: event.clientX, y: event.clientY };
      this.pan.update((p) => ({ x: p.x + dx, y: p.y + dy }));
      this.draw();
      return;
    }
    const hit = this.hitTestNode(event);
    if (hit?.id !== this.hoveredNodeId()) {
      this.hoveredNodeId.set(hit?.id ?? null);
      this.draw();
    }
  }

  onCanvasMouseUp(event: MouseEvent): void {
    const wasDrag = this.dragMoved;
    this.isPanning = false;
    if (!wasDrag) {
      const hit = this.hitTestNode(event);
      if (hit) {
        this.openNote.emit(hit.id);
        this.close.emit();
      }
    }
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close.emit();
    }
  }

  private hitTestNode(event: MouseEvent): SimGraphNode | null {
    const canvas = this.graphCanvas?.nativeElement;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);
    const cx = (event.clientX - rect.left) * scaleX;
    const cy = (event.clientY - rect.top) * scaleY;
    const z = this.zoom();
    const p = this.pan();
    const worldX = (cx - p.x) / z;
    const worldY = (cy - p.y) / z;

    for (let i = this.simNodes().length - 1; i >= 0; i--) {
      const node = this.simNodes()[i];
      const r = 8 + Math.min(node.degree * 2, 10);
      const dx = worldX - node.x;
      const dy = worldY - node.y;
      if (dx * dx + dy * dy <= (r + 5) * (r + 5)) {
        return node;
      }
    }
    return null;
  }

  draw(): void {
    const canvas = this.graphCanvas?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const nodes = this.simNodes();
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const hovered = this.hoveredNodeId();
    const neighbors = this.hoveredNeighbors();
    const z = this.zoom();
    const p = this.pan();

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(z, z);

    for (const edge of this.edges()) {
      const a = byId.get(edge.source);
      const b = byId.get(edge.target);
      if (!a || !b) continue;
      const active = !hovered || edge.source === hovered || edge.target === hovered;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = active ? 'rgba(99, 102, 241, 0.55)' : 'rgba(148, 163, 184, 0.18)';
      ctx.lineWidth = active && hovered ? 2 : 1.2;
      ctx.stroke();
    }

    for (const node of nodes) {
      const r = 7 + Math.min(node.degree * 2, 10);
      const dimmed = hovered !== null && !neighbors.has(node.id);
      ctx.globalAlpha = dimmed ? 0.25 : 1;
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fillStyle = NODE_COLORS[node.docType] ?? '#2563eb';
      ctx.fill();
      if (hovered === node.id) {
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#0f172a';
        ctx.stroke();
      }

      ctx.font = '11px "DM Sans", sans-serif';
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'center';
      const label = node.title.length > 24 ? `${node.title.slice(0, 22)}…` : node.title;
      ctx.fillText(label, node.x, node.y + r + 13);
    }

    ctx.restore();
    ctx.globalAlpha = 1;
  }
}
