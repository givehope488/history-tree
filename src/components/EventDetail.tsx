import type { Country, TimelineEvent } from '../types';
import { formatCreatedAt, formatDisplay } from '../lib/time';
import { renderMarkdown } from '../lib/markdown';
import { useStore } from '../store';
import { CountryBadge, SourceBadge, TagList } from './ui';

interface Props {
  event: TimelineEvent;
  country: Country | undefined;
  /** 大尺寸（手机底部抽屉）还是卡片尺寸（桌面节点旁） */
  variant?: 'card' | 'sheet';
  /** 关闭详情；传了才显示「收起」 */
  onClose?: () => void;
  /**
   * 执行「编辑 / 删除」之前先关闭当前详情。
   * 手机上详情是 z-50 抽屉，表单是 z-40 浮层；不先关掉会被抽屉盖住。
   */
  beforeAction?: () => void;
}

/** 旧数据没有 createdBy：教材/Agent 用来源兜底，普通节点如实显示「未记录」 */
function creatorOf(event: TimelineEvent): string {
  const name = (event.createdBy ?? '').trim();
  if (name) return name;
  if (event.source === 'textbook') return '教材';
  if (event.source === 'agent') return 'Agent';
  return '未记录';
}

/** 节点详情正文：桌面卡片与手机抽屉共用，保证两处内容永远一致 */
export function EventDetail({ event, country, variant = 'card', onClose, beforeAction }: Props) {
  const { dispatch, requestDeleteEvent } = useStore();
  const links = (event.links ?? []).filter((link) => link.url.trim() !== '');
  const sheet = variant === 'sheet';
  const creator = creatorOf(event);
  const created = event.source === 'textbook' ? '' : formatCreatedAt(event.createdAt);

  const edit = () => {
    beforeAction?.();
    dispatch({ type: 'open-form', form: { kind: 'edit', eventId: event.id } });
  };

  const remove = () => {
    beforeAction?.();
    requestDeleteEvent(event);
  };

  return (
    <>
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        <SourceBadge source={event.source} />
        <CountryBadge country={country} />
        <span className="text-[11px] font-medium text-ink-400">{formatDisplay(event.time)}</span>
        {onClose ? (
          <button
            type="button"
            className="ml-auto text-[11px] text-ink-400 underline decoration-dotted hover:text-ink-700"
            onClick={onClose}
          >
            收起
          </button>
        ) : null}
      </div>

      <h3 className={`font-bold text-ink-900 ${sheet ? 'text-base leading-7' : 'text-sm leading-6'}`}>
        {event.title || '（未命名事件）'}
      </h3>

      <p
        className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-400"
        title="昵称由添加者自报，未做身份认证"
      >
        <span>
          添加人：<span className="font-medium text-ink-500">{creator}</span>
        </span>
        {created ? <span>· {created}</span> : null}
      </p>

      {event.detail.trim() ? (
        <div className="md-body mt-2">{renderMarkdown(event.detail)}</div>
      ) : (
        <p className="mt-2 text-sm italic text-ink-400">这个节点还没有详情，点「编辑」补充。</p>
      )}

      {links.length > 0 ? (
        <div className="mt-3 border-t border-dashed border-ink-200 pt-2">
          <p className="mb-1 text-[11px] font-semibold tracking-wide text-ink-400">相关链接</p>
          <ul className="space-y-1">
            {links.map((link, index) => (
              <li key={`${link.url}-${index}`} className="break-words text-sm">
                <a
                  className="font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                >
                  {link.label?.trim() || link.url}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink-100 pt-2">
        <TagList tags={event.tags} />
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" className="btn-ghost btn-xs" onClick={edit}>
            编辑
          </button>
          <button type="button" className="btn-danger btn-xs" onClick={remove}>
            删除
          </button>
        </div>
      </div>
    </>
  );
}
