import {
  DEFAULT_COLUMNS,
  isNativeColumn,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  NATIVE_COLUMN_BY_KEY,
  OPTION_COLORS,
} from './contracts';
import type {
  BoardSettings,
  Column,
  ConfigChange,
  Density,
  Filter,
  Grouping,
  OptionColorKey,
  Preferences,
  Property,
  PropertyType,
  SortRule,
  TagColorRule,
  View,
} from './contracts';
import { readProperty, writeProperty } from './extra';
import { DEFAULT_GLOBAL_PREFERENCES } from './global-preferences';
import type { Language } from './i18n';
import { createStarterDefaults } from './view-defaults';

export const SCHEMA_PREF = 'extensions.zotero-bases.schema.v1';
export const VIEWS_PREF = 'extensions.zotero-bases.views.v1';
export const TAG_COLORS_PREF = 'extensions.zotero-bases.tagColors.v1';

export interface Prefs {
  get(name: string, global: true): unknown;
  set(name: string, value: string, global: true): void;
  registerObserver(name: string, listener: () => void, global: true): symbol;
  unregisterObserver(id: symbol): void;
}

type Validate = (property: Property) => Property;
type TagColorChange = Extract<ConfigChange, { kind: 'set-tag-color' }>;
type SchemaChange = Exclude<ConfigChange, { kind: 'views' } | TagColorChange>;
type ExtraEdit = (extra: string) => string;

const propertyTypes: Record<PropertyType, true> = {
  text: true,
  number: true,
  checkbox: true,
  rating: true,
  url: true,
  date: true,
  'single-select': true,
  'multi-select': true,
};
const operators: readonly string[] = [
  'contains',
  'equals',
  'notContains',
  'notEquals',
  'gt',
  'lt',
  'gte',
  'lte',
  'has',
  'missing',
  'before',
  'after',
  'withinDays',
];

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parse(raw: unknown): unknown {
  if (typeof raw !== 'string') return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function columnName(value: unknown): value is string {
  return typeof value === 'string' && !!value && value !== 'property:';
}

function propertyColumn(value: unknown): value is `property:${string}` {
  return typeof value === 'string' && /^property:.+/u.test(value);
}

function column(value: unknown): value is Column {
  return isNativeColumn(value) || propertyColumn(value);
}

function validFilter(value: unknown): boolean {
  return (
    object(value) &&
    columnName(value.column) &&
    typeof value.operator === 'string' &&
    operators.includes(value.operator) &&
    typeof value.value === 'string'
  );
}

function filter(value: unknown): value is Filter {
  return validFilter(value) && object(value) && column(value.column);
}

function filterLogic(value: unknown): value is 'and' | 'or' {
  return value === 'and' || value === 'or';
}

function validFilterGroup(value: unknown): boolean {
  return (
    object(value) &&
    filterLogic(value.logic) &&
    Array.isArray(value.filters) &&
    value.filters.every(validFilter)
  );
}

function filters(value: readonly unknown[]): Filter[] {
  return value.filter(filter).map(({ column, operator, value }) => ({ column, operator, value }));
}

function filterGroups(value: unknown): NonNullable<View['filterGroups']> | undefined {
  if (!Array.isArray(value)) return undefined;
  const groups: NonNullable<View['filterGroups']>[number][] = [];
  for (const group of value) {
    if (!object(group) || !filterLogic(group.logic) || !Array.isArray(group.filters))
      return undefined;
    groups.push({ logic: group.logic, filters: filters(group.filters) });
  }
  return groups;
}

function validGrouping(value: unknown): boolean {
  if (!object(value) || !columnName(value.column) || !isDirection(value.direction)) return false;
  if (value.column === 'tags') return typeof value.tag === 'string' && !!value.tag.trim();
  if (value.column === 'collections')
    return typeof value.collection === 'string' && !!value.collection.trim();
  if (isNativeColumn(value.column)) {
    const kind = NATIVE_COLUMN_BY_KEY[value.column].grouping;
    return !!kind && kind !== 'member';
  }
  return true;
}

function grouping(value: unknown): Grouping | undefined {
  if (
    !validGrouping(value) ||
    !object(value) ||
    !column(value.column) ||
    !isDirection(value.direction)
  )
    return undefined;
  const { column: key, direction } = value;
  if (key === 'tags') return { column: key, tag: value.tag as string, direction };
  if (key === 'collections')
    return { column: key, collection: value.collection as string, direction };
  return { column: key, direction } as Grouping;
}

function isDirection(value: unknown): value is Grouping['direction'] {
  return value === 'asc' || value === 'desc';
}

function validSort(value: unknown): value is { column: string; direction: Grouping['direction'] } {
  return object(value) && columnName(value.column) && isDirection(value.direction);
}

function sortRules(value: Record<string, unknown>): SortRule[] {
  // Sort migration is permissive even in otherwise strict portable snapshots.
  if (!Object.hasOwn(value, 'sorts')) {
    const { sort } = value;
    return validSort(sort) && column(sort.column)
      ? [{ column: sort.column, direction: sort.direction }]
      : [];
  }
  if (!Array.isArray(value.sorts)) return [];
  const sorts: SortRule[] = [];
  for (const rule of value.sorts) {
    if (!validSort(rule)) return [];
    if (column(rule.column)) sorts.push({ column: rule.column, direction: rule.direction });
  }
  return sorts;
}

function validDensity(value: unknown): value is Density {
  return value === 'compact' || value === 'comfortable' || value === 'wrap';
}

function columnWidths(value: unknown): NonNullable<View['columnWidths']> | undefined {
  if (!object(value)) return undefined;
  const widths: Record<string, number> = {};
  for (const [key, width] of Object.entries(value)) {
    if (!columnName(key) || typeof width !== 'number' || !Number.isFinite(width)) return undefined;
    if (!column(key)) continue;
    if (width < MIN_COLUMN_WIDTH || width > MAX_COLUMN_WIDTH) return undefined;
    widths[key] = width;
  }
  return widths;
}

function boardSettings(value: unknown): BoardSettings | undefined {
  if (!object(value)) return undefined;
  const { laneField, cardFields, hideEmptyLanes, collapsedLanes } = value;
  if (
    (laneField !== undefined && !propertyColumn(laneField)) ||
    !Array.isArray(cardFields) ||
    !cardFields.every(column) ||
    typeof hideEmptyLanes !== 'boolean' ||
    !Array.isArray(collapsedLanes) ||
    !collapsedLanes.every((id) => typeof id === 'string')
  )
    return undefined;
  return {
    ...(laneField !== undefined && { laneField }),
    cardFields,
    hideEmptyLanes,
    collapsedLanes,
  };
}

function view(value: unknown, strict = false): View | undefined {
  if (
    !object(value) ||
    typeof value.id !== 'string' ||
    !value.id ||
    typeof value.name !== 'string' ||
    typeof value.scope !== 'string' ||
    !value.scope
  ) {
    return undefined;
  }
  const group = grouping(value.group);
  const density = validDensity(value.density) ? value.density : undefined;
  const widths = columnWidths(value.columnWidths);
  const layout =
    value.layout === 'table' ||
    value.layout === 'board' ||
    value.layout === 'digest' ||
    value.layout === 'gallery'
      ? value.layout
      : undefined;
  const logic = filterLogic(value.filterLogic) ? value.filterLogic : undefined;
  const groups = filterGroups(value.filterGroups);
  const quickFilters = Array.isArray(value.quickFilters) ? filters(value.quickFilters) : undefined;
  const gallerySize =
    value.gallerySize === 'S' || value.gallerySize === 'M' || value.gallerySize === 'L'
      ? value.gallerySize
      : undefined;
  const hideAbstracts = typeof value.hideAbstracts === 'boolean' ? value.hideAbstracts : undefined;
  const hideReadingProgress =
    typeof value.hideReadingProgress === 'boolean' ? value.hideReadingProgress : undefined;
  const board = boardSettings(value.board);
  const frozenCount =
    typeof value.frozenCount === 'number' &&
    Number.isSafeInteger(value.frozenCount) &&
    value.frozenCount >= 0
      ? value.frozenCount
      : undefined;
  const columns = Array.isArray(value.columns) ? value.columns.filter(column) : DEFAULT_COLUMNS;
  if (
    strict &&
    (!Array.isArray(value.columns) ||
      !value.columns.every(columnName) ||
      !Array.isArray(value.filters) ||
      !value.filters.every(validFilter) ||
      (value.filterLogic !== undefined && !logic) ||
      (value.filterGroups !== undefined &&
        (!Array.isArray(value.filterGroups) || !value.filterGroups.every(validFilterGroup))) ||
      (value.quickFilters !== undefined &&
        (!Array.isArray(value.quickFilters) || !value.quickFilters.every(validFilter))) ||
      (value.gallerySize !== undefined && !gallerySize) ||
      (value.hideAbstracts !== undefined && hideAbstracts === undefined) ||
      (value.hideReadingProgress !== undefined && hideReadingProgress === undefined) ||
      (value.group !== undefined && !validGrouping(value.group)) ||
      (value.density !== undefined && !density) ||
      (value.columnWidths !== undefined && !widths) ||
      (value.frozenCount !== undefined && frozenCount === undefined) ||
      (value.layout !== undefined && !layout) ||
      (value.board !== undefined && !board))
  )
    return undefined;
  return {
    id: value.id,
    name: value.name,
    scope: value.scope,
    columns:
      Array.isArray(value.columns) && value.columns.length && !columns.length
        ? DEFAULT_COLUMNS
        : columns,
    sorts: sortRules(value),
    filters: Array.isArray(value.filters) ? filters(value.filters) : [],
    ...(logic ? { filterLogic: logic } : {}),
    ...(groups ? { filterGroups: groups } : {}),
    ...(quickFilters ? { quickFilters } : {}),
    ...(gallerySize ? { gallerySize } : {}),
    ...(hideAbstracts !== undefined ? { hideAbstracts } : {}),
    ...(hideReadingProgress !== undefined ? { hideReadingProgress } : {}),
    ...(group ? { group } : {}),
    ...(density ? { density } : {}),
    ...(widths ? { columnWidths: widths } : {}),
    ...(frozenCount !== undefined ? { frozenCount } : {}),
    ...(layout ? { layout } : {}),
    ...(board ? { board } : {}),
  };
}

function keyID(key: string): string {
  return key.trim().normalize('NFC').toLowerCase();
}

function propertyType(value: unknown): value is PropertyType {
  return typeof value === 'string' && Object.hasOwn(propertyTypes, value);
}

function property(raw: unknown, validate: Validate): Property | undefined {
  if (!object(raw)) return undefined;
  const { key, type, options, optionColors } = raw;
  if (
    typeof key !== 'string' ||
    !propertyType(type) ||
    (options !== undefined &&
      (!Array.isArray(options) || !options.every((option) => typeof option === 'string'))) ||
    (optionColors !== undefined && !object(optionColors))
  )
    return undefined;
  try {
    return validate({ key, type, options, optionColors: optionColors as Property['optionColors'] });
  } catch {
    return undefined;
  }
}

function tagColorKind(value: unknown): value is TagColorRule['kind'] {
  return value === 'tag' || value === 'prefix';
}

function tagColorKey(value: unknown): value is OptionColorKey {
  return typeof value === 'string' && (OPTION_COLORS as readonly string[]).includes(value);
}

export function decodeTagColors(value: unknown): TagColorRule[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rules: TagColorRule[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (
      !object(raw) ||
      !tagColorKind(raw.kind) ||
      !tagColorKey(raw.color) ||
      typeof raw.name !== 'string'
    )
      return undefined;
    const name = raw.name.trim().normalize('NFC');
    const key = `${raw.kind}:${name}`;
    if (!name || seen.has(key)) return undefined;
    seen.add(key);
    rules.push({ kind: raw.kind, name, color: raw.color });
  }
  return rules;
}

/** A malformed remote record must not be applied as a partial library configuration. */
export function decodeSyncSnapshot(value: unknown, validate: Validate) {
  if (
    !object(value) ||
    !Array.isArray(value.schema) ||
    !Array.isArray(value.views) ||
    !value.views.length
  )
    return undefined;
  const schema: Property[] = [];
  const keys = new Set<string>();
  for (const raw of value.schema) {
    const decoded = property(raw, validate);
    if (!decoded || keys.has(keyID(decoded.key))) return undefined;
    keys.add(keyID(decoded.key));
    schema.push(decoded);
  }
  const views: View[] = [];
  const ids = new Set<string>();
  for (const raw of value.views) {
    const decoded = view(raw, true);
    if (!decoded || ids.has(decoded.id)) return undefined;
    ids.add(decoded.id);
    views.push(decoded);
  }
  return { schema, views };
}

export function createConfig(
  prefs: Prefs,
  initialScope: () => string,
  validate: Validate,
  {
    initializeDefault = true,
    language = 'en',
    density = DEFAULT_GLOBAL_PREFERENCES.defaultDensity,
  }: { initializeDefault?: boolean; language?: Language; density?: Density } = {},
) {
  function views(value: unknown, active: unknown): Pick<Preferences, 'views' | 'active'> {
    const byID = new Map<string, View>();
    if (Array.isArray(value)) {
      for (const raw of value) {
        const decoded = view(raw);
        if (decoded) byID.set(decoded.id, decoded);
      }
    }
    if (!byID.size) {
      byID.set('default', {
        id: 'default',
        name: 'Default',
        scope: initialScope(),
        columns: DEFAULT_COLUMNS,
        sorts: [{ column: 'title', direction: 'asc' }],
        filters: [],
      });
    }
    const list = [...byID.values()];
    return {
      views: list,
      active: typeof active === 'string' && byID.has(active) ? active : list[0]!.id,
    };
  }

  function writeViews(settings: Pick<Preferences, 'views' | 'active'>): void {
    prefs.set(VIEWS_PREF, JSON.stringify(views(settings.views, settings.active)), true);
  }

  // Any saved value belongs to the user, even if the legacy decoder falls back.
  if (
    initializeDefault &&
    prefs.get(SCHEMA_PREF, true) === undefined &&
    prefs.get(VIEWS_PREF, true) === undefined
  ) {
    const starter = createStarterDefaults(language, density, initialScope());
    const schema = starter.properties.map((property) => validate(property));
    prefs.set(SCHEMA_PREF, JSON.stringify(schema), true);
    writeViews(starter);
  }

  function readProperties(): readonly Property[] {
    const rawSchema = parse(prefs.get(SCHEMA_PREF, true));
    const properties = new Map<string, Property>();
    if (Array.isArray(rawSchema)) {
      for (const raw of rawSchema) {
        const decoded = property(raw, validate);
        if (decoded) properties.set(keyID(decoded.key), decoded);
      }
    }
    return [...properties.values()];
  }

  function readTagColors(): TagColorRule[] | undefined {
    return decodeTagColors(parse(prefs.get(TAG_COLORS_PREF, true)));
  }

  function writeTagColors(rules: readonly TagColorRule[]): void {
    prefs.set(TAG_COLORS_PREF, JSON.stringify(rules), true);
  }

  function setTagColor({ target, name: raw, color }: TagColorChange): void {
    const name = typeof raw === 'string' && raw.trim().normalize('NFC');
    if (!name || !tagColorKind(target) || (color !== undefined && !tagColorKey(color))) {
      throw new Error('Invalid tag color rule');
    }
    const rules = readTagColors() ?? [];
    const index = rules.findIndex((rule) => rule.kind === target && rule.name === name);
    if (rules[index]?.color === color) return;
    if (color === undefined) rules.splice(index, 1);
    else if (index === -1) rules.push({ kind: target, name, color });
    else rules[index] = { kind: target, name, color };
    writeTagColors(rules);
  }

  return {
    readProperties,
    settings(): Preferences {
      const saved = parse(prefs.get(VIEWS_PREF, true));
      const tagColors = readTagColors();
      return {
        properties: readProperties(),
        ...(object(saved) ? views(saved.views, saved.active) : views([], null)),
        ...(tagColors !== undefined && { tagColors }),
      };
    },
    writeViews,
    setTagColor,
    writeTagColors,
    applySync(snapshot: {
      readonly schema: readonly Property[];
      readonly views: readonly View[];
    }): void {
      const saved = parse(prefs.get(VIEWS_PREF, true));
      prefs.set(SCHEMA_PREF, JSON.stringify(snapshot.schema), true);
      prefs.set(
        VIEWS_PREF,
        JSON.stringify(views(snapshot.views, object(saved) ? saved.active : undefined)),
        true,
      );
    },
    writeSchema(properties: readonly Property[]): void {
      prefs.set(SCHEMA_PREF, JSON.stringify(properties), true);
    },
  };
}

export function changeSchema(
  properties: readonly Property[],
  change: SchemaChange,
  validate: Validate,
): { properties: readonly Property[]; edit?: ExtraEdit } {
  const key = keyID(change.kind === 'define' ? change.property.key : change.key);
  const index = properties.findIndex((property) => keyID(property.key) === key);
  const previous = properties[index];
  if (change.kind === 'define') {
    const property = validate(change.property);
    if (!previous) return { properties: [...properties, property] };
    if (property.type !== previous.type) throw new Error('Property type cannot change');
    // Extending a definition must not replace separately edited colors from a stale view.
    const { options, type } = property;
    const optionColors: Partial<Record<string, OptionColorKey>> = Object.create(null);
    let hasColors = false;
    if (options && previous.optionColors) {
      for (const option of options) {
        if (!Object.hasOwn(previous.optionColors, option)) continue;
        optionColors[option] = previous.optionColors[option];
        hasColors = true;
      }
    }
    const updated: Property = {
      key: previous.key,
      type,
      ...(options && { options }),
      ...(hasColors && { optionColors }),
    };
    return {
      properties: properties.map((current, i) => (i === index ? updated : current)),
    };
  }
  if (!previous) throw new Error('Property no longer exists');
  if (change.kind === 'delete-property') {
    return {
      properties: properties.filter((_, i) => i !== index),
      ...(change.clean && { edit: (extra: string) => writeProperty(extra, previous, null) }),
    };
  }

  const option = (change.kind === 'rename-option' ? change.previous : change.option)
    .trim()
    .normalize('NFC');
  const optionIndex = previous.options?.indexOf(option) ?? -1;
  if (optionIndex < 0 || !previous.options) throw new Error('Option no longer exists');
  const optionColors: Partial<Record<string, OptionColorKey>> = Object.assign(
    Object.create(null),
    previous.optionColors,
  );
  const color = optionColors[option];
  delete optionColors[option];
  if (change.kind === 'set-option-color') {
    if (change.color !== undefined) optionColors[option] = change.color;
    const updated = validate({ ...previous, optionColors });
    return { properties: properties.map((current, i) => (i === index ? updated : current)) };
  }

  const options = [...previous.options];
  const next = change.kind === 'rename-option' ? change.next.trim().normalize('NFC') : null;
  if (change.kind === 'rename-option') options[optionIndex] = change.next;
  else options.splice(optionIndex, 1);
  if (next !== null && color !== undefined) optionColors[next] = color;
  const updated = validate({ ...previous, options, optionColors });
  const edit: ExtraEdit = (extra) => {
    const value = readProperty(extra, previous);
    if (Array.isArray(value) && value.includes(option)) {
      const replaced =
        next === null
          ? value.filter((part) => part !== option)
          : value.map((part) => (part === option ? next : part));
      return writeProperty(extra, updated, replaced);
    }
    return value === option ? writeProperty(extra, updated, next) : extra;
  };
  return {
    properties: properties.map((current, i) => (i === index ? updated : current)),
    ...((change.kind === 'rename-option' ? next !== option : change.clean) && { edit }),
  };
}
