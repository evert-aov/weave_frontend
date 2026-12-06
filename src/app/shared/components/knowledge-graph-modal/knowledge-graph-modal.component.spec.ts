import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  KnowledgeGraphModalComponent,
  runForceLayout,
} from './knowledge-graph-modal.component';
import { environment } from '../../../../environments/environment';

describe('KnowledgeGraphModalComponent', () => {
  let http: HttpTestingController;
  const graphUrl = `${environment.apiUrl}/notes/graph`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [KnowledgeGraphModalComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('computes bounded 2D positions via force-directed simulation', () => {
    const nodes = runForceLayout(
      [
        { id: 'a', title: 'A', space: 'R', docType: 'block', isFavorite: false, status: 'draft', degree: 1 },
        { id: 'b', title: 'B', space: 'R', docType: 'sheet', isFavorite: false, status: 'draft', degree: 1 },
      ],
      [{ source: 'a', target: 'b' }],
      800,
      500,
      40,
    );
    expect(nodes).toHaveLength(2);
    for (const node of nodes) {
      expect(node.x).toBeGreaterThanOrEqual(40);
      expect(node.x).toBeLessThanOrEqual(760);
      expect(node.y).toBeGreaterThanOrEqual(40);
      expect(node.y).toBeLessThanOrEqual(460);
    }
  });

  it('loads graph nodes and edges from backend endpoint', () => {
    const fixture = TestBed.createComponent(KnowledgeGraphModalComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();
    http.expectOne(graphUrl).flush({
      nodes: [
        { id: 'a', title: 'Doc A', space: 'Research', docType: 'block', isFavorite: false, status: 'draft', degree: 1 },
        { id: 'b', title: 'Doc B', space: 'Research', docType: 'doc', isFavorite: false, status: 'final', degree: 1 },
      ],
      edges: [{ source: 'a', target: 'b' }],
    });

    expect(component.simNodes()).toHaveLength(2);
    expect(component.edges()).toHaveLength(1);
    expect(component.isLoading()).toBe(false);
  });
});
