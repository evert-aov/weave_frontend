import { TestBed } from '@angular/core/testing';
import { MOBILE_BREAKPOINT_PX, TABLET_BREAKPOINT_PX, ViewportService } from './viewport.service';

describe('ViewportService', () => {
  let service: ViewportService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ViewportService);
  });

  it('classifies mobile, tablet, and desktop breakpoints accurately', () => {
    service.width.set(390);
    expect(service.isMobile()).toBe(true);
    expect(service.isTablet()).toBe(false);
    expect(service.isDesktop()).toBe(false);
    expect(service.isCompact()).toBe(true);

    service.width.set(MOBILE_BREAKPOINT_PX);
    expect(service.isMobile()).toBe(false);
    expect(service.isTablet()).toBe(true);
    expect(service.isDesktop()).toBe(false);
    expect(service.isCompact()).toBe(true);

    service.width.set(TABLET_BREAKPOINT_PX + 1);
    expect(service.isMobile()).toBe(false);
    expect(service.isTablet()).toBe(false);
    expect(service.isDesktop()).toBe(true);
    expect(service.isCompact()).toBe(false);
  });

  it('detects virtual keyboard state from keyboardHeight', () => {
    service.keyboardHeight.set(0);
    expect(service.keyboardOpen()).toBe(false);

    service.keyboardHeight.set(280);
    expect(service.keyboardOpen()).toBe(true);
  });
});
