import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(MODULE_DIR, '..', '..');

const MANIFEST_NAME = 'package.json';
const MAX_MANIFEST_DEPTH = 6;
const SKIP_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  '.cache',
  '.next',
  '.turbo',
  '.vercel',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
]);

export type LibraryCategory =
  | 'maps'
  | 'charts'
  | 'icons'
  | 'shapes'
  | 'animation'
  | 'typography'
  | 'color'
  | 'physics'
  | '3d'
  | 'media'
  | 'data'
  | 'react'
  | 'utilities'
  | 'tooling';

export type LibraryDependencyScope =
  | 'dependencies'
  | 'devDependencies'
  | 'peerDependencies'
  | 'optionalDependencies';

export type InstalledLibrary = {
  name: string;
  version: string;
  installed: boolean;
  workspaces: string[];
  scopes: LibraryDependencyScope[];
  category: LibraryCategory;
  description?: string;
  keywords: string[];
  hasBin: boolean;
  sceneImportable: boolean;
};

export type LibraryInventory = {
  root: string;
  manifestFiles: string[];
  libraries: InstalledLibrary[];
  sceneLibraries: InstalledLibrary[];
  scenePackageNames: string[];
};

type WorkspaceManifest = {
  file: string;
  dir: string;
  workspace: string;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
};

type PackageMetadata = {
  version?: string;
  description?: string;
  keywords?: string[];
  bin?: unknown;
  browser?: unknown;
};

const CATEGORY_RULES: Array<{ category: LibraryCategory; pattern: RegExp }> = [
  { category: 'maps', pattern: /\b(geo|map|maps|topo|topojson|atlas|turf|maplibre|mapbox|leaflet|cesium)\b/i },
  { category: 'charts', pattern: /\b(chart|charts|plot|plots|vega|scale|scales|graph|axis|hierarchy|tree|treemap|sankey|chord|radial|flow)\b/i },
  { category: 'icons', pattern: /\b(icon|icons|lucide|simple-icons|iconify|fontawesome|phosphor|duotone)\b/i },
  { category: 'shapes', pattern: /\b(shape|shapes|path|paths|svg|rough|canvas|konva|fabric|vector|freehand|stroke|brush|pen|draw|drawing)\b/i },
  { category: 'animation', pattern: /\b(motion|animate|animation|animat|spring|noise|transition|transitions|gsap|framer)\b/i },
  { category: 'typography', pattern: /\b(font|fonts|typeface|text|typo|lettering)\b/i },
  { category: 'color', pattern: /\b(color|colors|colour|chroma|palette)\b/i },
  { category: 'physics', pattern: /\b(physics|matter|cannon|rapier|planck|p2)\b/i },
  { category: '3d', pattern: /\b(three|3d|webgl|babylon|cesium|spline)\b/i },
  { category: 'media', pattern: /\b(audio|video|media|ffmpeg|mediabunny|waveform|sound)\b/i },
  { category: 'data', pattern: /\b(data|json|csv|parse|d3)\b/i },
  { category: 'react', pattern: /\b(react|remotion)\b/i },
];

const TOOLING_PATTERN =
  /(^|[-/@])(cli|eslint|prettier|typescript|tsx|vite|vitest|jest|webpack|rollup|esbuild|tailwind|postcss|autoprefixer|dotenv|express|opencode|build|devtools|lint|plugin)([-/@]|$)/i;

let cachedInventory: LibraryInventory | null = null;

function readJsonFile(file: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof key === 'string' && typeof raw === 'string') {
      result[key] = raw;
    }
  }
  return result;
}

function discoverManifestFiles(root: string): string[] {
  const files: string[] = [];
  const visit = (dir: string, depth: number) => {
    if (depth > MAX_MANIFEST_DEPTH) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isFile() && entry.name === MANIFEST_NAME) {
        files.push(path.join(dir, entry.name));
        continue;
      }
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith('.') && entry.name !== '.opencode') continue;
      visit(path.join(dir, entry.name), depth + 1);
    }
  };
  visit(root, 0);
  return files.sort();
}

function workspaceLabel(root: string, dir: string): string {
  const relative = path.relative(root, dir);
  return relative ? relative.split(path.sep).join('/') : '.';
}

function readWorkspaceManifest(root: string, file: string): WorkspaceManifest | null {
  const record = readJsonFile(file);
  if (!record) return null;
  const dir = path.dirname(file);
  return {
    file,
    dir,
    workspace: workspaceLabel(root, dir),
    dependencies: asStringRecord(record.dependencies),
    devDependencies: asStringRecord(record.devDependencies),
    peerDependencies: asStringRecord(record.peerDependencies),
    optionalDependencies: asStringRecord(record.optionalDependencies),
  };
}

function readPackageMetadata(
  root: string,
  workspace: WorkspaceManifest,
  name: string,
): PackageMetadata | null {
  const candidates = [
    path.join(workspace.dir, 'node_modules', name, MANIFEST_NAME),
    path.join(root, 'node_modules', name, MANIFEST_NAME),
    path.join(root, 'dashboard', 'node_modules', name, MANIFEST_NAME),
  ];
  for (const candidate of candidates) {
    const record = readJsonFile(candidate);
    if (!record) continue;
    return {
      version: typeof record.version === 'string' ? record.version : undefined,
      description:
        typeof record.description === 'string' ? record.description : undefined,
      keywords: Array.isArray(record.keywords)
        ? record.keywords.filter(
            (keyword): keyword is string => typeof keyword === 'string',
          )
        : [],
      bin: record.bin,
      browser: record.browser,
    };
  }
  return null;
}

function classifyLibrary(
  name: string,
  metadata: PackageMetadata | null,
  scopes: LibraryDependencyScope[],
  hasBin: boolean,
): LibraryCategory {
  if (name.startsWith('@types/') || TOOLING_PATTERN.test(name)) {
    return 'tooling';
  }

  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(name)) return rule.category;
  }

  const haystack = [
    metadata?.description ?? '',
    ...(metadata?.keywords ?? []),
  ]
    .join(' ')
    .toLowerCase();

  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(haystack)) return rule.category;
  }

  if (
    (scopes.length > 0 && scopes.every((scope) => scope === 'devDependencies')) ||
    hasBin
  ) {
    return 'tooling';
  }

  return 'utilities';
}

function mergeScope(
  existing: LibraryDependencyScope[],
  next: LibraryDependencyScope,
): LibraryDependencyScope[] {
  return existing.includes(next) ? existing : [...existing, next];
}

function buildInventory(root: string): LibraryInventory {
  const manifestFiles = discoverManifestFiles(root);
  const manifests = manifestFiles
    .map((file) => readWorkspaceManifest(root, file))
    .filter((manifest): manifest is WorkspaceManifest => manifest !== null);

  const libraries = new Map<string, InstalledLibrary>();

  const addDependency = (
    workspace: WorkspaceManifest,
    name: string,
    declaredVersion: string,
    scope: LibraryDependencyScope,
  ) => {
    const metadata = readPackageMetadata(root, workspace, name);
    const existing = libraries.get(name);
    const scopes = mergeScope(existing?.scopes ?? [], scope);
    const workspaces = existing
      ? Array.from(new Set([...existing.workspaces, workspace.workspace]))
      : [workspace.workspace];
    const hasBin = Boolean(metadata?.bin ?? existing?.hasBin);
    const category = classifyLibrary(name, metadata, scopes, hasBin);
    const isRootProduction =
      workspace.workspace === '.' && scope === 'dependencies';
    const sceneImportable =
      isRootProduction &&
      !name.startsWith('@types/') &&
      category !== 'tooling';

    libraries.set(name, {
      name,
      version: metadata?.version ?? existing?.version ?? declaredVersion,
      installed: Boolean(metadata) || Boolean(existing?.installed),
      workspaces,
      scopes,
      category,
      description: metadata?.description ?? existing?.description,
      keywords: metadata?.keywords ?? existing?.keywords ?? [],
      hasBin,
      sceneImportable,
    });
  };

  for (const workspace of manifests) {
    for (const [name, version] of Object.entries(workspace.dependencies)) {
      addDependency(workspace, name, version, 'dependencies');
    }
    for (const [name, version] of Object.entries(workspace.devDependencies)) {
      addDependency(workspace, name, version, 'devDependencies');
    }
    for (const [name, version] of Object.entries(workspace.peerDependencies)) {
      addDependency(workspace, name, version, 'peerDependencies');
    }
    for (const [name, version] of Object.entries(workspace.optionalDependencies)) {
      addDependency(workspace, name, version, 'optionalDependencies');
    }
  }

  const all = Array.from(libraries.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const sceneLibraries = all.filter((library) => library.sceneImportable);

  return {
    root,
    manifestFiles,
    libraries: all,
    sceneLibraries,
    scenePackageNames: sceneLibraries.map((library) => library.name),
  };
}

export function getLibraryInventory(
  root: string = PROJECT_ROOT,
): LibraryInventory {
  if (!cachedInventory) {
    cachedInventory = buildInventory(root);
  }
  return cachedInventory;
}

export function getScenePackageNames(): string[] {
  return getLibraryInventory().scenePackageNames;
}

export function isAllowedSceneImport(source: string): boolean {
  if (!source) return false;
  if (source === 'react' || source === 'remotion') return true;
  const packageName = source.startsWith('@')
    ? source.split('/').slice(0, 2).join('/')
    : source.split('/')[0];
  return getScenePackageNames().includes(packageName);
}

const CATEGORY_LABELS: Record<LibraryCategory, string> = {
  maps: 'Maps & geographic data',
  charts: 'Charts, scales & data visualization',
  icons: 'Icons & brand logos',
  shapes: 'SVG shapes, paths & vector geometry',
  animation: 'Motion, transitions & procedural animation',
  typography: 'Typography & fonts',
  color: 'Color science & palette utilities',
  physics: 'Physics & simulation',
  '3d': '3D & WebGL',
  media: 'Audio, video & media',
  data: 'Data parsing & transforms',
  react: 'React & Remotion runtime',
  utilities: 'General utilities',
  tooling: 'Tooling & server-only',
};

function formatLibraryLine(library: InstalledLibrary, includeDescription: boolean): string {
  const description =
    includeDescription && library.description
      ? ` — ${library.description.replace(/\s+/g, ' ').slice(0, 150)}`
      : '';
  return `- \`${library.name}@${library.version}\` [${library.category}]${description}`;
}

export function buildIconAndBrandPrompt(): string {
  const inventory = getLibraryInventory();
  const installed = new Map(
    inventory.libraries.map((library) => [library.name, library]),
  );
  const hasIconify = installed.has('@iconify/react');
  const hasSimpleIcons = installed.has('simple-icons');
  const hasLucide = installed.has('lucide-react');
  const hasPhosphor = installed.has('@phosphor-icons/react');
  const iconPackages = [
    hasIconify ? `\`@iconify/react@${installed.get('@iconify/react')?.version}\`` : '',
    hasSimpleIcons ? `\`simple-icons@${installed.get('simple-icons')?.version}\`` : '',
    hasLucide ? `\`lucide-react@${installed.get('lucide-react')?.version}\`` : '',
    hasPhosphor
      ? `\`@phosphor-icons/react@${installed.get('@phosphor-icons/react')?.version}\``
      : '',
  ].filter(Boolean);

  const lines = [
    '## ICON & BRAND-MARK SYSTEM (mandatory — exact installed packages)',
    iconPackages.length > 0
      ? `Installed icon/brand packages: ${iconPackages.join(', ')}.`
      : 'No icon package was discovered — use inline SVG only as a last resort.',
  ];

  if (hasIconify) {
    lines.push(
      '- PRIMARY ICON SOURCE: `@iconify/react`. Import `{ Icon }` and render real vector icons: `import { Icon } from "@iconify/react";` then `<Icon icon="simple-icons:huawei" width={48} height={48} color={props.accentColor} />`.',
      '- BRAND / STORE / SOCIAL MARKS: always use `simple-icons:*` or `logos:*` exact IDs. Examples: `<Icon icon="simple-icons:huawei" />`, `<Icon icon="logos:google-play-icon" />`, `<Icon icon="logos:apple-app-store" />`, `<Icon icon="logos:whatsapp-icon" />`, `<Icon icon="simple-icons:youtube" />`, `<Icon icon="logos:facebook" />`.',
      '- REFINED UI ICONS: use `solar:*` or `ph:*` Iconify sets for polished product UI: `<Icon icon="solar:book-2-bold-duotone" />`, `<Icon icon="solar:map-point-wave-bold-duotone" />`, `<Icon icon="ph:chart-line-up-duotone" />`, `<Icon icon="ph:device-mobile-speaker-duotone" />`.',
      '- The Iconify runtime resolver is an allowed installed component even though literal external URLs are banned. NEVER hand-write `https://api.iconify.design` or any other URL in scene code.',
      '- NEVER draw a primitive hand-coded SVG icon, shopping bag, crescent, globe, storefront, phone, or company mark when Iconify has the exact icon. Guessed hand-drawn brand marks are a hard failure.',
      '- Use ONE icon family per cluster. Do not mix Iconify brand marks with unrelated hand-drawn approximations inside the same row or card.',
    );
  }

  if (hasLucide) {
    lines.push(
      '- `lucide-react` is installed for crisp generic UI, navigation, tech, and business glyphs. Use it for neutral icons, not for official brand/store marks.',
    );
  }
  if (hasPhosphor) {
    lines.push(
      '- `@phosphor-icons/react` is installed for duotone/multi-weight editorial UI icons. Use `weight="duotone"` for hero card icons and a lighter/regular weight for supporting icons; keep a single icon family per cluster.',
    );
  }
  lines.push(
    '- Prefer an exact Iconify id over a local `SmartIcon` keyword lookup. Use `<SmartIcon query="..." brand />` only when a brand keyword genuinely has no known Iconify id; never use it to replace a known exact mark such as Huawei, Google Play, or the App Store.',
    '- Every icon must be crisp, correctly proportioned, and sized with integer pixels. Never stretch an icon, clip its glyph, or wrap a transparent brand logo in an opaque rectangle.',
  );
  return lines.join('\n');
}

export function buildInstalledLibrariesPrompt(): string {
  const inventory = getLibraryInventory();
  const sceneCategories = new Map<LibraryCategory, InstalledLibrary[]>();
  for (const library of inventory.sceneLibraries) {
    const group = sceneCategories.get(library.category) ?? [];
    group.push(library);
    sceneCategories.set(library.category, group);
  }

  const sceneLines: string[] = [];
  for (const [category, libraries] of Array.from(sceneCategories.entries()).sort(
    ([a], [b]) => a.localeCompare(b),
  )) {
    sceneLines.push(`### ${CATEGORY_LABELS[category]}`);
    for (const library of libraries) {
      sceneLines.push(formatLibraryLine(library, true));
    }
    sceneLines.push('');
  }

  const nonScene = inventory.libraries.filter(
    (library) => !library.sceneImportable,
  );
  const nonSceneByWorkspace = new Map<string, string[]>();
  for (const library of nonScene) {
    for (const workspace of library.workspaces) {
      const group = nonSceneByWorkspace.get(workspace) ?? [];
      group.push(library.name);
      nonSceneByWorkspace.set(workspace, group);
    }
  }

  const nonSceneLines = Array.from(nonSceneByWorkspace.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([workspace, names]) =>
        `- ${workspace}: ${Array.from(new Set(names)).sort().join(', ')}`,
    );

  return [
    '## DYNAMICALLY DISCOVERED INSTALLED LIBRARIES (authoritative inventory)',
    `The host scanned ${inventory.manifestFiles.length} package manifest${inventory.manifestFiles.length === 1 ? '' : 's'} and discovered ${inventory.libraries.length} packages. The following ${inventory.sceneLibraries.length} scene-runtime packages are installed and importable into Remotion scene files:`,
    '',
    ...sceneLines,
    '### Full workspace inventory (installed but NOT importable into scene files)',
    ...nonSceneLines,
    '',
    '## REAL-LIBRARY USAGE & NO-FALLBACK RULE (mandatory)',
    `- Allowed package imports in scene files: ${inventory.scenePackageNames.map((name) => `\`${name}\``).join(', ')}, plus local modules under "./" or "../components/".`,
    '- Search this inventory before drawing anything by hand. If an installed library covers maps/borders, charts, icons, shapes/paths, animation, typography, color, physics, 3D, media, or data, import and use that library. Crude hand-drawn approximations are a failure.',
    '- Prefer the package whose category and description best match the visual job. Never assume a library is unavailable just because it is not named in an example.',
    '- Do not import dashboard-only, server-only, tooling, or Node builtin packages into scene files. Only the scene-runtime package list above is allowed.',
    '- Import each package from its real public entry point and use TypeScript-safe types. Do not invent exports; use the documented API of the installed version.',
    '',
    buildIconAndBrandPrompt(),
  ].join('\n');
}

export function buildSceneImportRule(): string {
  const names = getScenePackageNames();
  return `- Import ONLY from these installed scene packages: ${names
    .map((name) => `"${name}"`)
    .join(', ')}, and local modules under "./" or "../components/". Never import dashboard/server/tooling packages, Node builtins, or transition packages. Local components such as "../components/SceneSfx", "../components/SmartIcon", and "../components/StickmanRig" are allowed. Declare the Props type inline.`;
}
