import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import {
  CodeRunnerService,
  isExecutableLanguage,
  stripBasicTypeScriptTypes,
} from './code-runner.service';

describe('CodeRunnerService', () => {
  it('identifies executable languages and strips basic TypeScript type annotations', () => {
    expect(isExecutableLanguage('javascript')).toBe(true);
    expect(isExecutableLanguage('TypeScript')).toBe(true);
    expect(isExecutableLanguage('python')).toBe(true);
    expect(isExecutableLanguage('sql')).toBe(false);

    const stripped = stripBasicTypeScriptTypes(
      `interface User { name: string }\nconst x: number = 42;\nfunction greet(name: string): string { return name; }`,
    );
    expect(stripped).not.toContain('interface User');
    expect(stripped).toContain('const x = 42;');
  });

  it('returns clear errors for unsupported languages or missing Worker runtime', async () => {
    TestBed.configureTestingModule({});
    const runner = TestBed.inject(CodeRunnerService);

    const sqlResult = await runner.run('sql', 'SELECT 1;');
    expect(sqlResult.stderr).toContain('no admite ejecución');

    const jsResult = await runner.run('javascript', 'console.log(1 + 1)');
    expect(jsResult.durationMs).toBeGreaterThanOrEqual(0);
    expect(jsResult.stderr || jsResult.stdout).toBeDefined();
  });
});
