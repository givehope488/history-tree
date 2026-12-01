import type { Country, EventLink, TimePrecision, TimeValue, TimelineEvent } from '../../src/types';
import { normalizeTime, parseDateParts, toSortable } from '../../src/lib/time';
import { COUNTRY_PALETTE, nextCountryOrder } from './room';
import { DomainError } from './types';

const PRECISIONS: TimePrecision[] = ['year', 'month', 'day', 'range'];
const MAX_TITLE = 200;
const MAX_DETAIL = 20_000;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;
const MAX_LINKS = 10;
const MAX_LINK_LABEL = 80;
const MAX_NAME = 40;
const MAX_CREATOR = 80;

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError(400, 'VALIDATION_ERROR', '请求体必须是一个 JSON 对象。');
  }
  return value as Record<string, unknown>;
}

function readString(value: unknown, field: string, max: number, required: boolean): string {
  if (value === undefined || value === null) {
    if (required) throw new DomainError(400, 'VALIDATION_ERROR', `${field} 不能为空。`);
    return '';
  }
  if (typeof value !== 'string') {
    throw new DomainError(400, 'VALIDATION_ERROR', `${field} 必须是字符串。`);
  }
  const text = value.trim();
  if (required && !text) throw new DomainError(400, 'VALIDATION_ERROR', `${field} 不能为空。`);
  if (text.length > max) {
    throw new DomainError(400, 'VALIDATION_ERROR', `${field} 太长，最多 ${max} 个字符。`);
  }
  return text;
}

/** Markdown 正文保留首尾缩进，只做类型和长度校验 */
function readDetail(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new DomainError(400, 'VALIDATION_ERROR', 'detail 必须是字符串。');
  }
  if (value.length > MAX_DETAIL) {
    throw new DomainError(400, 'VALIDATION_ERROR', `detail 太长，最多 ${MAX_DETAIL} 个字符。`);
  }
  return value;
}

/** Agent 写入时的添加人显示名；不填默认 "Agent" */
function readCreator(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'Agent';
  if (typeof value !== 'string') {
    throw new DomainError(400, 'VALIDATION_ERROR', 'createdBy 必须是字符串。');
  }
  const text = value.trim().replace(/\s+/g, ' ');
  return (text || 'Agent').slice(0, MAX_CREATOR);
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function readOptionalId(value: unknown, prefix: string): string {
  if (value === undefined || value === null || value === '') return newId(prefix);
  if (typeof value !== 'string') {
    throw new DomainError(400, 'VALIDATION_ERROR', 'id 必须是字符串。');
  }
  const id = value.trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    throw new DomainError(400, 'VALIDATION_ERROR', 'id 只能包含字母、数字、下划线和短横线，最长 128。');
  }
  return id;
}

function normalizeLinks(value: unknown): EventLink[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) {
    throw new DomainError(400, 'VALIDATION_ERROR', 'links 必须是数组。');
  }
  if (value.length > MAX_LINKS) {
    throw new DomainError(400, 'VALIDATION_ERROR', `links 最多 ${MAX_LINKS} 条。`);
  }
  const links: EventLink[] = [];
  value.forEach((item, index) => {
    const record = asRecord(item);
    const url = readString(record.url, `links[${index}].url`, 2_000, true);
    if (!/^https?:\/\//i.test(url)) {
      throw new DomainError(400, 'VALIDATION_ERROR', `links[${index}].url 必须以 http:// 或 https:// 开头。`);
    }
    const label = readString(record.label, `links[${index}].label`, MAX_LINK_LABEL, false);
    links.push({ label, url });
  });
  return links.length > 0 ? links : undefined;
}

function normalizeTags(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) {
    throw new DomainError(400, 'VALIDATION_ERROR', 'tags 必须是字符串数组。');
  }
  const tags = value
    .map((item) => {
      if (typeof item !== 'string') {
        throw new DomainError(400, 'VALIDATION_ERROR', 'tags 里的每一项都必须是字符串。');
      }
      const tag = item.trim();
      if (tag.length > MAX_TAG_LENGTH) {
        throw new DomainError(400, 'VALIDATION_ERROR', `标签「${tag.slice(0, 10)}…」太长，最多 ${MAX_TAG_LENGTH} 字。`);
      }
      return tag;
    })
    .filter((tag) => tag !== '');
  if (tags.length > MAX_TAGS) {
    throw new DomainError(400, 'VALIDATION_ERROR', `tags 最多 ${MAX_TAGS} 个。`);
  }
  return tags.length > 0 ? tags : undefined;
}

function normalizeTimeInput(value: unknown): TimeValue {
  if (typeof value === 'string') {
    const start = value.trim();
    const parts = parseDateParts(start);
    if (!start || !parts) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        `时间「${value}」无法识别。请用 2012-11-08 / 2012-11 / 2012 这类格式。`,
      );
    }
    return normalizeTime({ start, precision: parts.precision, display: '' });
  }

  const record = asRecord(value);
  const start = readString(record.start, 'time.start', 40, true);
  const parts = parseDateParts(start);
  if (!parts) {
    throw new DomainError(400, 'VALIDATION_ERROR', `time.start「${start}」无法识别。`);
  }

  const end = readString(record.end, 'time.end', 40, false);
  if (end && !parseDateParts(end)) {
    throw new DomainError(400, 'VALIDATION_ERROR', `time.end「${end}」无法识别。`);
  }
  if (end && toSortable(end) < toSortable(start)) {
    // normalizeTime 会自动交换，这里不报错，和网页端行为一致
  }

  let precision = record.precision;
  if (precision !== undefined && !PRECISIONS.includes(precision as TimePrecision)) {
    throw new DomainError(400, 'VALIDATION_ERROR', 'time.precision 只能是 year / month / day / range。');
  }
  const resolvedPrecision: TimePrecision = end
    ? 'range'
    : (precision as TimePrecision | undefined) ?? parts.precision;

  if (resolvedPrecision === 'range' && !end) {
    throw new DomainError(400, 'VALIDATION_ERROR', '区间时间（range）需要同时提供 time.end。');
  }

  const display = readString(record.display, 'time.display', 60, false);
  return normalizeTime({
    start,
    end: end || undefined,
    precision: resolvedPrecision,
    display,
  });
}

export function resolveCountry(countries: Country[], ref: unknown): Country {
  if (typeof ref !== 'string' || !ref.trim()) {
    throw new DomainError(400, 'VALIDATION_ERROR', 'countryId 不能为空（可以填国家 id 或名称）。');
  }
  const text = ref.trim();
  const lower = text.toLowerCase();
  const country = countries.find(
    (item) => !item.deletedAt && (item.id === text || item.name === text || item.name.toLowerCase() === lower),
  );
  if (!country) {
    throw new DomainError(400, 'VALIDATION_ERROR', `找不到国家「${text}」。`, {
      availableCountries: countries
        .filter((item) => !item.deletedAt)
        .map((item) => ({ id: item.id, name: item.name })),
    });
  }
  return country;
}

export interface NewEventInput {
  id?: unknown;
  title: unknown;
  countryId: unknown;
  time: unknown;
  detail?: unknown;
  links?: unknown;
  tags?: unknown;
  createdBy?: unknown;
}

export function normalizeNewEvent(raw: unknown, countries: Country[]): TimelineEvent {
  const record = asRecord(raw);
  const title = readString(record.title, 'title', MAX_TITLE, true);
  const country = resolveCountry(countries, record.countryId);
  const time = normalizeTimeInput(record.time);
  const detail = readDetail(record.detail);
  const links = normalizeLinks(record.links);
  const tags = normalizeTags(record.tags);
  const stamp = new Date().toISOString();

  return {
    id: readOptionalId(record.id, 'e'),
    title,
    countryId: country.id,
    detail,
    ...(links ? { links } : {}),
    ...(tags ? { tags } : {}),
    time,
    source: 'agent',
    createdBy: readCreator(record.createdBy),
    createdAt: stamp,
    updatedAt: stamp,
  };
}

/** 只处理请求里出现的字段；null 表示清空可选字段 */
export function normalizeEventPatch(raw: unknown, countries: Country[]): Record<string, unknown> {
  const record = asRecord(raw);
  const patch: Record<string, unknown> = {};
  let touched = false;

  if ('title' in record) {
    patch.title = readString(record.title, 'title', MAX_TITLE, true);
    touched = true;
  }
  if ('countryId' in record) {
    patch.countryId = resolveCountry(countries, record.countryId).id;
    touched = true;
  }
  if ('time' in record) {
    patch.time = normalizeTimeInput(record.time);
    touched = true;
  }
  if ('detail' in record) {
    if (record.detail === null) patch.detail = undefined;
    else patch.detail = readDetail(record.detail);
    touched = true;
  }
  if ('links' in record) {
    patch.links = record.links === null ? undefined : normalizeLinks(record.links);
    touched = true;
  }
  if ('tags' in record) {
    patch.tags = record.tags === null ? undefined : normalizeTags(record.tags);
    touched = true;
  }

  if (!touched) {
    throw new DomainError(400, 'VALIDATION_ERROR', '没有可修改的字段。支持 title / countryId / time / detail / links / tags。');
  }
  return patch;
}

export function normalizeNewCountry(raw: unknown, countries: Country[]): Country {
  const record = asRecord(raw);
  const name = readString(record.name, 'name', MAX_NAME, true);
  if (countries.some((country) => !country.deletedAt && country.name.toLowerCase() === name.toLowerCase())) {
    throw new DomainError(409, 'CONFLICT', `国家分支「${name}」已经存在。`);
  }

  let color = '';
  if (record.color !== undefined && record.color !== null && record.color !== '') {
    if (typeof record.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(record.color.trim())) {
      throw new DomainError(400, 'VALIDATION_ERROR', 'color 必须是 #RRGGBB 格式。');
    }
    color = record.color.trim();
  } else {
    color = COUNTRY_PALETTE[countries.length % COUNTRY_PALETTE.length];
  }

  let side: 'left' | 'right' = 'right';
  if (record.side !== undefined && record.side !== null) {
    if (record.side !== 'left' && record.side !== 'right') {
      throw new DomainError(400, 'VALIDATION_ERROR', 'side 只能是 left 或 right。');
    }
    side = record.side;
  }

  return {
    id: readOptionalId(record.id, 'c'),
    name,
    color,
    order: nextCountryOrder(countries, side),
  };
}

export function normalizeCountryPatch(
  raw: unknown,
  countries: Country[],
  current: Country,
): Record<string, unknown> {
  const record = asRecord(raw);
  const patch: Record<string, unknown> = {};
  let touched = false;

  if ('name' in record) {
    const name = readString(record.name, 'name', MAX_NAME, true);
    if (
      countries.some(
        (country) =>
          country.id !== current.id &&
          !country.deletedAt &&
          country.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      throw new DomainError(409, 'CONFLICT', `国家分支「${name}」已经存在。`);
    }
    patch.name = name;
    touched = true;
  }
  if ('color' in record) {
    if (typeof record.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(record.color.trim())) {
      throw new DomainError(400, 'VALIDATION_ERROR', 'color 必须是 #RRGGBB 格式。');
    }
    patch.color = record.color.trim();
    touched = true;
  }
  if ('order' in record) {
    const order = Number(record.order);
    if (!Number.isInteger(order) || order < 0 || order > 9_999) {
      throw new DomainError(400, 'VALIDATION_ERROR', 'order 必须是 0–9999 的整数。');
    }
    patch.order = order;
    touched = true;
  }

  if (!touched) {
    throw new DomainError(400, 'VALIDATION_ERROR', '没有可修改的字段。支持 name / color / order。');
  }
  return patch;
}

export function normalizeRoomId(value: string | undefined): string {
  const roomId = (value ?? '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(roomId)) {
    throw new DomainError(
      400,
      'VALIDATION_ERROR',
      '房间号只能包含字母、数字、下划线和短横线，最长 128。网页端链接里 #/b/ 后面的那串就是房间号。',
    );
  }
  return roomId;
}
