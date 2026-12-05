import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type * as Ts from '../node_modules/typescript/lib/typescript';
import { isAllowedSceneImport } from './generation/installedLibraries';

export interface GeneratedSourceSanitizeOptions {
  allowInternalComponents?: boolean;
  allowHostAssets?: boolean;
}

type TypeScriptApi = typeof import('../node_modules/typescript/lib/typescript');

const moduleRequire = createRequire(import.meta.url);
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

let cachedTypeScript: TypeScriptApi | null = null;

function getTypeScript(): TypeScriptApi {
  if (cachedTypeScript) return cachedTypeScript;
  let api: TypeScriptApi;
  try {
    const resolved = moduleRequire.resolve('typescript', {
      paths: [projectRoot],
    });
    api = moduleRequire(resolved) as TypeScriptApi;
  } catch {
    api = moduleRequire('typescript') as TypeScriptApi;
  }
  if (typeof api.createSourceFile !== 'function') {
    throw new Error(
      'TypeScript Compiler API is unavailable for scene sanitization.',
    );
  }
  cachedTypeScript = api;
  return api;
}

const CORE_GENERATED_IMPORTS = new Set(['react', 'remotion', 'lucide-react']);
const MAX_GENERATED_SOURCE_LENGTH = 512000;
const CLAMP_OPTIONS = '{ extrapolateLeft: "clamp", extrapolateRight: "clamp" }';

export function isValidGeneratedComponentName(name: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$]{2,64}$/.test(name);
}

export function extractGeneratedTsxCode(raw: string): string {
  if (!raw) return '';
  const fenced = raw.match(/```(?:tsx|ts|typescript|jsx)?\s*([\s\S]*?)```/i);
  let code = fenced ? fenced[1] : raw;
  const start = code.search(/(^|\n)\s*(import|export)\b/);
  if (start >= 0) code = code.slice(start);
  return code.replace(/```/g, '').trim();
}

function normalizeInternalImportSource(source: string): string | null {
  const componentMatch = source.match(
    /^(?:\.\.\/)+src\/components\/([A-Za-z0-9_./-]+)$/,
  );
  if (componentMatch) return `../components/${componentMatch[1]}`;
  const relativeComponents = source.match(
    /^(?:\.\.\/)+components\/([A-Za-z0-9_./-]+)$/,
  );
  if (relativeComponents) return `../components/${relativeComponents[1]}`;
  return null;
}

function isSafeLocalImport(source: string): boolean {
  if (source.startsWith('./')) {
    return !source.split('/').includes('..');
  }
  const componentsPrefix = '../components/';
  if (!source.startsWith(componentsPrefix)) return false;
  const rest = source.slice(componentsPrefix.length);
  if (!rest) return false;
  return !rest.split('/').includes('..');
}

export function isAllowedGeneratedImport(
  source: string,
  _options: GeneratedSourceSanitizeOptions = {},
): boolean {
  if (CORE_GENERATED_IMPORTS.has(source)) return true;
  if (isAllowedSceneImport(source)) return true;
  return isSafeLocalImport(source);
}

const IMPORT_STATEMENT_PATTERN =
  /^[ \t]*import\s+(?:type\s+)?(?:[A-Za-z_$][\w$]*\s*,?\s*)?(?:\*\s+as\s+[A-Za-z_$][\w$]*|\{[\s\S]*?\})?\s*from\s+(['"])([^'"]+)\1\s*;?[ \t]*(?:\r?\n|$)|^[ \t]*import\s+(['"])([^'"]+)\3\s*;?[ \t]*(?:\r?\n|$)/gm;

function stripDisallowedImports(
  code: string,
  options: GeneratedSourceSanitizeOptions,
): string {
  return code.replace(
    IMPORT_STATEMENT_PATTERN,
    (statement, fromQuote: string, fromSource: string, sideQuote: string, sideSource: string) => {
      const quote = fromQuote || sideQuote;
      const source = fromSource || sideSource;
      if (!quote || !source) return statement;
      if (isAllowedGeneratedImport(source, options)) return statement;
      const normalized = normalizeInternalImportSource(source);
      if (normalized && isAllowedGeneratedImport(normalized, options)) {
        return statement.replace(
          `${quote}${source}${quote}`,
          `${quote}${normalized}${quote}`,
        );
      }
      return '';
    },
  );
}

function parseSceneSource(code: string): Ts.SourceFile {
  const ts = getTypeScript();
  return ts.createSourceFile(
    'scene.tsx',
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

function isInterpolateCallee(
  ts: TypeScriptApi,
  expression: Ts.Expression,
): boolean {
  if (ts.isIdentifier(expression)) return expression.text === 'interpolate';
  if (ts.isPropertyAccessExpression(expression)) {
    return expression.name.text === 'interpolate';
  }
  if (ts.isElementAccessExpression(expression)) {
    const argument = expression.argumentExpression;
    return Boolean(
      argument &&
        (ts.isStringLiteral(argument) ||
          ts.isNoSubstitutionTemplateLiteral(argument)) &&
        argument.text === 'interpolate',
    );
  }
  return false;
}

function collectInterpolateCalls(
  ts: TypeScriptApi,
  sourceFile: Ts.SourceFile,
): Ts.CallExpression[] {
  const calls: Ts.CallExpression[] = [];
  const visit = (node: Ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      isInterpolateCallee(ts, node.expression)
    ) {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return calls;
}

function unwrapExpression(
  ts: TypeScriptApi,
  expression: Ts.Expression,
): Ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function propertyNameText(
  ts: TypeScriptApi,
  name: Ts.PropertyName,
): string | null {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name) ||
    ts.isPrivateIdentifier(name)
  ) {
    return name.text;
  }
  return null;
}

function findObjectLiteralProperty(
  ts: TypeScriptApi,
  object: Ts.ObjectLiteralExpression,
  name: string,
): Ts.ObjectLiteralElementLike | null {
  for (const property of object.properties) {
    if (
      ts.isPropertyAssignment(property) ||
      ts.isShorthandPropertyAssignment(property) ||
      ts.isMethodDeclaration(property) ||
      ts.isGetAccessorDeclaration(property) ||
      ts.isSetAccessorDeclaration(property)
    ) {
      if (propertyNameText(ts, property.name) === name) return property;
    }
  }
  return null;
}

function objectLiteralHasClampProperty(
  ts: TypeScriptApi,
  object: Ts.ObjectLiteralExpression,
  name: string,
): boolean {
  const property = findObjectLiteralProperty(ts, object, name);
  if (!property || !ts.isPropertyAssignment(property)) return false;
  const value = unwrapExpression(ts, property.initializer);
  return Boolean(
    (ts.isStringLiteral(value) ||
      ts.isNoSubstitutionTemplateLiteral(value)) &&
      value.text === 'clamp',
  );
}

function numericArrayLiteral(
  ts: TypeScriptApi,
  expression: Ts.Expression,
): number[] | null {
  const array = unwrapExpression(ts, expression);
  if (!ts.isArrayLiteralExpression(array)) return null;
  const numbers: number[] = [];
  for (const element of array.elements) {
    let item = unwrapExpression(ts, element);
    let sign = 1;
    if (ts.isPrefixUnaryExpression(item)) {
      if (item.operator === ts.SyntaxKind.MinusToken) sign = -1;
      else if (item.operator !== ts.SyntaxKind.PlusToken) return null;
      item = unwrapExpression(ts, item.operand);
    }
    if (!ts.isNumericLiteral(item)) return null;
    numbers.push(sign * Number(item.text));
  }
  return numbers;
}

function arrayLiteralLength(
  ts: TypeScriptApi,
  expression: Ts.Expression,
): number | null {
  const array = unwrapExpression(ts, expression);
  if (!ts.isArrayLiteralExpression(array)) return null;
  return array.elements.length;
}

function applyTextEdits(
  code: string,
  edits: Array<{ start: number; end: number; text: string }>,
): string {
  const ordered = [...edits].sort(
    (left, right) => right.start - left.start || right.end - left.end,
  );
  let output = code;
  for (const edit of ordered) {
    output =
      output.slice(0, edit.start) + edit.text + output.slice(edit.end);
  }
  return output;
}

export function injectInterpolateClamp(code: string): string {
  const ts = getTypeScript();
  const sourceFile = parseSceneSource(code);
  const edits: Array<{ start: number; end: number; text: string }> = [];

  for (const call of collectInterpolateCalls(ts, sourceFile)) {
    const args = call.arguments;
    if (args.length < 3) continue;

    if (args.length === 3) {
      const insertAt = args[2].end;
      edits.push({
        start: insertAt,
        end: insertAt,
        text: `, ${CLAMP_OPTIONS}`,
      });
      continue;
    }

    const options = args[3];
    const unwrapped = unwrapExpression(ts, options);

    if (ts.isObjectLiteralExpression(unwrapped)) {
      const missing: string[] = [];
      if (!findObjectLiteralProperty(ts, unwrapped, 'extrapolateLeft')) {
        missing.push('extrapolateLeft: "clamp"');
      }
      if (!findObjectLiteralProperty(ts, unwrapped, 'extrapolateRight')) {
        missing.push('extrapolateRight: "clamp"');
      }
      if (missing.length === 0) continue;

      const closeBrace = unwrapped.end - 1;
      const lastProperty =
        unwrapped.properties.length > 0
          ? unwrapped.properties[unwrapped.properties.length - 1]
          : null;
      const between = lastProperty
        ? code.slice(lastProperty.end, closeBrace)
        : '';
      const separator = lastProperty
        ? between.includes(',')
          ? ' '
          : ', '
        : '';
      edits.push({
        start: closeBrace,
        end: closeBrace,
        text: `${separator}${missing.join(', ')}`,
      });
      continue;
    }

    const start = options.getStart(sourceFile);
    const end = options.end;
    const existing = code.slice(start, end);
    edits.push({
      start,
      end,
      text: `{ ...(${existing}), extrapolateLeft: "clamp", extrapolateRight: "clamp" }`,
    });
  }

  return applyTextEdits(code, edits);
}

function auditInterpolateCalls(code: string): string[] {
  const ts = getTypeScript();
  const sourceFile = parseSceneSource(code);
  const errors: string[] = [];

  for (const call of collectInterpolateCalls(ts, sourceFile)) {
    const args = call.arguments;
    if (args.length < 3) {
      errors.push(
        'interpolate() requires input, inputRange, and outputRange arguments',
      );
      continue;
    }

    const inputRange = numericArrayLiteral(ts, args[1]);
    if (inputRange) {
      if (inputRange.length < 2) {
        errors.push(
          'interpolate() inputRange must contain at least two values',
        );
      }
      for (let index = 1; index < inputRange.length; index += 1) {
        if (!(inputRange[index] > inputRange[index - 1])) {
          errors.push(
            `interpolate() inputRange must be strictly increasing (found ${inputRange.join(', ')})`,
          );
          break;
        }
      }
    }

    const outputLength = arrayLiteralLength(ts, args[2]);
    if (
      inputRange &&
      outputLength !== null &&
      inputRange.length !== outputLength
    ) {
      errors.push(
        `interpolate() inputRange/outputRange length mismatch (${inputRange.length} vs ${outputLength})`,
      );
    }

    const options = args[3]
      ? unwrapExpression(ts, args[3])
      : null;
    const hasLeftClamp = Boolean(
      options &&
        ts.isObjectLiteralExpression(options) &&
        objectLiteralHasClampProperty(ts, options, 'extrapolateLeft'),
    );
    const hasRightClamp = Boolean(
      options &&
        ts.isObjectLiteralExpression(options) &&
        objectLiteralHasClampProperty(ts, options, 'extrapolateRight'),
    );
    if (!hasLeftClamp || !hasRightClamp) {
      errors.push(
        'interpolate() must pass { extrapolateLeft: "clamp", extrapolateRight: "clamp" }',
      );
    }
  }

  return errors;
}

function isAllowedW3Namespace(url: string): boolean {
  return /^https?:\/\/www\.w3\.org\//i.test(url);
}

function auditStrictOfflineSource(
  code: string,
  options: GeneratedSourceSanitizeOptions = {},
): string[] {
  const errors: string[] = [];
  const external = code.match(/\b(?:https?|wss?):\/\/[^\s"'`)>]+/gi) ?? [];
  for (const url of new Set(external)) {
    if (isAllowedW3Namespace(url)) continue;
    errors.push(`blocked external URL: ${url.slice(0, 120)}`);
  }
  const protocolRelative =
    code.match(/(?:^|[\s"'`(=])\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:[/:?#][^\s"'`)>]*)?/g) ?? [];
  for (const url of new Set(protocolRelative)) {
    errors.push(`blocked external URL: ${url.trim().slice(0, 120)}`);
  }
  if (/<img\b|<IMG\b|<video\b|<VIDEO\b/.test(code)) {
    errors.push('blocked raw HTML image/video: use Remotion <Img> with staticFile()');
  }
  if (/<audio\b|<AUDIO\b/.test(code)) {
    errors.push('blocked raw <audio>: use Remotion <Audio> with staticFile()');
  }
  // staticFile() is allowed only through auditGeneratedAssetReferences, which
  // restricts paths to uploaded user-assets or the installed local SFX folder.
  const cssUrlPattern = /\burl\s*\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi;
  let match: RegExpExecArray | null;
  while ((match = cssUrlPattern.exec(code)) !== null) {
    const target = (match[2] || '').trim();
    if (!target) continue;
    if (target.startsWith('#')) continue;
    if (/^data:image\//i.test(target)) continue;
    if (target.includes('${') || /^\s*\+/.test(target) || /\+\s*$/.test(target)) {
      continue;
    }
    if (/^(?:https?:|wss?:)?\/\//i.test(target)) continue;
    errors.push(`blocked CSS url(): ${target.slice(0, 120)}`);
  }
  return errors;
}

function auditGeneratedAssetReferences(code: string): string[] {
  const errors: string[] = [];
  const allowedNamespace = /https?:\/\/www\.w3\.org\/[^\s"'`)>]+/gi;
  const withoutNamespaces = code.replace(allowedNamespace, '');
  const externalUrls = withoutNamespaces.match(/(?:https?:)?\/\/[^\s"'`)>]+/gi) ?? [];
  for (const url of new Set(externalUrls)) {
    errors.push(`blocked external URL: ${url.slice(0, 120)}`);
  }
  const staticFilePattern = /staticFile\(\s*(['"`])([^'"`]+)\1\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = staticFilePattern.exec(code)) !== null) {
    const assetPath = match[2].trim();
    const isUserAsset = /^user-assets\/[a-f0-9-]{36}\.(?:png|jpg|webp|svg)$/i.test(
      assetPath,
    );
    const isLocalSfx = /^sfx\/[A-Za-z0-9._-]+\.(?:wav|mp3|ogg)$/i.test(assetPath);
    if (!isUserAsset && !isLocalSfx) {
      errors.push(`blocked static asset path: ${assetPath.slice(0, 120)}`);
    }
  }
  return errors;
}

function hasNamedComponentExport(code: string, componentName: string): boolean {
  const escaped = componentName.replace(/[$]/g, '\\$');
  if (
    new RegExp(
      `\\bexport\\s+(?:const|let|var|function|class)\\s+${escaped}\\b`,
    ).test(code)
  ) {
    return true;
  }
  return new RegExp(`\\bexport\\s*\\{[^}]*\\b${escaped}\\b[^}]*\\}`).test(code);
}

function addNamedExportSuffix(code: string, exportStatement: string): string {
  const trimmed = code.replace(/\s+$/, '');
  return `${trimmed}\n\n${exportStatement}\n`;
}

function ensureComponentExport(code: string, componentName: string): string {
  if (hasNamedComponentExport(code, componentName)) return code;
  const escaped = componentName.replace(/[$]/g, '\\$');

  const defaultFunction = code.match(
    /\bexport\s+default\s+(async\s+)?function\s*([A-Za-z_$][A-Za-z0-9_$]*)?\s*\(/,
  );
  if (defaultFunction) {
    const isAsync = defaultFunction[1] ? 'async ' : '';
    const existingName = defaultFunction[2];
    if (existingName) {
      let next = code.replace(
        /\bexport\s+default\s+(async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
        `export ${isAsync}function $2`,
      );
      if (existingName !== componentName) {
        next = addNamedExportSuffix(
          next,
          `export { ${existingName} as ${componentName} };`,
        );
      }
      return next;
    }
    return code.replace(
      /\bexport\s+default\s+(async\s+)?function/,
      `export ${isAsync}function ${componentName}`,
    );
  }

  const defaultClass = code.match(
    /\bexport\s+default\s+class\s+([A-Za-z_$][A-Za-z0-9_$]*)?/,
  );
  if (defaultClass) {
    const existingName = defaultClass[1];
    if (existingName) {
      let next = code.replace(
        /\bexport\s+default\s+class\s+[A-Za-z_$][A-Za-z0-9_$]*/,
        `export class ${existingName}`,
      );
      if (existingName !== componentName) {
        next = addNamedExportSuffix(
          next,
          `export { ${existingName} as ${componentName} };`,
        );
      }
      return next;
    }
    return code.replace(
      /\bexport\s+default\s+class/,
      `export class ${componentName}`,
    );
  }

  const defaultIdentifier = code.match(
    /\bexport\s+default\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*;?/,
  );
  if (defaultIdentifier) {
    const existingName = defaultIdentifier[1];
    const stripped = code.replace(
      /\bexport\s+default\s+[A-Za-z_$][A-Za-z0-9_$]*\s*;?/,
      '',
    );
    return addNamedExportSuffix(
      stripped,
      existingName === componentName
        ? `export { ${componentName} };`
        : `export { ${existingName} as ${componentName} };`,
    );
  }

  if (/\bexport\s+default\s+/.test(code)) {
    return code.replace(
      /\bexport\s+default\s+/,
      `export const ${componentName} = `,
    );
  }

  if (
    new RegExp(
      `\\b(?:const|let|var|function|class)\\s+${escaped}\\b`,
    ).test(code)
  ) {
    return addNamedExportSuffix(code, `export { ${componentName} };`);
  }

  return code;
}

export function sanitizeGeneratedTsx(
  rawCode: string,
  componentName: string,
  options: GeneratedSourceSanitizeOptions = {},
): { ok: boolean; code: string; errors: string[] } {
  let code = extractGeneratedTsxCode(rawCode);
  if (!code) {
    return { ok: false, code: '', errors: ['empty generated source'] };
  }
  code = ensureComponentExport(stripDisallowedImports(code, options), componentName);
  code = injectInterpolateClamp(code);

  const errors: string[] = [];
  if (code.length > MAX_GENERATED_SOURCE_LENGTH) {
    errors.push('generated source is too large');
  }

  const importSources: string[] = [];
  const fromPattern = /\bfrom\s+['"]([^'"]+)['"]/g;
  const sideEffectPattern = /(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g;
  for (const pattern of [fromPattern, sideEffectPattern]) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(code)) !== null) {
      importSources.push(match[1]);
    }
  }
  for (const source of importSources) {
    if (!isAllowedGeneratedImport(source, options)) {
      errors.push(`blocked import source: ${source}`);
    }
  }

  const withoutComments = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

  const blockedPatterns: Array<{ label: string; pattern: RegExp }> = [
    { label: 'require()', pattern: /\brequire\s*\(/ },
    { label: 'dynamic import()', pattern: /\bimport\s*\(/ },
    { label: 'eval()', pattern: /\beval\s*\(/ },
    { label: 'Function()', pattern: /\bFunction\s*\(/ },
    { label: 'new Function', pattern: /\bnew\s+Function\b/ },
    { label: 'fetch()', pattern: /\bfetch\s*\(/ },
    { label: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/ },
    { label: 'WebSocket', pattern: /\bWebSocket\b/ },
    { label: 'child_process', pattern: /\bchild_process\b/ },
    { label: 'process', pattern: /\bprocess\.[A-Za-z_$]/ },
    { label: 'import.meta', pattern: /\bimport\s*\.\s*meta\b/ },
    {
      label: 'global object',
      pattern: /\bglobalThis\b|\bglobal\s*(?:\.|\[)/,
    },
    { label: 'Buffer', pattern: /\bBuffer\s*(?:\.|\(|\[)/ },
    { label: 'EventSource', pattern: /\bEventSource\b/ },
    { label: 'sendBeacon', pattern: /\bsendBeacon\b/ },
    { label: 'Worker', pattern: /\bWorker\b/ },
    { label: 'window global', pattern: /\bwindow\s*[.\[]/ },
    { label: 'document global', pattern: /\bdocument\s*[.\[]/ },
    { label: 'navigator global', pattern: /\bnavigator\s*[.\[]/ },
    { label: 'self global', pattern: /\bself\s*[.\[]/ },
    {
      label: 'bracket-access danger',
      pattern:
        /\[\s*['"](?:fetch|XMLHttpRequest|WebSocket|EventSource|process|require|fs|child_process|vm|http|https|net|os)['"]\s*\]/,
    },
    { label: 'DOM media network', pattern: /\bnew\s+(?:Image|Audio)\b/ },
    { label: 'dangerous HTML', pattern: /\bdangerouslySetInnerHTML\b/ },
  ];
  for (const entry of blockedPatterns) {
    if (entry.pattern.test(withoutComments)) {
      errors.push(`blocked token: ${entry.label}`);
    }
  }
  errors.push(...auditInterpolateCalls(code));
  errors.push(...auditGeneratedAssetReferences(withoutComments));
  errors.push(...auditStrictOfflineSource(withoutComments, options));

  if (!isValidGeneratedComponentName(componentName)) {
    errors.push('invalid component name');
  }
  if (!hasNamedComponentExport(code, componentName)) {
    errors.push(`missing named export ${componentName}`);
  }

  const uniqueErrors = Array.from(new Set(errors));
  return { ok: uniqueErrors.length === 0, code, errors: uniqueErrors };
}
