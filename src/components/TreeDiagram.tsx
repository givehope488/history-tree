import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { computeTreeLayout } from '../lib/layout';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useStore } from '../store';
import { MobileEventSheet } from './MobileEventSheet';
import { EmptyState } from './ui';
import { TreeNode } from './TreeNode';

const DATE_LABEL_WIDTH = 104;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

interface ZoomAnchor {
  /** 手指/鼠标在画布可视区里的水平位置（px） */
  x: number;
  /** 这个位置对应的未缩放内容横坐标 */
  contentX: number;
}

/**
 * 树状图主视图（方案1：中国中央主干 + 各国平行彩色分支）。
 * 线条全部画在一层 SVG 上，事件节点是绝对定位的 HTML，便于点击与展开详情。
 *
 * 缩放/平移：
 *  · 画布本身用 transform: scale 缩放，外层仍是原生 overflow 滚动，所以单指拖动、
 *    触控板和滚动条都能正常平移；
 *  · 双指捏合自己接管（微信等内置浏览器常禁用整页缩放，这里不依赖它）；
 *  · 缩放时保持手指中点下的内容不动，避免“越缩放越跑偏”。
 */
export function TreeDiagram() {
  const { state, countries, dispatch, requestDeleteCountry } = useStore();
  const layout = useMemo(
    () => computeTreeLayout(state.events, countries),
    [state.events, countries],
  );
  const compact = useMediaQuery('(max-width: 767px)');
  const expanded = state.expandedEventIds;
  const usedBranches = layout.branches;
  // 已经建好、但还没有事件的分支：图上看不见，单独提示一下
  const drawnIds = new Set(layout.branches.map((branch) => branch.country.id));
  const pendingBranches = countries.filter((country) => !country.isMain && !drawnIds.has(country.id));

  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollY: number;
    moved: boolean;
  } | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<ZoomAnchor | null>(null);
  const pinchRef = useRef<{
    distance: number;
    scale: number;
    contentX: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const didCenterRef = useRef(false);

  /* ---------------- 缩放锚点 ---------------- */

  const anchorAt = useCallback((clientX: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left;
    anchorRef.current = {
      x,
      contentX: (viewport.scrollLeft + x) / zoomRef.current,
    };
  }, []);

  /** 把锚点对准画布可视区的横向中点；按钮缩放时用 */
  const anchorAtViewportCenter = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    anchorAt(rect.left + viewport.clientWidth / 2);
  }, [anchorAt]);

  /**
   * 按当前锚点和缩放比例重排横向滚动位置。
   * 纵向保持页面原来的滚动位置——树是页面内容，缩放时不要去抢页面的 scrollY。
   */
  const applyAnchorNow = useCallback((scale: number) => {
    const viewport = viewportRef.current;
    const anchor = anchorRef.current;
    if (!viewport || !anchor) return;
    const maxLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    viewport.scrollLeft = clamp(anchor.contentX * scale - anchor.x, 0, maxLeft);
  }, []);

  useLayoutEffect(() => {
    applyAnchorNow(zoom);
  }, [zoom, applyAnchorNow]);

  /* ---------------- 按钮缩放 ---------------- */

  const zoomTo = (next: number) => {
    anchorAtViewportCenter();
    setZoom(clamp(next, MIN_ZOOM, MAX_ZOOM));
  };

  const zoomBy = (factor: number) => {
    anchorAtViewportCenter();
    setZoom((current) => clamp(current * factor, MIN_ZOOM, MAX_ZOOM));
  };

  const fitToWidth = () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    anchorRef.current = null;
    setZoom(clamp((viewport.clientWidth - 16) / layout.width, MIN_ZOOM, MAX_ZOOM));
    window.requestAnimationFrame(() => {
      viewport.scrollLeft = 0;
    });
  };

  const centerView = () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollLeft = Math.max(0, layout.centerX * zoomRef.current - viewport.clientWidth / 2);
  };

  /* 第一次拿到真实布局、或从桌面切到手机时，把主干放到屏幕中间 */
  useEffect(() => {
    if (layout.width <= 0) return;
    if (didCenterRef.current && !compact) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    didCenterRef.current = true;
    window.requestAnimationFrame(() => {
      viewport.scrollLeft = Math.max(0, layout.centerX * zoomRef.current - viewport.clientWidth / 2);
    });
  }, [layout.width, layout.centerX, compact]);

  /* ---------------- 双指捏合 ---------------- */

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const distance = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      // 双指按下就接管，避免浏览器把它当成整页缩放
      event.preventDefault();
      const [a, b] = [event.touches[0], event.touches[1]];
      const rect = viewport.getBoundingClientRect();
      const midX = (a.clientX + b.clientX) / 2 - rect.left;
      const contentX = (viewport.scrollLeft + midX) / zoomRef.current;
      pinchRef.current = {
        distance: Math.max(distance(a, b), 1),
        scale: zoomRef.current,
        contentX,
      };
      anchorRef.current = { x: midX, contentX };
      suppressClickRef.current = true;
    };

    const onTouchMove = (event: TouchEvent) => {
      const pinch = pinchRef.current;
      if (!pinch || event.touches.length !== 2) return;
      // 阻止浏览器把这次双指手势当成整页缩放
      event.preventDefault();
      const [a, b] = [event.touches[0], event.touches[1]];
      const rect = viewport.getBoundingClientRect();
      const midX = (a.clientX + b.clientX) / 2 - rect.left;
      const next = clamp((pinch.scale * distance(a, b)) / pinch.distance, MIN_ZOOM, MAX_ZOOM);
      // 双指中点移动时顺带平移，手感更自然
      anchorRef.current = { x: midX, contentX: pinch.contentX };
      const previous = zoomRef.current;
      zoomRef.current = next;
      if (Math.abs(next - previous) < 0.001) {
        // 比例没变、只是中点移动：不触发重渲染，直接按当前比例重排
        applyAnchorNow(next);
      } else {
        setZoom(next);
      }
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length >= 2) return;
      pinchRef.current = null;
      // 捏合结束后的 350ms 内忽略 click，避免误触节点
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 350);
    };

    viewport.addEventListener('touchstart', onTouchStart, { passive: false });
    viewport.addEventListener('touchmove', onTouchMove, { passive: false });
    viewport.addEventListener('touchend', onTouchEnd);
    viewport.addEventListener('touchcancel', onTouchEnd);
    return () => {
      viewport.removeEventListener('touchstart', onTouchStart);
      viewport.removeEventListener('touchmove', onTouchMove);
      viewport.removeEventListener('touchend', onTouchEnd);
      viewport.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [applyAnchorNow, layout.width]);

  /* 桌面触控板：Ctrl/⌘ + 滚轮缩放 */
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      anchorAt(event.clientX);
      const next = clamp(zoomRef.current * (1 - event.deltaY * 0.002), MIN_ZOOM, MAX_ZOOM);
      zoomRef.current = next;
      setZoom(next);
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [anchorAt, layout.width]);

  const onClickCapture = (event: React.MouseEvent) => {
    if (!suppressClickRef.current) return;
    event.preventDefault();
    event.stopPropagation();
  };

  /* ---------------- 桌面端按住拖动平移 ----------------
   * 手机用原生触摸滚动；桌面没有“拖动滚动”的原生行为，所以这里补一个鼠标拖拽：
   * 横向改 viewport.scrollLeft，纵向滚页面。按钮/表单/详情卡上不接管，避免影响点击和选字。
   */
  const interactiveTarget = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    Boolean(
      // 节点本身也允许拖：拖动时抑制 click，没拖动时仍然是普通点击
      target.closest(
        'a, input, textarea, select, [role="dialog"], [contenteditable="true"], .z-40',
      ),
    );

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    if (interactiveTarget(event.target)) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    // 新一次按下先清掉上一次可能残留的抑制（例如拖动在窗口外松手、没收到 pointerup）
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startScrollLeft: viewport.scrollLeft,
      startScrollY: window.scrollY,
      moved: false,
    };
    // 这里刻意不 setPointerCapture、也不 preventDefault：
    // 指针捕获会把随后补发的 click 重定向到 viewport，节点按钮自己的 onClick 就收不到，
    // 表现为「点节点没反应、展不开详情」。只有真正开始拖动（超过阈值）时才捕获指针。
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    if (!drag.moved) {
      drag.moved = true;
      suppressClickRef.current = true;
      setDragging(true);
      try {
        viewport.setPointerCapture(event.pointerId);
      } catch {
        /* 合成事件/不支持指针捕获时忽略，拖动仍可工作 */
      }
      // 拖动开始时如果浏览器已经选到了文字，清掉选区
      window.getSelection()?.removeAllRanges();
    }
    event.preventDefault();
    viewport.scrollLeft = drag.startScrollLeft - dx;
    window.scrollTo(0, Math.max(0, drag.startScrollY - dy));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    const viewport = viewportRef.current;
    try {
      if (viewport && viewport.hasPointerCapture(event.pointerId)) {
        viewport.releasePointerCapture(event.pointerId);
      }
    } catch {
      /* 忽略捕获失败 */
    }
    if (drag.moved) {
      // 拖动结束时浏览器还会补一个 click，别让它误点到节点
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 50);
    }
  };

  if (state.events.length === 0) {
    return (
      <EmptyState>
        还没有任何节点。点顶部「＋ 节点」创建第一条事件，它会自动落到对应的时间层与国家分支上。
      </EmptyState>
    );
  }

  const sheetMode = compact || Math.abs(zoom - 1) > 0.2;
  const sheetId = sheetMode ? expanded[expanded.length - 1] ?? null : null;
  const sheetNode = sheetId ? layout.nodes.find((node) => node.event.id === sheetId) : undefined;

  return (
    <section className="w-full">
      {/* 图例 + 缩放控制 */}
      <div className="mb-3 rounded-xl border border-ink-200 bg-white px-3 py-2 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <ul className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-x-3 overflow-x-auto pb-1 text-[11px] text-ink-500 sm:w-auto sm:flex-none sm:flex-wrap sm:overflow-visible sm:pb-0">
            {usedBranches.map((branch) => (
              <li key={branch.country.id} className="flex shrink-0 items-center gap-1.5">
                <span
                  className="inline-block rounded-full"
                  style={{
                    backgroundColor: branch.color,
                    width: branch.isMain ? 18 : 14,
                    height: branch.isMain ? 4 : 3,
                  }}
                />
                <span className={branch.isMain ? 'font-semibold text-ink-700' : ''}>{branch.country.name}</span>
                {branch.isMain ? (
                  <span className="text-ink-400">（主干）</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => requestDeleteCountry(branch.country.id)}
                    title={`删除分支「${branch.country.name}」`}
                    aria-label={`删除分支 ${branch.country.name}`}
                    className="shrink-0 rounded px-1 text-[11px] leading-4 text-ink-300 transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex shrink-0 items-center gap-3">
            <p className="hidden text-[11px] text-ink-400 lg:block">              同一水平线＝同一时间 · 同一颜色分支＝同一国家 · 纵向按真实时间比例
            </p>
            <button type="button" className="btn-ghost btn-xs" onClick={() => dispatch({ type: 'collapse-all' })}>
              <span className="sm:hidden">收起</span>
              <span className="hidden sm:inline">收起全部详情</span>
            </button>
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-2 border-t border-ink-100 pt-1.5">
          <span className="text-[11px] font-medium text-ink-400">缩放</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="缩小"
              className="btn-ghost h-8 w-8 rounded-md px-0 text-base leading-none"
              onClick={() => zoomBy(1 / 1.25)}
            >
              −
            </button>
            <button
              type="button"
              title="恢复到 100%"
              aria-label="恢复到 100%"
              className="btn-ghost h-8 min-w-[3.25rem] rounded-md px-2 text-[11px] tabular-nums"
              onClick={() => zoomTo(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="放大"
              className="btn-ghost h-8 w-8 rounded-md px-0 text-base leading-none"
              onClick={() => zoomBy(1.25)}
            >
              ＋
            </button>
            <button
              type="button"
              title="缩放到刚好放下整张图的宽度"
              className="btn-ghost h-8 rounded-md px-2 text-[11px]"
              onClick={fitToWidth}
            >
              <span className="sm:hidden">全宽</span>
              <span className="hidden sm:inline">适应宽度</span>
            </button>
            <button type="button" className="btn-ghost h-8 rounded-md px-2 text-[11px]" onClick={centerView}>
              居中
            </button>
          </div>
          <span className="ml-auto text-[11px] text-ink-400">
            <span className="sm:hidden">双指缩放 · 拖动平移</span>
            <span className="hidden sm:inline">按住画面拖动可平移</span>
          </span>
        </div>

        {pendingBranches.length > 0 ? (
          <div className="no-scrollbar mt-1.5 hidden flex-nowrap items-center gap-x-2 gap-y-1 overflow-x-auto border-t border-ink-100 pt-1.5 text-[11px] text-ink-400 sm:flex sm:flex-wrap sm:overflow-visible">
            <span className="shrink-0">已有分支、还没有事件（图上暂时看不到）：</span>
            {pendingBranches.map((country) => (
              <span key={country.id} className="inline-flex shrink-0 items-center gap-1">
                <span
                  className="inline-block h-2 w-2 rounded-full border border-dashed"
                  style={{ borderColor: country.color }}
                />
                {country.name}
                <button
                  type="button"
                  onClick={() => requestDeleteCountry(country.id)}
                  title={`删除分支「${country.name}」`}
                  aria-label={`删除分支 ${country.name}`}
                  className="rounded px-1 text-[11px] leading-4 text-ink-300 transition-colors hover:bg-red-50 hover:text-red-600"
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {/* 只锁横向回弹：纵向手势必须能继续传给页面，否则手机上会「只能左右拖、不能上下滚」 */}
      <div
        ref={viewportRef}
        className={`relative overflow-auto overscroll-x-contain pb-2 ${
          dragging ? 'cursor-grabbing select-none' : 'cursor-grab'
        }`}
        style={{ touchAction: 'pan-x pan-y' }}
        onClickCapture={onClickCapture}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        <div
          className="relative mx-auto origin-top-left"
          style={{ width: layout.width * zoom, height: layout.height * zoom }}
        >
          <div
            className="relative origin-top-left"
            style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}
          >
            <svg
              className="absolute inset-0"
              width={layout.width}
              height={layout.height}
              aria-hidden="true"
            >
              {/* 时间层水平参考线：让「同一时间在同一水平线」看得见 */}
              {layout.levels.map((level) => (
                <line
                  key={`level-${level.key}`}
                  x1={layout.railLeftX - 24}
                  y1={level.y}
                  x2={layout.railRightX + 24}
                  y2={level.y}
                  stroke="#cbd5e1"
                  strokeWidth={1}
                  strokeDasharray="2 6"
                />
              ))}

              {/* 分支接入父分支的平滑曲线：像岔路一样长出来，不是一条平行线 */}
              {layout.ramps.map((ramp) => (
                <path
                  key={`ramp-${ramp.childId}`}
                  d={ramp.d}
                  fill="none"
                  stroke={ramp.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  opacity={0.85}
                />
              ))}

              {/* 分支轨道：同一国家的事件都落在这条线上（只有一个事件的分支没有轨道，靠曲线表示归属） */}
              {layout.branches
                .filter((branch) => branch.yBottom - branch.yTop > 0.5)
                .map((branch) => (
                  <line
                    key={`branch-${branch.country.id}`}
                    x1={branch.x}
                    y1={branch.yTop}
                    x2={branch.x}
                    y2={branch.yBottom}
                    stroke={branch.color}
                    strokeWidth={branch.isMain ? 4 : 2}
                    strokeLinecap="round"
                    opacity={branch.isMain ? 0.95 : 0.7}
                  />
                ))}

              {/* 节点圆点 */}
              {layout.nodes.map((node) => (
                <circle
                  key={`dot-${node.event.id}`}
                  cx={node.x}
                  cy={node.y}
                  r={node.isMain ? 7 : 5.5}
                  fill={node.color}
                  stroke="#ffffff"
                  strokeWidth={2}
                />
              ))}
            </svg>

            {/* 时间层日期标签（左侧时间轴） */}
            {layout.levels.map((level) => (
              <div
                key={`label-${level.key}`}
                className="absolute text-right text-[11px] font-semibold leading-4 text-ink-400"
                style={{
                  left: 4,
                  width: DATE_LABEL_WIDTH,
                  top: level.y,
                  transform: 'translateY(-50%)',
                }}
              >
                {level.label}
              </div>
            ))}

            {/* 事件节点 */}
            {layout.nodes.map((node) => (
              <TreeNode
                key={node.event.id}
                node={node}
                expanded={expanded.includes(node.event.id)}
                layoutWidth={layout.width}
                layoutHeight={layout.height}
                compact={sheetMode}
              />
            ))}
          </div>
        </div>
      </div>

      {sheetNode ? (
        <MobileEventSheet
          event={sheetNode.event}
          country={sheetNode.country}
          onClose={() => dispatch({ type: 'toggle-event', eventId: sheetNode.event.id })}
        />
      ) : null}
    </section>
  );
}
