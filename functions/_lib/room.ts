import * as Y from 'yjs';
import {
  DATA_VERSION,
  createSeedData,
  parseCountry,
  parseEvent,
} from '../../src/lib/storage';
import type { Country, PersistedData, TimelineEvent } from '../../src/types';
import { DomainError } from './types';

/** 和网页端 store.tsx 的 COUNTRY_PALETTE 保持一致（API 侧不引入 React） */
export const COUNTRY_PALETTE = [
  '#2563eb',
  '#7c3aed',
  '#0284c7',
  '#e11d48',
  '#4f46e5',
  '#0891b2',
  '#ca8a04',
  '#9f1239',
  '#0d9488',
  '#65a30d',
];

export const ROOM_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export interface RoomMeta {
  seeded: boolean;
  seededAt?: string;
  seededBy?: string;
  hasClearPass: boolean;
}

export interface ReadOptions {
  includeDeleted?: boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

function yToPlain(value: unknown): unknown {
  if (value instanceof Y.Map) {
    const out: Record<string, unknown> = {};
    value.forEach((item, key) => {
      out[key] = yToPlain(item);
    });
    return out;
  }
  if (value instanceof Y.Array) return value.toArray().map(yToPlain);
  return value;
}

function recordsOf(map: Y.Map<unknown>): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  map.forEach((value) => {
    const plain = yToPlain(value);
    if (plain && typeof plain === 'object' && !Array.isArray(plain)) {
      out.push(plain as Record<string, unknown>);
    }
  });
  return out;
}

function sortCountries(list: Country[]): Country[] {
  return [...list].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

function sortEvents(list: TimelineEvent[]): TimelineEvent[] {
  return [...list].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

export function loadDoc(binary: Uint8Array | null): Y.Doc {
  const doc = new Y.Doc();
  if (binary && binary.length > 0) Y.applyUpdate(doc, binary);
  return doc;
}

export function readRoom(doc: Y.Doc, options: ReadOptions = {}): PersistedData {
  const countries = recordsOf(doc.getMap('countries'))
    .map((record, index) => parseCountry(record, index))
    .filter((country): country is Country => country !== null);
  const events = recordsOf(doc.getMap('events'))
    .map((record) => parseEvent(record))
    .filter((event): event is TimelineEvent => event !== null);

  const visibleCountries = options.includeDeleted ? countries : countries.filter((c) => !c.deletedAt);
  const visibleEvents = options.includeDeleted ? events : events.filter((e) => !e.deletedAt);

  return {
    version: DATA_VERSION,
    countries: sortCountries(visibleCountries),
    events: sortEvents(visibleEvents),
  };
}

export function readRoomMeta(doc: Y.Doc): RoomMeta {
  const meta = doc.getMap('meta');
  const seededAt = meta.get('seededAt');
  const seededBy = meta.get('seededBy');
  const clearPass = meta.get('clearPassHash');
  return {
    seeded: meta.get('seeded') === true,
    ...(typeof seededAt === 'string' && seededAt ? { seededAt } : {}),
    ...(typeof seededBy === 'string' && seededBy ? { seededBy } : {}),
    hasClearPass: typeof clearPass === 'string' && clearPass !== '',
  };
}

export function isRoomEmpty(doc: Y.Doc): boolean {
  return doc.getMap('countries').size === 0 && doc.getMap('events').size === 0;
}

function fieldsOf(store: Y.Map<unknown>, key: string): Y.Map<unknown> {
  const existing = store.get(key);
  if (existing instanceof Y.Map) return existing;
  const fresh = new Y.Map<unknown>();
  if (existing && typeof existing === 'object') {
    for (const [field, value] of Object.entries(existing as Record<string, unknown>)) {
      fresh.set(field, value);
    }
  }
  store.set(key, fresh);
  return fresh;
}

function writeFields(store: Y.Map<unknown>, key: string, record: Record<string, unknown>): void {
  const fields = fieldsOf(store, key);
  const stale = Array.from(fields.keys()).filter((field) => !(field in record));
  for (const field of stale) fields.delete(field);
  for (const [field, value] of Object.entries(record)) {
    if (value === undefined) fields.delete(field);
    else fields.set(field, value);
  }
}

/** 空房间里由 Agent 写入第一条内容时，标记已播种，避免网页端再灌一遍教材骨架 */
function markSeededIfEmpty(doc: Y.Doc): void {
  const meta = doc.getMap('meta');
  if (meta.get('seeded') === true) return;
  if (!isRoomEmpty(doc)) return;
  meta.set('seeded', true);
  meta.set('seededAt', nowIso());
  meta.set('seededBy', 'agent');
}

export interface MutationResult<T> {
  result: T;
  update: Uint8Array | null;
}

/**
 * 在事务里执行修改，并只把「本次新增的 Yjs 结构」发回房间。
 * 这样即使有人同时在线编辑，也不会把整份旧文档覆盖回去。
 */
export function mutateDoc<T>(doc: Y.Doc, fn: (doc: Y.Doc) => T): MutationResult<T> {
  const before = Y.encodeStateVector(doc);
  let result!: T;
  doc.transact(() => {
    result = fn(doc);
  });
  const after = Y.encodeStateVector(doc);
  const changed = before.length !== after.length || before.some((byte, index) => byte !== after[index]);
  return {
    result,
    update: changed ? Y.encodeStateAsUpdate(doc, before) : null,
  };
}

/* ------------------------------ 事件 ------------------------------ */

export function addEventToDoc(doc: Y.Doc, event: TimelineEvent): TimelineEvent {
  const events = doc.getMap('events');
  if (events.has(event.id)) {
    throw new DomainError(409, 'CONFLICT', `事件 id「${event.id}」已存在。`);
  }
  markSeededIfEmpty(doc);
  writeFields(events, event.id, { ...event });
  return event;
}

export function readEventFromDoc(doc: Y.Doc, eventId: string): TimelineEvent | null {
  const value = doc.getMap('events').get(eventId);
  if (!value) return null;
  const parsed = parseEvent(yToPlain(value));
  return parsed && !parsed.deletedAt ? parsed : null;
}

export function patchEventInDoc(
  doc: Y.Doc,
  eventId: string,
  patch: Record<string, unknown>,
): TimelineEvent {
  const events = doc.getMap('events');
  if (!events.has(eventId)) {
    throw new DomainError(404, 'NOT_FOUND', `事件「${eventId}」不存在。`);
  }
  const fields = fieldsOf(events, eventId);
  if (typeof fields.get('deletedAt') === 'string' && fields.get('deletedAt')) {
    throw new DomainError(404, 'NOT_FOUND', `事件「${eventId}」已被删除。`);
  }
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) fields.delete(field);
    else fields.set(field, value);
  }
  fields.set('updatedAt', nowIso());
  const parsed = parseEvent(yToPlain(fields));
  if (!parsed) throw new DomainError(500, 'INTERNAL_ERROR', '写入后无法解析该事件。');
  return parsed;
}

export function deleteEventInDoc(doc: Y.Doc, eventId: string): void {
  const events = doc.getMap('events');
  if (!events.has(eventId)) {
    throw new DomainError(404, 'NOT_FOUND', `事件「${eventId}」不存在。`);
  }
  const fields = fieldsOf(events, eventId);
  if (typeof fields.get('deletedAt') === 'string' && fields.get('deletedAt')) {
    throw new DomainError(404, 'NOT_FOUND', `事件「${eventId}」已经删除过了。`);
  }
  fields.set('deletedAt', nowIso());
}

/* ------------------------------ 国家分支 ------------------------------ */

export function nextCountryOrder(countries: Country[], side: 'left' | 'right'): number {
  const used = new Set(countries.map((country) => country.order));
  let order = side === 'right' ? 1 : 2;
  while (used.has(order)) order += 2;
  return order;
}

export function addCountryToDoc(doc: Y.Doc, country: Country): Country {
  const countries = doc.getMap('countries');
  if (countries.has(country.id)) {
    throw new DomainError(409, 'CONFLICT', `国家分支 id「${country.id}」已存在。`);
  }
  markSeededIfEmpty(doc);
  writeFields(countries, country.id, { ...country });
  return country;
}

export function readCountryFromDoc(doc: Y.Doc, countryId: string): Country | null {
  const value = doc.getMap('countries').get(countryId);
  if (!value) return null;
  const parsed = parseCountry(yToPlain(value));
  return parsed && !parsed.deletedAt ? parsed : null;
}

export function patchCountryInDoc(
  doc: Y.Doc,
  countryId: string,
  patch: Record<string, unknown>,
): Country {
  const countries = doc.getMap('countries');
  if (!countries.has(countryId)) {
    throw new DomainError(404, 'NOT_FOUND', `国家分支「${countryId}」不存在。`);
  }
  const fields = fieldsOf(countries, countryId);
  if (typeof fields.get('deletedAt') === 'string' && fields.get('deletedAt')) {
    throw new DomainError(404, 'NOT_FOUND', `国家分支「${countryId}」已被删除。`);
  }
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) fields.delete(field);
    else fields.set(field, value);
  }
  const parsed = parseCountry(yToPlain(fields));
  if (!parsed) throw new DomainError(500, 'INTERNAL_ERROR', '写入后无法解析该国家分支。');
  return parsed;
}

export function deleteCountryInDoc(doc: Y.Doc, countryId: string): number {
  const countries = doc.getMap('countries');
  const events = doc.getMap('events');
  if (!countries.has(countryId)) {
    throw new DomainError(404, 'NOT_FOUND', `国家分支「${countryId}」不存在。`);
  }
  const fields = fieldsOf(countries, countryId);
  if (fields.get('isMain') === true) {
    throw new DomainError(400, 'INVALID_TARGET', '主干分支不能删除。');
  }
  const stamp = nowIso();
  fields.set('deletedAt', stamp);
  let removed = 0;
  events.forEach((_value, key) => {
    const eventFields = fieldsOf(events, key);
    if (eventFields.get('countryId') === countryId && !eventFields.get('deletedAt')) {
      eventFields.set('deletedAt', stamp);
      removed += 1;
    }
  });
  return removed;
}

/* ------------------------------ 教材骨架 ------------------------------ */

export function seedRoomInDoc(doc: Y.Doc, force: boolean): PersistedData {
  const countries = doc.getMap('countries');
  const events = doc.getMap('events');
  const hasAny = countries.size > 0 || events.size > 0;
  if (hasAny && !force) {
    throw new DomainError(
      409,
      'CONFLICT',
      '房间里已经有内容。确认要覆盖的话，请传 {"force": true}。',
      { countries: countries.size, events: events.size },
    );
  }

  const seed = createSeedData();
  const stamp = nowIso();
  if (hasAny) {
    countries.forEach((_value, key) => {
      const fields = fieldsOf(countries, key);
      if (!fields.get('deletedAt')) fields.set('deletedAt', stamp);
    });
    events.forEach((_value, key) => {
      const fields = fieldsOf(events, key);
      if (!fields.get('deletedAt')) fields.set('deletedAt', stamp);
    });
  }
  for (const country of seed.countries) writeFields(countries, country.id, { ...country });
  for (const event of seed.events) writeFields(events, event.id, { ...event });

  const meta = doc.getMap('meta');
  meta.set('seeded', true);
  meta.set('seededAt', stamp);
  meta.set('seededBy', 'agent');
  return seed;
}
