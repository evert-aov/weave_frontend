import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPaletteComponent } from './command-palette.component';
import { environment } from '../../../../environments/environment';

describe('CommandPaletteComponent', () => {
  let http: HttpTestingController;
  const searchUrl = `${environment.apiUrl}/notes/search`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CommandPaletteComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('queries backend search on mount and emits openNote when a result is selected', () => {
    const fixture = TestBed.createComponent(CommandPaletteComponent);
    const component = fixture.componentInstance;
    const openSpy = vi.spyOn(component.openNote, 'emit');
    const closeSpy = vi.spyOn(component.close, 'emit');

    fixture.detectChanges();
    const req = http.expectOne(`${searchUrl}?limit=25`);
    req.flush([
      {
        _id: 'note-42',
        userId: 'u1',
        title: 'Arquitectura',
        space: 'Research',
        docType: 'block',
        tags: [],
        snippet: 'Patrones en PostgreSQL',
      },
    ]);

    fixture.detectChanges();
    expect(component.results()).toHaveLength(1);

    component.selectResult(component.results()[0]);
    expect(openSpy).toHaveBeenCalledWith('note-42');
    expect(closeSpy).toHaveBeenCalled();
  });

  it('switches to command mode on > prefix and emits runAction', () => {
    const fixture = TestBed.createComponent(CommandPaletteComponent);
    const component = fixture.componentInstance;
    const actionSpy = vi.spyOn(component.runAction, 'emit');

    fixture.detectChanges();
    http.expectOne(`${searchUrl}?limit=25`).flush([]);

    component.onQueryChange('>tema');
    expect(component.mode()).toBe('commands');
    expect(component.actions().some((a) => a.id === 'toggle-theme')).toBe(true);

    component.selectAction(component.actions()[0]);
    expect(actionSpy).toHaveBeenCalled();
  });
});
