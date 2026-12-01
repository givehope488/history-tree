import type { PersistedData, TimelineEvent } from '../../src/types';
import { formatDisplay, timeKey, toSortable } from '../../src/lib/time';

function creatorOf(event: TimelineEvent): string {
  const name = (event.createdBy ?? '').trim();
  if (name) return name;
  if (event.source === 'textbook') return '教材';
  if (event.source === 'agent') return 'Agent';
  return '未记录';
}

/**
 * 给 LLM 读的紧凑 Markdown：按时间分组，事件带 id、国家、标签、链接。
 * 比原始 JSON 省 token，也保留了后续 PATCH / DELETE 需要的 eventId。
 */
export function roomToMarkdown(
  data: PersistedData,
  roomId: string,
  options: { includeDetail?: boolean } = {},
): string {
  const includeDetail = options.includeDetail !== false;
  const countryById = new Map(data.countries.map((country) => [country.id, country]));
  const countryOrder = new Map(data.countries.map((country) => [country.id, country.order]));

  const groups = new Map<string, TimelineEvent[]>();
  for (const event of data.events) {
    const key = timeKey(event.time);
    const list = groups.get(key);
    if (list) list.push(event);
    else groups.set(key, [event]);
  }

  const sortedGroups = [...groups.entries()].sort((a, b) => {
    const left = toSortable(a[1][0]?.time.start);
    const right = toSortable(b[1][0]?.time.start);
    return left - right || a[0].localeCompare(b[0]);
  });

  const lines: string[] = [
    '# 历史事件树状图',
    '',
    `- 房间：\`${roomId}\``,
    `- 事件：${data.events.length} 个`,
    `- 国家分支：${data.countries.length} 条`,
    `- 导出时间：${new Date().toISOString()}`,
    '',
  ];

  if (data.events.length === 0) {
    lines.push('这个房间还没有事件。');
    return `${lines.join('\n')}\n`;
  }

  for (const [, events] of sortedGroups) {
    const sorted = [...events].sort(
      (a, b) =>
        (countryOrder.get(a.countryId) ?? 999) - (countryOrder.get(b.countryId) ?? 999) ||
        a.id.localeCompare(b.id),
    );
    lines.push(`## ${formatDisplay(sorted[0]!.time)}`, '');

    for (const event of sorted) {
      const country = countryById.get(event.countryId);
      lines.push(`### ${event.title || '（未命名事件）'}`);
      lines.push(`- 事件 id：\`${event.id}\``);
      lines.push(`- 国家：${country?.name ?? event.countryId}`);
      lines.push(`- 添加人：${creatorOf(event)}`);
      if (event.tags && event.tags.length > 0) lines.push(`- 标签：${event.tags.join('、')}`);
      if (event.links && event.links.length > 0) {
        const links = event.links
          .filter((link) => link.url.trim() !== '')
          .map((link) => `[${link.label || link.url}](${link.url})`)
          .join('、');
        if (links) lines.push(`- 链接：${links}`);
      }
      if (includeDetail && event.detail.trim()) {
        lines.push('', event.detail.trim());
      }
      lines.push('');
    }
  }

  lines.push('---', '接口说明：`/api/agent`；修改事件用 `PATCH /api/agent/rooms/{roomId}/events/{eventId}`。');
  return `${lines.join('\n')}\n`;
}
