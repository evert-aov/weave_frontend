import { TestBed } from '@angular/core/testing';
import { ExcelFormulasToolbarComponent } from './excel-formulas-toolbar.component';

describe('Excel formulas toolbar', () => {
  async function create() {
    await TestBed.configureTestingModule({ imports: [ExcelFormulasToolbarComponent] }).compileComponents();
    const fixture = TestBed.createComponent(ExcelFormulasToolbarComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('opens real category popovers and inserts selected function names instead of hardcoded demo formulas', async () => {
    const fixture = await create();
    const component = fixture.componentInstance;
    let formula = '';
    component.insertFormula.subscribe(value => (formula = value));
    const buttons = fixture.nativeElement.querySelectorAll('.formula-group:first-child button') as NodeListOf<HTMLButtonElement>;

    buttons[4].click(); // Logical
    fixture.detectChanges();
    expect(component.openMenu).toBe('category');
    expect(component.activeCategory).toBe('Lógicas');

    const firstFn = fixture.nativeElement.querySelector('.formula-popover .popover-item') as HTMLButtonElement;
    expect(firstFn).not.toBeNull();
    firstFn.click();
    expect(formula.startsWith('=')).toBe(true);
    expect(formula.endsWith('(')).toBe(true);
    expect(component.openMenu).toBe('none');
  });

  it('opens Name Manager from the Defined Names group', async () => {
    const fixture = await create();
    let namesOpens = 0;
    fixture.componentInstance.openNames.subscribe(() => namesOpens++);
    const nameManagerBtn = fixture.nativeElement.querySelectorAll('.formula-group')[1].querySelector('button') as HTMLButtonElement;
    nameManagerBtn.click();
    expect(namesOpens).toBe(1);
  });

  it('exposes the four groups, formula visibility, calculation options popover, and direct recalculation buttons', async () => {
    const fixture = await create();
    const component = fixture.componentInstance;
    expect(fixture.nativeElement.querySelectorAll('.formula-group').length).toBe(4);
    expect(fixture.nativeElement.querySelectorAll('button:disabled').length).toBe(0);

    let toggles = 0;
    let recalculations = 0;
    component.toggleFormulas.subscribe(() => toggles++);
    component.recalculate.subscribe(() => recalculations++);

    const show = fixture.nativeElement.querySelector('[aria-pressed]') as HTMLButtonElement;
    show.click();
    expect(toggles).toBe(1);
    fixture.componentRef.setInput('showFormulas', true);
    fixture.detectChanges();
    expect(show.getAttribute('aria-pressed')).toBe('true');

    const buttons = fixture.nativeElement.querySelectorAll('.formula-group:last-child button') as NodeListOf<HTMLButtonElement>;
    buttons[0].click(); // Calculation Options popover
    expect(component.openMenu).toBe('calc');
    buttons[1].click(); // Calculate Now
    buttons[2].click(); // Calculate Sheet
    expect(recalculations).toBe(2);
  });

  it('supports Error Checking, Evaluate Formula, and Watch Window popovers', async () => {
    const fixture = await create();
    const component = fixture.componentInstance;
    let errorScans = 0;
    component.checkErrors.subscribe(() => errorScans++);

    fixture.componentRef.setInput('activeCellId', 'B2');
    fixture.componentRef.setInput('activeCellFormula', '=10/2');
    fixture.componentRef.setInput('activeCellValue', 5);
    fixture.detectChanges();

    const auditingButtons = fixture.nativeElement.querySelectorAll('.formula-group')[2].querySelectorAll('button') as NodeListOf<HTMLButtonElement>;
    // auditingButtons: [Trace Precedents, Trace Dependents, Remove Arrows, Show Formulas, Error Checking, Evaluate Formula, Watch Window]
    auditingButtons[4].click(); // Error Checking
    fixture.detectChanges();
    expect(errorScans).toBe(1);
    expect(component.openMenu).toBe('errors');

    auditingButtons[5].click(); // Evaluate Formula
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.formula-popover')?.textContent).toContain('B2');
    expect(fixture.nativeElement.querySelector('.formula-popover')?.textContent).toContain('=10/2');

    auditingButtons[6].click(); // Watch Window
    fixture.detectChanges();
    const watchBtn = fixture.nativeElement.querySelector('.formula-popover .popover-link') as HTMLButtonElement;
    watchBtn.click();
    expect(component.watchedCells.length).toBe(1);
    expect(component.watchedCells[0].cellId).toBe('B2');
    component.removeWatch('B2');
    expect(component.watchedCells.length).toBe(0);
  });
});
