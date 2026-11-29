import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(MODULE_DIR, '..');

export const MAP_DATASETS_DIR = path.join(PROJECT_ROOT, 'public', 'map-datasets');

const GENERATED_DIR = path.join(PROJECT_ROOT, 'src', 'generated');
const RUNTIME_MODULE_FILE = path.join(GENERATED_DIR, 'mapDatasets.generated.ts');
const RUNTIME_DATA_DIR = path.join(GENERATED_DIR, 'map-datasets');
const SUPPORTED_EXTENSIONS = new Set(['.geojson', '.topojson', '.json']);
const MAX_DATASET_BYTES = 128 * 1024 * 1024;
const MAX_DISCOVERED_FILES = 48;
const MAX_SCAN_DEPTH = 4;
const MAX_PROMPT_DATASETS = 8;
const MAX_DETAILED_DATASETS = 3;
const MAX_CITY_SAMPLES = 24;
const MAX_LAYER_PROPERTY_KEYS = 18;
const MAX_REGION_HINTS = 180;

export type VectorMapFormat = 'geojson' | 'topojson';
export type VectorMapLayerKind = 'borders' | 'roads' | 'cities' | 'other';

export type VectorMapLayer = {
  name: string;
  kind: VectorMapLayerKind;
  geometryTypes: string[];
  featureCount: number;
  propertyKeys: string[];
  sampleNames: string[];
};

export type VectorMapCity = {
  name: string;
  coordinates: [number, number];
};

export type VectorMapProperty = {
  key: string;
  types: string[];
  samples: string[];
};

export type VectorMapDataset = {
  id: string;
  filename: string;
  relativePath: string;
  format: VectorMapFormat;
  size: number;
  updatedAt: number;
  featureCount: number;
  layerCount: number;
  geometryTypes: Record<string, number>;
  bounds: [number, number, number, number] | null;
  layers: VectorMapLayer[];
  properties: VectorMapProperty[];
  cities: VectorMapCity[];
  regionHints: string[];
};

type JsonObject = Record<string, unknown>;

type DatasetCacheEntry = {
  mtimeMs: number;
  size: number;
  dataset: VectorMapDataset;
  data: unknown;
};

type GeoJsonFeature = {
  properties: JsonObject;
  geometry: JsonObject | null;
};

type LayerAccumulator = {
  name: string;
  kind: VectorMapLayerKind;
  featureCount: number;
  geometryTypes: Set<string>;
  propertyKeys: Set<string>;
  sampleNames: string[];
};

type PropertyAccumulator = {
  types: Set<string>;
  samples: string[];
};

const datasetCache = new Map<string, DatasetCacheEntry>();
const LAYER_PROPERTY_KEYS = [
  'layer',
  'layer_name',
  'layername',
  'category',
  'class',
  'featurecla',
  'fclass',
  'highway',
  'place',
  'boundary',
  'admin_level',
  'adminlevel',
  'adm_level',
  'type',
  'TYPE',
  'kind',
];
const NAME_PROPERTY_KEYS = [
  'name',
  'NAME',
  'name_en',
  'name:en',
  'name_local',
  'name_ar',
  'name_arabic',
  'city',
  'town',
  'label',
  'title',
  'place_name',
  'admin',
  'region',
  'country',
  'sovereignt',
  'name_long',
];
const REGION_PROPERTY_KEY_PATTERN =
  /^(?:name|name_|name:|city|town|place|admin|region|province|state|county|country|sovereignt|iso|iso_|gadm|continent)/i;
const BORDER_PATTERN =
  /\b(border|borders|boundary|boundaries|admin|country|countries|region|regions|province|provinces|state|states|district|districts|county|counties|municipal|municipality|coastline|gadm)\b/i;
const ROAD_PATTERN =
  /\b(road|roads|highway|highways|street|streets|route|routes|transport|transportation|network|motorway|trunk|primary|secondary)\b/i;
const CITY_PATTERN =
  /\b(city|cities|place|places|town|towns|village|villages|settlement|settlements|populated|capital|location|locations|point|points)\b/i;
const GENERIC_MATCH_TOKENS = new Set([
  'map',
  'maps',
  'local',
  'offline',
  'vector',
  'dataset',
  'datasets',
  'geojson',
  'topojson',
  'country',
  'countries',
  'border',
  'borders',
  'boundary',
  'boundaries',
  'region',
  'regions',
  'city',
  'cities',
  'road',
  'roads',
  'highway',
  'highways',
  'street',
  'streets',
  'route',
  'routes',
  'network',
  'admin',
  'administrative',
  'location',
  'locations',
  'point',
  'points',
  'line',
  'lines',
  'polygon',
  'polygons',
  'globe',
  'world',
  'the',
  'and',
  'with',
  'from',
  'into',
  'across',
  'through',
  'using',
  'using',
  'for',
  'show',
  'showing',
  'scene',
  'video',
  'motion',
  'graphic',
  'graphics',
]);

function isJsonObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asJsonObject(value: unknown): JsonObject {
  return isJsonObject(value) ? value : {};
}

function asJsonArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isFiniteCoordinatePair(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === 'number' &&
    Number.isFinite(value[0]) &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[1])
  );
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function ensureMapDatasetsDir(): void {
  ensureDir(MAP_DATASETS_DIR);
}

function writeJsonAtomically(file: string, value: unknown): void {
  ensureDir(path.dirname(file));
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value)}\n`, 'utf8');
  fs.renameSync(temp, file);
}

function writeTextAtomically(file: string, value: string): void {
  ensureDir(path.dirname(file));
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, value, 'utf8');
  fs.renameSync(temp, file);
}

function readJsonFile(file: string): unknown | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

function walkCoordinatePairs(
  value: unknown,
  visit: (longitude: number, latitude: number) => void,
): void {
  if (!Array.isArray(value)) return;
  if (isFiniteCoordinatePair(value)) {
    visit(value[0], value[1]);
    return;
  }
  for (const item of value) walkCoordinatePairs(item, visit);
}

function geometryTypesOf(geometry: JsonObject | null): string[] {
  if (!geometry) return [];
  const type = asString(geometry.type);
  if (!type) return [];
  if (type === 'GeometryCollection') {
    const nested = asJsonArray(geometry.geometries)
      .map((item) => asString(asJsonObject(item).type))
      .filter(Boolean);
    return nested.length > 0 ? nested : [type];
  }
  return [type];
}

function geometryTypeKind(type: string): 'polygon' | 'line' | 'point' | 'other' {
  if (/polygon/i.test(type)) return 'polygon';
  if (/line/i.test(type)) return 'line';
  if (/point/i.test(type)) return 'point';
  return 'other';
}

function classifyLayerKind(
  name: string,
  properties: JsonObject,
  geometryTypes: string[],
): VectorMapLayerKind {
  const propertyText = Object.entries(properties)
    .filter(([, value]) => typeof value === 'string' || typeof value === 'number')
    .map(([key, value]) => `${key} ${String(value)}`)
    .join(' ');
  const haystack = `${name} ${propertyText}`;
  if (BORDER_PATTERN.test(haystack)) return 'borders';
  if (ROAD_PATTERN.test(haystack)) return 'roads';
  if (CITY_PATTERN.test(haystack)) return 'cities';
  if (geometryTypes.every((type) => geometryTypeKind(type) === 'polygon')) {
    return 'borders';
  }
  if (geometryTypes.every((type) => geometryTypeKind(type) === 'line')) {
    return 'roads';
  }
  if (geometryTypes.every((type) => geometryTypeKind(type) === 'point')) {
    return 'cities';
  }
  return 'other';
}

function featureName(properties: JsonObject): string {
  for (const key of NAME_PROPERTY_KEYS) {
    const value = properties[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 120);
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function layerNameForFeature(
  feature: GeoJsonFeature,
  fallback: string,
): string {
  const properties = feature.properties;
  for (const key of LAYER_PROPERTY_KEYS) {
    const value = properties[key];
    if (typeof value === 'string' && value.trim()) {
      return `${key}: ${value.trim()}`.slice(0, 80);
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return `${key}: ${value}`;
    }
  }
  const types = geometryTypesOf(feature.geometry);
  const kind = geometryTypeKind(types[0] ?? '');
  if (kind === 'polygon') return `${fallback} polygons`;
  if (kind === 'line') return `${fallback} lines`;
  if (kind === 'point') return `${fallback} points`;
  return fallback;
}

function collectFeature(
  feature: GeoJsonFeature,
  fallbackLayerName: string,
  state: {
    layers: Map<string, LayerAccumulator>;
    properties: Map<string, PropertyAccumulator>;
    geometryTypes: Map<string, number>;
    cities: Map<string, VectorMapCity>;
    regionHints: Set<string>;
    bounds: [number, number, number, number] | null;
  },
): void {
  const properties = feature.properties;
  const geometry = feature.geometry;
  const geometryTypes = geometryTypesOf(geometry);
  const normalizedGeometryTypes = geometryTypes.length > 0 ? geometryTypes : ['Unknown'];
  const layerName = layerNameForFeature(feature, fallbackLayerName);
  const kind = classifyLayerKind(layerName, properties, normalizedGeometryTypes);
  const name = featureName(properties);

  let layer = state.layers.get(layerName);
  if (!layer) {
    layer = {
      name: layerName,
      kind,
      featureCount: 0,
      geometryTypes: new Set(),
      propertyKeys: new Set(),
      sampleNames: [],
    };
    state.layers.set(layerName, layer);
  }
  layer.featureCount += 1;
  for (const type of normalizedGeometryTypes) {
    layer.geometryTypes.add(type);
    state.geometryTypes.set(type, (state.geometryTypes.get(type) ?? 0) + 1);
  }
  if (name && layer.sampleNames.length < 6) layer.sampleNames.push(name);

  for (const [key, value] of Object.entries(properties)) {
    if (layer.propertyKeys.size < MAX_LAYER_PROPERTY_KEYS) layer.propertyKeys.add(key);
    let property = state.properties.get(key);
    if (!property) {
      property = { types: new Set(), samples: [] };
      state.properties.set(key, property);
    }
    const valueType = value === null ? 'null' : typeof value;
    property.types.add(valueType);
    if (
      property.samples.length < 3 &&
      (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    ) {
      const sample = String(value).replace(/\s+/g, ' ').trim().slice(0, 80);
      if (sample) property.samples.push(sample);
    }
    if (
      REGION_PROPERTY_KEY_PATTERN.test(key) &&
      (typeof value === 'string' || typeof value === 'number') &&
      state.regionHints.size < MAX_REGION_HINTS
    ) {
      const hint = String(value).replace(/\s+/g, ' ').trim().slice(0, 80);
      if (hint) state.regionHints.add(hint);
    }
  }

  if (name && state.regionHints.size < MAX_REGION_HINTS) {
    state.regionHints.add(name);
  }

  if (geometry) {
    if (geometryTypeKind(normalizedGeometryTypes[0] ?? '') === 'point') {
      collectCityCoordinates(
        geometry.coordinates,
        name,
        undefined,
        state.cities,
        (longitude, latitude) => {
          state.bounds = expandBounds(state.bounds, longitude, latitude);
        },
      );
    }
    walkCoordinatePairs(geometry.coordinates, (longitude, latitude) => {
      state.bounds = expandBounds(state.bounds, longitude, latitude);
    });
  }
}

function collectCityCoordinates(
  coordinates: unknown,
  name: string,
  transform: { scale: [number, number]; translate: [number, number] } | undefined,
  cities: Map<string, VectorMapCity>,
  visit: (longitude: number, latitude: number) => void,
): void {
  if (!name || cities.size >= 80) return;
  const applyTransform = (pair: [number, number]): [number, number] =>
    transform
      ? [
          pair[0] * transform.scale[0] + transform.translate[0],
          pair[1] * transform.scale[1] + transform.translate[1],
        ]
      : pair;
  const pairs: [number, number][] = [];
  if (isFiniteCoordinatePair(coordinates)) {
    pairs.push(applyTransform([coordinates[0], coordinates[1]]));
  } else if (Array.isArray(coordinates)) {
    for (const item of coordinates) {
      if (isFiniteCoordinatePair(item)) {
        pairs.push(applyTransform([item[0], item[1]]));
        break;
      }
    }
  }
  const first = pairs[0];
  if (!first) return;
  visit(first[0], first[1]);
  const key = `${name}|${first[0].toFixed(4)}|${first[1].toFixed(4)}`;
  if (!cities.has(key)) {
    cities.set(key, { name, coordinates: first });
  }
}

function expandBounds(
  bounds: [number, number, number, number] | null,
  longitude: number,
  latitude: number,
): [number, number, number, number] {
  if (!bounds) return [longitude, latitude, longitude, latitude];
  return [
    Math.min(bounds[0], longitude),
    Math.min(bounds[1], latitude),
    Math.max(bounds[2], longitude),
    Math.max(bounds[3], latitude),
  ];
}

function topoTransform(root: JsonObject):
  | { scale: [number, number]; translate: [number, number] }
  | undefined {
  const transform = asJsonObject(root.transform);
  const scale = transform.scale;
  const translate = transform.translate;
  if (!isFiniteCoordinatePair(scale) || !isFiniteCoordinatePair(translate)) {
    return undefined;
  }
  return { scale: [scale[0], scale[1]], translate: [translate[0], translate[1]] };
}

function collectTopologyBounds(
  root: JsonObject,
  transform: { scale: [number, number]; translate: [number, number] } | undefined,
  visit: (longitude: number, latitude: number) => void,
): void {
  const arcs = asJsonArray(root.arcs);
  for (const rawArc of arcs) {
    if (!Array.isArray(rawArc)) continue;
    let x = 0;
    let y = 0;
    for (const rawPoint of rawArc) {
      if (!isFiniteCoordinatePair(rawPoint)) continue;
      const dx = rawPoint[0];
      const dy = rawPoint[1];
      if (transform) {
        x += dx;
        y += dy;
        visit(x * transform.scale[0] + transform.translate[0], y * transform.scale[1] + transform.translate[1]);
      } else {
        visit(dx, dy);
      }
    }
  }
}

function topoGeometryList(value: unknown): JsonObject[] {
  const object = asJsonObject(value);
  const geometries = asJsonArray(object.geometries);
  if (geometries.length === 0) return Object.keys(object).length > 0 ? [object] : [];
  const result: JsonObject[] = [];
  for (const geometry of geometries) result.push(...topoGeometryList(geometry));
  return result;
}

function inspectGeoJson(root: JsonObject, fallbackName: string): Omit<VectorMapDataset, 'id' | 'filename' | 'relativePath' | 'format' | 'size' | 'updatedAt'> {
  const features: GeoJsonFeature[] = [];
  const rootType = asString(root.type);
  if (rootType === 'FeatureCollection') {
    for (const item of asJsonArray(root.features)) {
      const feature = asJsonObject(item);
      features.push({
        properties: asJsonObject(feature.properties),
        geometry: isJsonObject(feature.geometry) ? feature.geometry : null,
      });
    }
  } else if (rootType === 'Feature') {
    features.push({
      properties: asJsonObject(root.properties),
      geometry: isJsonObject(root.geometry) ? root.geometry : null,
    });
  } else if (rootType) {
    features.push({ properties: {}, geometry: root });
  }

  const state = {
    layers: new Map<string, LayerAccumulator>(),
    properties: new Map<string, PropertyAccumulator>(),
    geometryTypes: new Map<string, number>(),
    cities: new Map<string, VectorMapCity>(),
    regionHints: new Set<string>(),
    bounds: null as [number, number, number, number] | null,
  };
  for (const feature of features) collectFeature(feature, fallbackName, state);
  return finalizeDataset(state, features.length, fallbackName);
}

function inspectTopoJson(root: JsonObject, fallbackName: string): Omit<VectorMapDataset, 'id' | 'filename' | 'relativePath' | 'format' | 'size' | 'updatedAt'> {
  const transform = topoTransform(root);
  const objects = asJsonObject(root.objects);
  const state = {
    layers: new Map<string, LayerAccumulator>(),
    properties: new Map<string, PropertyAccumulator>(),
    geometryTypes: new Map<string, number>(),
    cities: new Map<string, VectorMapCity>(),
    regionHints: new Set<string>(),
    bounds: null as [number, number, number, number] | null,
  };
  let featureCount = 0;

  for (const [objectName, objectValue] of Object.entries(objects)) {
    for (const geometry of topoGeometryList(objectValue)) {
      const properties = asJsonObject(geometry.properties);
      const geometryType = asString(geometry.type);
      const geometryTypes = geometryType ? [geometryType] : ['Unknown'];
      const kind = classifyLayerKind(objectName, properties, geometryTypes);
      const name = featureName(properties);
      featureCount += 1;

      let layer = state.layers.get(objectName);
      if (!layer) {
        layer = {
          name: objectName,
          kind,
          featureCount: 0,
          geometryTypes: new Set(),
          propertyKeys: new Set(),
          sampleNames: [],
        };
        state.layers.set(objectName, layer);
      }
      layer.featureCount += 1;
      for (const type of geometryTypes) {
        layer.geometryTypes.add(type);
        state.geometryTypes.set(type, (state.geometryTypes.get(type) ?? 0) + 1);
      }
      if (name && layer.sampleNames.length < 6) layer.sampleNames.push(name);

      for (const [key, value] of Object.entries(properties)) {
        if (layer.propertyKeys.size < MAX_LAYER_PROPERTY_KEYS) layer.propertyKeys.add(key);
        let property = state.properties.get(key);
        if (!property) {
          property = { types: new Set(), samples: [] };
          state.properties.set(key, property);
        }
        property.types.add(value === null ? 'null' : typeof value);
        if (
          property.samples.length < 3 &&
          (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
        ) {
          const sample = String(value).replace(/\s+/g, ' ').trim().slice(0, 80);
          if (sample) property.samples.push(sample);
        }
        if (
          REGION_PROPERTY_KEY_PATTERN.test(key) &&
          (typeof value === 'string' || typeof value === 'number') &&
          state.regionHints.size < MAX_REGION_HINTS
        ) {
          const hint = String(value).replace(/\s+/g, ' ').trim().slice(0, 80);
          if (hint) state.regionHints.add(hint);
        }
      }

      if (name && state.regionHints.size < MAX_REGION_HINTS) {
        state.regionHints.add(name);
      }
      if (state.regionHints.size < MAX_REGION_HINTS) {
        state.regionHints.add(objectName);
      }

      if (geometryTypeKind(geometryType) === 'point') {
        collectCityCoordinates(
          geometry.coordinates,
          name,
          transform,
          state.cities,
          (longitude, latitude) => {
            state.bounds = expandBounds(state.bounds, longitude, latitude);
          },
        );
      }
    }
  }

  collectTopologyBounds(root, transform, (longitude, latitude) => {
    state.bounds = expandBounds(state.bounds, longitude, latitude);
  });
  return finalizeDataset(state, featureCount, fallbackName);
}

function finalizeDataset(
  state: {
    layers: Map<string, LayerAccumulator>;
    properties: Map<string, PropertyAccumulator>;
    geometryTypes: Map<string, number>;
    cities: Map<string, VectorMapCity>;
    regionHints: Set<string>;
    bounds: [number, number, number, number] | null;
  },
  featureCount: number,
  fallbackName: string,
): Omit<VectorMapDataset, 'id' | 'filename' | 'relativePath' | 'format' | 'size' | 'updatedAt'> {
  const kindOrder: Record<VectorMapLayerKind, number> = {
    borders: 0,
    roads: 1,
    cities: 2,
    other: 3,
  };
  const layers = Array.from(state.layers.values())
    .map<VectorMapLayer>((layer) => ({
      name: layer.name,
      kind: layer.kind,
      geometryTypes: Array.from(layer.geometryTypes).sort(),
      featureCount: layer.featureCount,
      propertyKeys: Array.from(layer.propertyKeys).slice(0, MAX_LAYER_PROPERTY_KEYS),
      sampleNames: layer.sampleNames,
    }))
    .sort(
      (left, right) =>
        kindOrder[left.kind] - kindOrder[right.kind] ||
        right.featureCount - left.featureCount ||
        left.name.localeCompare(right.name),
    );
  const properties = Array.from(state.properties.entries())
    .slice(0, 64)
    .map<VectorMapProperty>(([key, value]) => ({
      key,
      types: Array.from(value.types).sort(),
      samples: value.samples,
    }));
  const cities = Array.from(state.cities.values())
    .sort((left, right) => left.name.localeCompare(right.name))
    .slice(0, 80);
  const regionHints = new Set<string>(state.regionHints);
  if (fallbackName) regionHints.add(fallbackName);
  for (const city of cities.slice(0, 40)) regionHints.add(city.name);
  for (const layer of layers) regionHints.add(layer.name);
  return {
    featureCount,
    layerCount: layers.length,
    geometryTypes: Object.fromEntries(
      Array.from(state.geometryTypes.entries()).sort(([left], [right]) =>
        left.localeCompare(right),
      ),
    ),
    bounds: state.bounds,
    layers,
    properties,
    cities,
    regionHints: Array.from(regionHints).slice(0, MAX_REGION_HINTS),
  };
}

function makeDatasetId(relativePath: string, used: Set<string>): string {
  const stem = relativePath.replace(/\.[^.\\/]+$/, '');
  const base =
    stem
      .replace(/[^A-Za-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'dataset';
  const safeBase = /^[A-Za-z_]/.test(base) ? base : `map_${base}`;
  let candidate = safeBase;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${safeBase}_${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

function discoverFiles(): string[] {
  const files: string[] = [];
  const visit = (dir: string, depth: number): void => {
    if (depth > MAX_SCAN_DEPTH || files.length >= MAX_DISCOVERED_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (files.length >= MAX_DISCOVERED_FILES) return;
      if (entry.name.startsWith('.') && entry.name !== '.gitkeep') continue;
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(target, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!SUPPORTED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      try {
        const stat = fs.statSync(target);
        if (stat.size > 0 && stat.size <= MAX_DATASET_BYTES) files.push(target);
      } catch {
        // Ignore unreadable files; remaining datasets still load.
      }
    }
  };
  visit(MAP_DATASETS_DIR, 0);
  return files;
}

function detectFormat(data: unknown, extension: string): VectorMapFormat | null {
  if (!isJsonObject(data)) return null;
  if (asString(data.type) === 'Topology') return 'topojson';
  if (
    asString(data.type) === 'FeatureCollection' ||
    asString(data.type) === 'Feature' ||
    asString(data.type) === 'GeometryCollection' ||
    /^(?:Point|MultiPoint|LineString|MultiLineString|Polygon|MultiPolygon)$/.test(
      asString(data.type),
    )
  ) {
    return 'geojson';
  }
  if (extension === '.topojson') return 'topojson';
  return null;
}

export function discoverMapDatasets(): VectorMapDataset[] {
  ensureMapDatasetsDir();
  const usedIds = new Set<string>();
  const datasets: VectorMapDataset[] = [];

  for (const file of discoverFiles()) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    const relativePath = path.relative(MAP_DATASETS_DIR, file).split(path.sep).join('/');
    const cached = datasetCache.get(file);
    if (
      cached &&
      cached.mtimeMs === stat.mtimeMs &&
      cached.size === stat.size
    ) {
      usedIds.add(cached.dataset.id);
      datasets.push(cached.dataset);
      continue;
    }

    const data = readJsonFile(file);
    const format = detectFormat(data, path.extname(file).toLowerCase());
    if (!format || !isJsonObject(data)) continue;

    const extension = path.extname(file).toLowerCase();
    const fallbackName = path
      .basename(file, extension)
      .replace(/[-_]+/g, ' ')
      .trim();
    const id = makeDatasetId(relativePath, usedIds);
    const inspected =
      format === 'topojson'
        ? inspectTopoJson(data, fallbackName)
        : inspectGeoJson(data, fallbackName);
    const dataset: VectorMapDataset = {
      id,
      filename: path.basename(file),
      relativePath,
      format,
      size: stat.size,
      updatedAt: stat.mtimeMs,
      ...inspected,
    };
    datasetCache.set(file, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      dataset,
      data,
    });
    datasets.push(dataset);
  }

  for (const file of Array.from(datasetCache.keys())) {
    if (!datasets.some((dataset) => path.join(MAP_DATASETS_DIR, dataset.relativePath) === file)) {
      datasetCache.delete(file);
    }
  }

  return datasets.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

export function listMapDatasets(): VectorMapDataset[] {
  return discoverMapDatasets();
}

function normalizedTokens(value: string): string[] {
  return (value.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter(Boolean);
}

function tokenSetForDataset(dataset: VectorMapDataset): Map<string, number> {
  const tokens = new Map<string, number>();
  const add = (value: string, weight: number) => {
    for (const token of normalizedTokens(value)) {
      if (token.length < 3 || GENERIC_MATCH_TOKENS.has(token)) continue;
      tokens.set(token, Math.max(tokens.get(token) ?? 0, weight));
    }
  };
  add(dataset.filename.replace(/\.[^.]+$/, ''), 2);
  add(dataset.id.replace(/_/g, ' '), 2);
  for (const hint of dataset.regionHints) add(hint, 2);
  for (const city of dataset.cities) add(city.name, 3);
  for (const layer of dataset.layers) add(layer.name, 1);
  return tokens;
}

export function matchMapDatasets(
  requestText: string,
  datasets: VectorMapDataset[] = discoverMapDatasets(),
): VectorMapDataset[] {
  const requestTokens = new Set(
    normalizedTokens(requestText).filter(
      (token) => token.length >= 3 && !GENERIC_MATCH_TOKENS.has(token),
    ),
  );
  if (requestTokens.size === 0) return [];
  const lowerRequest = requestText.toLowerCase();
  const scored = datasets.map((dataset) => {
    const tokens = tokenSetForDataset(dataset);
    let score = 0;
    for (const token of requestTokens) {
      score += tokens.get(token) ?? 0;
    }
    const stem = dataset.filename.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').toLowerCase();
    if (stem.length >= 4 && lowerRequest.includes(stem)) score += 5;
    for (const city of dataset.cities) {
      const cityName = city.name.toLowerCase();
      if (cityName.length >= 4 && lowerRequest.includes(cityName)) score += 4;
    }
    return { dataset, score };
  });
  return scored
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((item) => item.dataset);
}

let runtimeSignature = '';

function removeRuntimeArtifacts(): void {
  try {
    fs.rmSync(RUNTIME_DATA_DIR, { recursive: true, force: true });
  } catch {
    // Best effort cleanup.
  }
  try {
    fs.rmSync(RUNTIME_MODULE_FILE, { force: true });
  } catch {
    // Best effort cleanup.
  }
}

function ensureRuntimeModule(datasets: VectorMapDataset[]): boolean {
  if (datasets.length === 0) {
    if (
      runtimeSignature ||
      fs.existsSync(RUNTIME_MODULE_FILE) ||
      fs.existsSync(RUNTIME_DATA_DIR)
    ) {
      removeRuntimeArtifacts();
      runtimeSignature = '';
    }
    return false;
  }

  const signature = datasets
    .map((dataset) => `${dataset.relativePath}:${dataset.updatedAt}:${dataset.size}`)
    .join('|');
  if (signature === runtimeSignature && fs.existsSync(RUNTIME_MODULE_FILE)) {
    return true;
  }

  ensureDir(RUNTIME_DATA_DIR);
  const expectedFiles = new Set<string>();
  const importLines: string[] = [];
  const registryLines: string[] = [];

  for (let index = 0; index < datasets.length; index += 1) {
    const dataset = datasets[index];
    const cached = datasetCache.get(path.join(MAP_DATASETS_DIR, dataset.relativePath));
    const data = cached?.data ?? readJsonFile(path.join(MAP_DATASETS_DIR, dataset.relativePath));
    if (data === null) continue;
    const fileName = `${dataset.id}.json`;
    expectedFiles.add(fileName);
    writeJsonAtomically(path.join(RUNTIME_DATA_DIR, fileName), data);
    const variable = `dataset${index}`;
    importLines.push(`import ${variable} from "./map-datasets/${fileName}";`);
    registryLines.push(
      `  ${JSON.stringify(dataset.id)}: { id: ${JSON.stringify(dataset.id)}, filename: ${JSON.stringify(dataset.filename)}, format: ${JSON.stringify(dataset.format)}, data: ${variable} as unknown },`,
    );
  }

  try {
    for (const entry of fs.readdirSync(RUNTIME_DATA_DIR, { withFileTypes: true })) {
      if (!entry.isFile() || expectedFiles.has(entry.name)) continue;
      fs.rmSync(path.join(RUNTIME_DATA_DIR, entry.name), { force: true });
    }
  } catch {
    // Best effort cleanup of stale dataset copies.
  }

  const moduleSource = [
    '// AUTO-GENERATED by dashboard/mapDatasets.ts. Do not edit by hand.',
    ...importLines,
    '',
    'export type LocalMapDatasetRuntime = {',
    '  id: string;',
    '  filename: string;',
    '  format: "geojson" | "topojson";',
    '  data: unknown;',
    '};',
    '',
    'export const LOCAL_MAP_DATASETS: Record<string, LocalMapDatasetRuntime> = {',
    ...registryLines,
    '};',
    '',
  ].join('\n');
  writeTextAtomically(RUNTIME_MODULE_FILE, moduleSource);
  runtimeSignature = signature;
  return true;
}

function formatCoordinate(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(4);
}

function boundsText(bounds: VectorMapDataset['bounds']): string {
  if (!bounds) return 'unknown';
  return `[${bounds.map(formatCoordinate).join(', ')}]`;
}

function datasetLayerLines(dataset: VectorMapDataset): string[] {
  if (dataset.layers.length === 0) return ['- layers: none detected'];
  const lines = ['- layers:'];
  for (const layer of dataset.layers) {
    const propertyKeys = layer.propertyKeys.length > 0 ? layer.propertyKeys.join(', ') : 'none';
    const sampleNames =
      layer.sampleNames.length > 0 ? `; sample names: ${layer.sampleNames.join(', ')}` : '';
    lines.push(
      `  - ${layer.name} [${layer.kind}] ${layer.geometryTypes.join('/') || 'Unknown'} — ${layer.featureCount} feature(s); properties: ${propertyKeys}${sampleNames}`,
    );
  }
  return lines;
}

function datasetCityLines(dataset: VectorMapDataset): string[] {
  if (dataset.cities.length === 0) return ['- city point coordinates: none detected'];
  const cities = dataset.cities
    .slice(0, MAX_CITY_SAMPLES)
    .map(
      (city) =>
        `${city.name} [${formatCoordinate(city.coordinates[0])}, ${formatCoordinate(city.coordinates[1])}]`,
    )
    .join('; ');
  return [`- city point coordinates (longitude, latitude): ${cities}`];
}

function datasetPropertyLines(dataset: VectorMapDataset): string[] {
  if (dataset.properties.length === 0) return ['- property keys: none detected'];
  return [
    `- property keys: ${dataset.properties
      .map((property) => property.key)
      .join(', ')}`,
  ];
}

export function buildLocalMapDatasetPrompt(requestText = ''): string {
  const datasets = discoverMapDatasets();
  const runtimeReady = ensureRuntimeModule(datasets);
  if (datasets.length === 0) return '';
  const matches = matchMapDatasets(requestText, datasets);
  const matchedIds = new Set(matches.map((dataset) => dataset.id));
  const detailed = [
    ...matches,
    ...datasets.filter((dataset) => !matchedIds.has(dataset.id)),
  ].slice(0, MAX_DETAILED_DATASETS);
  const detailedIds = new Set(detailed.map((dataset) => dataset.id));
  const inventory = datasets.slice(0, MAX_PROMPT_DATASETS);
  const lines = [
    '## LOCAL VECTOR MAP DATASETS (offline high-detail map engine)',
    `- Host directory: public/map-datasets. Discovered ${datasets.length} GeoJSON/TopoJSON dataset(s).`,
    '- Render a local dataset ONLY when it matches the requested region, country, route, or named cities. When it matches, it OVERRIDES world-atlas, hand-drawn coastlines, and guessed border geometry.',
    '- Never fetch map tiles or read the dataset file at runtime. The host bundles the exact dataset into a local generated module; use only that module and the installed d3-geo/topojson-client libraries.',
    '',
  ];

  if (matches.length > 0) {
    lines.push(
      `MATCHED DATASET${matches.length === 1 ? '' : 'S'}: ${matches
        .map((dataset) => dataset.id)
        .join(', ')}. Use the best match for the requested places.`,
      '',
    );
  } else {
    lines.push(
      'No dataset name/city match was detected from the prompt. If the final scene region clearly matches one of the inventory datasets, use it; otherwise ignore this section.',
      '',
    );
  }

  for (const dataset of detailed) {
    lines.push(
      `### DATASET: ${dataset.id} — map-datasets/${dataset.relativePath}${matchedIds.has(dataset.id) ? ' (MATCH)' : ''}`,
      `- format: ${dataset.format}; features: ${dataset.featureCount}; layers: ${dataset.layerCount}; bounds west/south/east/north: ${boundsText(dataset.bounds)}`,
      ...datasetLayerLines(dataset),
      ...datasetCityLines(dataset),
      ...datasetPropertyLines(dataset),
    );
    if (runtimeReady) {
      lines.push(
        `- runtime module: \`import { LOCAL_MAP_DATASETS } from "./mapDatasets.generated";\``,
        `  then \`const dataset = LOCAL_MAP_DATASETS[${JSON.stringify(dataset.id)}];\` (dataset.data is typed unknown; cast it to the GeoJSON/TopoJSON shape you consume).`,
      );
    }
    lines.push('');
  }

  const otherDatasets = inventory.filter((dataset) => !detailedIds.has(dataset.id));
  if (otherDatasets.length > 0) {
    lines.push('### OTHER AVAILABLE DATASETS');
    for (const dataset of otherDatasets) {
      lines.push(
        `- ${dataset.id} — map-datasets/${dataset.relativePath} — ${dataset.format}, ${dataset.featureCount} feature(s), layers: ${dataset.layers.map((layer) => `${layer.name} [${layer.kind}]`).join(' | ') || 'none'}`,
      );
    }
    lines.push('');
  }

  lines.push(
    '### MANDATORY LOCAL MAP RENDERING CONTRACT',
    '- Use `geoMercator`/`geoNaturalEarth1` + `geoPath` from "d3-geo" to project the exact dataset. Fit the projection to the dataset bounds first, then to the target region; never mirror map geometry for RTL.',
    '- LAYER 1 — FULL ADMINISTRATIVE & REGIONAL BORDERS: render EVERY polygon/multipolygon feature and every detected border/admin layer, including internal region, province, state, and district boundaries. Use a subtle land fill plus crisp border strokes; do not collapse the dataset into one outline.',
    '- LAYER 2 — COMPLETE ROAD & HIGHWAY NETWORK: render every line feature in the detected road/highway/transport layer(s) as clean, subtle background lines beneath borders, cities, and the route. Keep strokes thin and low-opacity; if classes exist, make motorways slightly stronger and local streets fainter. No road labels are required.',
    '- LAYER 3 — CITIES, ANIMATED ROUTE & CAMERA: place city markers at the dataset’s real [longitude, latitude] coordinates, label target cities, and connect target locations with ONE continuous glowing route path animated with pathLength/strokeDashoffset or `evolvePath()` from "@remotion/paths". Drive a smooth camera pan/zoom by wrapping the projected geometry in a `<g transform="translate(...) scale(...)">` whose transform is interpolated with `interpolate()`/`spring()` across `props.durationInFrames`.',
    '- Use the detected layer names/property keys above to select features. If a dataset has no explicit road/city layer, derive those layers from geometry type plus the name/place properties listed.',
    '- Keep the map SVG coordinate system LTR and the map inside the safe zone; the route and city labels must remain readable in every aspect ratio.',
    '- If no local dataset matches the requested region, fall back to the installed world-atlas + topojson-client + d3-geo route described elsewhere; never invent geography.',
    '',
  );

  return lines.join('\n');
}
