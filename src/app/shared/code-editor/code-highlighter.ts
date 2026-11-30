export type CodeLanguage =
  | 'python'
  | 'typescript'
  | 'javascript'
  | 'json'
  | 'html'
  | 'css'
  | 'sql'
  | 'latex-math'
  | 'latex-document'
  | 'plaintext';

export type TokenKind =
  | 'plain'
  | 'comment'
  | 'string'
  | 'number'
  | 'keyword'
  | 'type'
  | 'function'
  | 'operator'
  | 'bracket'
  | 'tag'
  | 'attr'
  | 'delimiter';

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function wrapToken(kind: TokenKind, text: string): string {
  const esc = escapeHtml(text);
  return kind === 'plain' ? esc : `<span class="tok-${kind}">${esc}</span>`;
}

const JS_TS_KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
  'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false',
  'finally', 'for', 'from', 'function', 'if', 'implements', 'import', 'in', 'instanceof',
  'interface', 'let', 'new', 'null', 'of', 'package', 'private', 'protected', 'public',
  'readonly', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try',
  'type', 'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield',
]);

const PYTHON_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from',
  'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass',
  'raise', 'return', 'try', 'while', 'with', 'yield', 'self',
]);

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'CREATE', 'TABLE', 'ALTER', 'DROP', 'INDEX', 'JOIN', 'INNER', 'LEFT', 'RIGHT',
  'FULL', 'OUTER', 'ON', 'AS', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'LIKE',
  'BETWEEN', 'ORDER', 'BY', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET', 'DISTINCT',
  'UNION', 'ALL', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'ASC', 'DESC', 'TRUE', 'FALSE',
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES',
]);

const TYPE_WORDS = new Set([
  'string', 'number', 'boolean', 'unknown', 'never', 'any', 'object', 'symbol', 'bigint',
  'Array', 'Map', 'Set', 'Promise', 'Record', 'Partial', 'Readonly', 'Date', 'Error',
  'int', 'float', 'str', 'bool', 'list', 'dict', 'tuple', 'set', 'INT', 'INTEGER',
  'VARCHAR', 'TEXT', 'BOOLEAN', 'TIMESTAMP', 'NUMERIC', 'DECIMAL', 'JSONB',
]);

interface LangRule {
  kind: TokenKind;
  regex: RegExp;
}

function getLanguageRules(language: string): LangRule[] {
  const lang = language.toLowerCase();
  if (lang === 'latex-math' || lang === 'latex-document' || lang === 'latex') {
    return [
      { kind: 'string', regex: /\\[%$&#_{}]/ },
      { kind: 'comment', regex: /%[^\n]*/ },
      { kind: 'keyword', regex: /\\(?:begin|end)(?=\{)|\\[a-zA-Z@]+\*?/ },
      { kind: 'delimiter', regex: /\$\$?/ },
      { kind: 'bracket', regex: /[{}[\]()]/ },
      { kind: 'number', regex: /\b\d+(?:\.\d+)?\b/ },
    ];
  }
  if (lang === 'json') {
    return [
      { kind: 'attr', regex: /"(?:\\.|[^"\\])*"(?=\s*:)/ },
      { kind: 'string', regex: /"(?:\\.|[^"\\])*"/ },
      { kind: 'number', regex: /-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/ },
      { kind: 'keyword', regex: /\b(?:true|false|null)\b/ },
      { kind: 'bracket', regex: /[{}[\]]/ },
    ];
  }
  if (lang === 'html' || lang === 'xml') {
    return [
      { kind: 'comment', regex: /<!--[\s\S]*?-->/ },
      { kind: 'string', regex: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ },
      { kind: 'tag', regex: /<\/?[a-zA-Z][\w:-]*/ },
      { kind: 'tag', regex: /\/?>/ },
      { kind: 'attr', regex: /\b[a-zA-Z_][\w:.-]*(?=\s*=)/ },
    ];
  }
  if (lang === 'css' || lang === 'scss') {
    return [
      { kind: 'comment', regex: /\/\*[\s\S]*?\*\// },
      { kind: 'string', regex: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ },
      { kind: 'keyword', regex: /@[a-zA-Z-]+/ },
      { kind: 'attr', regex: /[a-zA-Z-]+(?=\s*:)/ },
      { kind: 'number', regex: /#[0-9a-fA-F]{3,8}\b|-?\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|ms|s|deg)?\b/ },
      { kind: 'bracket', regex: /[{}()[\]]/ },
    ];
  }
  if (lang === 'sql') {
    return [
      { kind: 'comment', regex: /--[^\n]*|\/\*[\s\S]*?\*\// },
      { kind: 'string', regex: /'(?:''|[^'])*'|"(?:""|[^"])*"/ },
      { kind: 'number', regex: /\b\d+(?:\.\d+)?\b/ },
      { kind: 'keyword', regex: /\b[a-zA-Z_][a-zA-Z0-9_]*\b/ },
      { kind: 'bracket', regex: /[()[\],;]/ },
      { kind: 'operator', regex: /[=<>!+\-*/]+/ },
    ];
  }
  if (lang === 'python') {
    return [
      { kind: 'comment', regex: /#[^\n]*/ },
      { kind: 'string', regex: /[frbuFRBU]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/ },
      { kind: 'attr', regex: /@[a-zA-Z_][\w.]*/ },
      { kind: 'number', regex: /\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)\b/ },
      { kind: 'keyword', regex: /\b[a-zA-Z_][a-zA-Z0-9_]*\b/ },
      { kind: 'bracket', regex: /[{}()[\]]/ },
      { kind: 'operator', regex: /[=<>!+\-*/%@&|^~]+/ },
    ];
  }
  if (lang === 'typescript' || lang === 'javascript') {
    return [
      { kind: 'comment', regex: /\/\/[^\n]*|\/\*[\s\S]*?\*\// },
      { kind: 'string', regex: /`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ },
      { kind: 'attr', regex: /@[a-zA-Z_][\w.]*/ },
      { kind: 'number', regex: /\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)\b/ },
      { kind: 'keyword', regex: /\b[a-zA-Z_$][a-zA-Z0-9_$]*\b/ },
      { kind: 'bracket', regex: /[{}()[\]]/ },
      { kind: 'operator', regex: /=>|[=<>!+\-*/%&|^~?:]+/ },
    ];
  }
  return [];
}

/**
 * Resalta código fuente a HTML seguro usando spans ligeros `.tok-*`.
 * Conserva exactamente el mismo texto y número de líneas para alinearse 1:1 con `<textarea>`.
 */
export function highlightCodeToHtml(code: string, language: string): string {
  if (!code) return ' ';
  const lang = language.toLowerCase();
  const rules = getLanguageRules(lang);
  if (!rules.length) {
    const escaped = escapeHtml(code);
    return code.endsWith('\n') ? `${escaped} ` : escaped;
  }

  const combined = new RegExp(rules.map((r, i) => `(?<g${i}>${r.regex.source})`).join('|'), 'g');
  let out = '';
  let lastIndex = 0;

  for (const match of code.matchAll(combined)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      out += escapeHtml(code.slice(lastIndex, idx));
    }
    const tokenText = match[0];
    let matchedRule: LangRule | undefined;
    if (match.groups) {
      for (let i = 0; i < rules.length; i++) {
        if (match.groups[`g${i}`] !== undefined) {
          matchedRule = rules[i];
          break;
        }
      }
    }

    let kind: TokenKind = matchedRule?.kind ?? 'plain';
    if (kind === 'keyword' && (lang === 'python' || lang === 'typescript' || lang === 'javascript' || lang === 'sql')) {
      const nextChar = code[idx + tokenText.length];
      if (lang === 'python') {
        if (PYTHON_KEYWORDS.has(tokenText)) kind = 'keyword';
        else if (TYPE_WORDS.has(tokenText)) kind = 'type';
        else if (nextChar === '(') kind = 'function';
        else kind = 'plain';
      } else if (lang === 'sql') {
        if (SQL_KEYWORDS.has(tokenText.toUpperCase())) kind = 'keyword';
        else if (TYPE_WORDS.has(tokenText.toUpperCase())) kind = 'type';
        else kind = 'plain';
      } else {
        if (JS_TS_KEYWORDS.has(tokenText)) kind = 'keyword';
        else if (TYPE_WORDS.has(tokenText) || /^[A-Z][a-zA-Z0-9]*$/.test(tokenText)) kind = 'type';
        else if (nextChar === '(') kind = 'function';
        else kind = 'plain';
      }
    }

    out += wrapToken(kind, tokenText);
    lastIndex = idx + tokenText.length;
  }

  if (lastIndex < code.length) {
    out += escapeHtml(code.slice(lastIndex));
  }
  if (code.endsWith('\n')) {
    out += ' ';
  }
  return out;
}
