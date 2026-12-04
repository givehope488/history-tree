import {
  CHIP_SIDE_OFFSET,
  CHIP_WIDTH,
  CHIP_WIDTH_MAIN,
  type NodeLayout,
} from '../lib/layout';
import { formatDisplay } from '../lib/time';
import { useStore } from '../store';
import { EventDetail } from './EventDetail';

interface Props {
  node: NodeLayout;
  expanded: boolean;
  /** 图形总宽度，用于把详情卡夹在可视范围内 */
  layoutWidth: number;
  /** 图形总高度，用于决定详情卡向上还是向下展开 */
  layoutHeight: number;
  /** 手机：不在画布里放 384px 的详情卡，改由底部抽屉展示 */
  compact?: boolean;
}

const CARD_WIDTH = 384;

/**
 * 一个事件节点：默认只显示极简概述（节点胶囊），点击后在节点旁展开详情卡。
 * 节点落在「本国分支」与「本时间层」的交叉点上，位置由布局引擎算好。
 */
export function TreeNode({ node, expanded, layoutWidth, layoutHeight, compact = false }: Props) {
  const { state, dispatch } = useStore();
  const { event, side, isMain, color } = node;
  const editing = state.form?.kind === 'edit' && state.form.eventId === event.id;

  const chipTransform =
    side === 'center'
      ? 'translate(-50%, -50%)'
      : side === 'right'
        ? `translate(${CHIP_SIDE_OFFSET}px, -50%)`
        : `translate(calc(-100% - ${CHIP_SIDE_OFFSET}px), -50%)`;

  // 详情卡横向居中在节点上，并夹进可视范围；靠近底部时向上展开
  const half = CARD_WIDTH / 2;
  const clampedX = Math.min(
    Math.max(node.labelX, half + 8),
    Math.max(layoutWidth - half - 8, half + 8),
  );
  const dx = clampedX - node.labelX;
  const flipUp = node.labelY > layoutHeight * 0.6;
  const cardTransform = `translate(calc(-50% + ${dx}px), ${flipUp ? 'calc(-100% - 18px)' : '18px'})`;

  return (
    <div className="absolute" style={{ left: node.labelX, top: node.labelY, width: 0, height: 0 }}>
      <button
        type="button"
        aria-expanded={expanded}
        title={event.title || '（未命名事件）'}
        onClick={() => dispatch({ type: 'toggle-event', eventId: event.id })}
        style={{
          transform: chipTransform,
          width: isMain ? CHIP_WIDTH_MAIN : CHIP_WIDTH,
          borderColor: color,
        }}
        className={`absolute z-20 block rounded-lg border bg-white/95 px-2 py-1 text-left shadow-card no-tap-highlight transition-shadow hover:z-30 hover:shadow-pop ${
          isMain ? 'border-2' : 'border'
        } ${expanded ? 'ring-2 ring-amber-300' : ''} ${editing ? 'ring-2 ring-brand-300' : ''}`}
      >
        <span className="flex items-start gap-1.5">
          <span
            className="mt-[5px] inline-block h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
          <span className="min-w-0 flex-1">
            <span
              className={`line-clamp-2 text-[12.5px] leading-[17px] ${
                isMain ? 'font-semibold text-ink-900' : 'text-ink-700'
              }`}
            >
              {event.title || '（未命名事件）'}
            </span>
            {compact ? (
              <span className="mt-0.5 block truncate text-[10px] leading-3 text-ink-400">
                {formatDisplay(event.time)}
              </span>
            ) : null}
          </span>
        </span>
      </button>

      {!compact && expanded ? (
        <div
          style={{ transform: cardTransform, width: CARD_WIDTH }}
          className="absolute z-40 max-h-[56vh] cursor-auto overflow-y-auto overscroll-contain rounded-xl border border-ink-200 bg-white p-3 text-left shadow-pop animate-fade-slide-in"
        >
          <EventDetail
            event={event}
            country={node.country}
            onClose={() => dispatch({ type: 'toggle-event', eventId: event.id })}
          />
        </div>
      ) : null}
    </div>
  );
}
