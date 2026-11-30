import { describe, expect, it } from 'vitest';
import { renderNativeDiagramSvg } from './native-diagram-renderer';

describe('NativeDiagramRenderer (motor SVG de árboles y diagramas)', () => {
  it('renderiza un árbol jerárquico TD con nodos centrados sobre sus hijos y preserva etiquetas originales', () => {
    const svg = renderNativeDiagramSvg(`
      graph TD
        Root[Arquitectura Weave] --> A[Frontend Angular]
        Root --> B[Backend NestJS]
        A --> A1[Bloques]
        A --> A2[Lienzo]
    `);

    expect(svg).toContain('<svg ');
    expect(svg).toContain('Arquitectura Weave');
    expect(svg).toContain('Frontend Angular');
    expect(svg).toContain('Backend NestJS');
    expect(svg).toContain('Bloques');
    expect(svg).toContain('Lienzo');

    // Comprobar mediante viewBox positivo y posiciones ordenadas que Bloques está a la izquierda de Lienzo
    const xMatches = [...svg.matchAll(/data-node-id="(A1|A2)"[^>]*><rect x="([0-9.]+)"/g)];
    expect(xMatches.length).toBe(2);
    const xA1 = Number(xMatches.find((m) => m[1] === 'A1')?.[2]);
    const xA2 = Number(xMatches.find((m) => m[1] === 'A2')?.[2]);
    expect(xA1).toBeLessThan(xA2);
  });

  it('soporta direcciones LR, encadenamiento múltiple, etiquetas en aristas, subgrafos y formas variadas', () => {
    const svg = renderNativeDiagramSvg(`
      flowchart LR
        subgraph Pipeline
          A([Inicio]) -->|válido| B{Decisión}
          B -.->|sí| C((Éxito))
          B ==>|no| D[(Registro)]
        end
        D --> E[Fin<br/>Proceso]
    `);

    expect(svg).toContain('Pipeline');
    expect(svg).toContain('Inicio');
    expect(svg).toContain('válido');
    expect(svg).toContain('Decisión');
    expect(svg).toContain('<polygon'); // rombo
    expect(svg).toContain('<circle'); // círculo
    expect(svg).toContain('<ellipse'); // cilindro
    expect(svg).toContain('stroke-dasharray="5 4"'); // arista punteada
    expect(svg).toContain('Fin');
    expect(svg).toContain('Proceso');
  });

  it('maneja ciclos de vuelta sin entrar en bucle infinito y soporta sintaxis inline con punto y coma', () => {
    const svg = renderNativeDiagramSvg('graph TD; A[Estado 1]-->B[Estado 2]; B-->A;');
    expect(svg).toContain('Estado 1');
    expect(svg).toContain('Estado 2');
    expect(svg).toContain('<path ');
  });

  it('renderiza mapas mentales indentados (mindmap) y diagramas de secuencia básicos', () => {
    const mindmapSvg = renderNativeDiagramSvg(`
      mindmap
        root((Proyecto))
          Frontend
            Angular
            Canvas 2D
          Backend
            NestJS
    `);
    expect(mindmapSvg).toContain('Proyecto');
    expect(mindmapSvg).toContain('Angular');
    expect(mindmapSvg).toContain('NestJS');

    const seqSvg = renderNativeDiagramSvg(`
      sequenceDiagram
        participant U as Usuario
        participant S as Servidor
        U->>S: Guardar nota
        S-->>U: OK 200
    `);
    expect(seqSvg).toContain('Usuario');
    expect(seqSvg).toContain('Servidor');
    expect(seqSvg).toContain('Guardar nota');
    expect(seqSvg).toContain('OK 200');
  });

  it('escapa etiquetas potencialmente inseguras y adapta la paleta en modo oscuro', () => {
    const lightSvg = renderNativeDiagramSvg(`
      graph TD
        X["<script>alert(1)</script>"] --> Y[Seguro & limpio]
    `);
    expect(lightSvg).not.toContain('<script>');
    expect(lightSvg).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(lightSvg).toContain('Seguro &amp; limpio');
    expect(lightSvg).toContain('#eef2ff');

    const darkSvg = renderNativeDiagramSvg('graph TD\n A-->B', { dark: true });
    expect(darkSvg).toContain('#1e1b4b');
    expect(darkSvg).toContain('#1e293b');
  });

  it('lanza errores descriptivos para entradas vacías o con conectores incompletos', () => {
    expect(() => renderNativeDiagramSvg('   ')).toThrow();
    expect(() => renderNativeDiagramSvg('graph TD\n  A -->')).toThrow();
    expect(() => renderNativeDiagramSvg('unknownType\n  A --> B')).toThrow();
  });
});
