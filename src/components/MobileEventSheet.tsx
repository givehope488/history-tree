import type { Country, TimelineEvent } from '../types';
import { EventDetail } from './EventDetail';

interface Props {
  event: TimelineEvent;
  country: Country | undefined;
  onClose: () => void;
}

/**
 * 事件详情抽屉：手机上始终使用；桌面缩放到非 100% 时也用它，
 * 避免 384px 的节点卡片跟着画布一起缩成看不清的小块。
 */
export function MobileEventSheet({ event, country, onClose }: Props) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label="事件详情">
      <button
        type="button"
        aria-label="关闭事件详情"
        className="absolute inset-0 bg-ink-900/40 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div className="relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-ink-200 bg-white shadow-pop animate-drawer-in sm:mb-6 sm:max-w-xl sm:rounded-2xl">
        <div className="relative flex shrink-0 items-center justify-center border-b border-ink-100 px-4 py-2.5">
          <span className="h-1 w-10 rounded-full bg-ink-200" aria-hidden />
          <button type="button" className="btn-quiet btn-xs absolute right-2" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
          <EventDetail event={event} country={country} variant="sheet" beforeAction={onClose} />
        </div>
      </div>
    </div>
  );
}
