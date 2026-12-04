import type { Country, TimelineEvent } from '../types';
import { formatDisplay, timeKey, toDayNumber } from './time';

/* ================================================================== *
 * 树状图布局引擎（方案1：中国中央主干 + 各国平行彩色分支）
 *
 * 规则：
 *  1. 纵向 = 时间轴，按真实时间比例排布，并保证相邻时间层有最小行高；
 *  2. 每个事件 = 一个独立节点，落在「本国分支」与「本时间层」的交叉点上；
 *  3. 同一时间点的所有节点 y 相同（同一条水平线上）；
 *  4. 同一国家的事件落在同一条彩色分支（竖直轨道）上；
 *  5. 中国 = 主分支，占据中央主干；其余国家按 order 左右交替分列；
 *  6. 每条分支第一次出现时，用一段平滑曲线接到「最近的、当时已经存在的、
 *     偏向中间的分支」上（越靠中间越优先，主干是最终兜底）——像岔路一样长出来，
 *     而不是凭空出现一条平行线。
 * ================================================================== */

export interface TreeLayoutConfig {
  /** 相邻轨道（分支）之间的水平距离 */
  laneWidth: number;
  /** 相邻时间层的最小垂直行高（也是密集区间的下限） */
  minLevelGap: number;
  /** 「平均间隔」映射到的行高：总高 ≈ (时间层数-1) × 这个值 */
  comfortableGap: number;
  topPad: number;
  bottomPad: number;
  /** 节点标签宽度（用于计算左右留白） */
  labelWidth: number;
  /** 图形外侧留白 */
  outerPad: number;
  /** 同一分支同一时间层出现多个节点时，并排胶囊之间的横向间隙 */
  siblingGap: number;
  /** 曲线接入的纵向跨度下限（实际跨度按水平距离自适应） */
  rampRiseMin: number;
  /** 曲线接入的纵向跨度上限 */
  rampRiseMax: number;
}

export const DEFAULT_LAYOUT_CONFIG: TreeLayoutConfig = {
  laneWidth: 208,
  minLevelGap: 104,
  comfortableGap: 132,
  topPad: 64,
  bottomPad: 96,
  labelWidth: 164,
  outerPad: 140,
  siblingGap: 12,
  rampRiseMin: 24,
  rampRiseMax: 52,
};

/* 节点胶囊的尺寸：布局引擎要用它判断同一时间层的节点会不会叠在一起，
 * 所以必须和 TreeNode 实际渲染的宽度保持一致。 */
export const CHIP_WIDTH = 160;
export const CHIP_WIDTH_MAIN = 200;
/** 胶囊离轨道线的横向距离 */
export const CHIP_SIDE_OFFSET = 14;
/** 估算的胶囊高度（两行标题的上限），用于碰撞判断 */
const CHIP_HEIGHT = 48;
/** 并排放不下时，同一组节点上下错开的步长 */
const SIBLING_FALLBACK_STEP = 52;

/** 曲线跨度与「离主干的水平距离」的比例：越靠外的分支曲线越舒展 */
const RAMP_RISE_RATIO = 0.2;
/** 曲线起点距画布顶端至少保留的距离 */
const RAMP_TOP_MARGIN = 8;
/** 曲线跨度小于这个值就不画（空间不够） */
const MIN_RAMP_RISE = 8;

export type BranchSide = 'center' | 'left' | 'right';

export interface LevelLayout {
  key: string;
  label: string;
  y: number;
  /** 该时间层上的节点数 */
  count: number;
}

export interface NodeLayout {
  event: TimelineEvent;
  country: Country | undefined;
  color: string;
  lane: number;
  side: BranchSide;
  /** 节点圆点 / 分支上的位置（始终落在轨道线上） */
  x: number;
  y: number;
  /** 胶囊与详情卡的位置；同时间并排/错开时会偏离圆点 */
  labelX: number;
  labelY: number;
  isMain: boolean;
}

export interface BranchLayout {
  country: Country;
  color: string;
  lane: number;
  side: BranchSide;
  x: number;
  yTop: number;
  yBottom: number;
  isMain: boolean;
  /** 本分支第一个事件的 y（曲线接在这里） */
  firstY: number;
}

/** 分支第一次出现时，从父分支接到本分支第一个节点的平滑曲线（不是节点） */
export interface RampLayout {
  /** 直接可用的 SVG path（三次贝塞尔，两端竖直相切） */
  d: string;
  color: string;
  childId: string;
  parentId: string;
}

export interface TreeLayout {
  width: number;
  height: number;
  centerX: number;
  /** 最外侧分支的 x，用于画时间层水平参考线 */
  railLeftX: number;
  railRightX: number;
  levels: LevelLayout[];
  nodes: NodeLayout[];
  branches: BranchLayout[];
  ramps: RampLayout[];
}

const NEUTRAL_COLOR = '#94a3b8';

function sideOf(lane: number): BranchSide {
  if (lane === 0) return 'center';
  return lane > 0 ? 'right' : 'left';
}

export function computeTreeLayout(
  events: TimelineEvent[],
  countries: Country[],
  config: TreeLayoutConfig = DEFAULT_LAYOUT_CONFIG,
): TreeLayout {
  const byId = new Map(countries.map((country) => [country.id, country]));
  const mainCountry = countries.find((country) => country.isMain);

  /* ------------------------- 1. 归并时间层 ------------------------- */
  const levelMap = new Map<
    string,
    { key: string; day: number; label: string; events: TimelineEvent[] }
  >();
  for (const event of events) {
    const key = timeKey(event.time);
    const day = toDayNumber(event.time.start) ?? 0;
    const found = levelMap.get(key);
    if (found) found.events.push(event);
    else levelMap.set(key, { key, day, label: formatDisplay(event.time), events: [event] });
  }
  const rawLevels = [...levelMap.values()].sort(
    (a, b) => a.day - b.day || a.key.localeCompare(b.key),
  );

  /* ------------------- 2. 时间 → y（真实比例 + 最小行高） ------------------- */
  const ys: number[] = [];
  if (rawLevels.length === 1) {
    ys.push(config.topPad);
  } else if (rawLevels.length > 1) {
    // 用「真实经过的天数」算间隔，再把「平均间隔」映射到 comfortableGap：
    // 这样总高与事件条数成正比，不会因为某两件事相隔很久就把整张图拉成几万像素。
    const gaps: number[] = [];
    for (let i = 1; i < rawLevels.length; i += 1) {
      gaps.push(Math.max(rawLevels[i].day - rawLevels[i - 1].day, 0));
    }
    const totalDays = gaps.reduce((sum, gap) => sum + gap, 0);
    const averageGap = totalDays > 0 ? totalDays / gaps.length : 1;
    const unit = averageGap > 0 ? config.comfortableGap / averageGap : 1;
    ys.push(config.topPad);
    for (let i = 1; i < rawLevels.length; i += 1) {
      ys.push(ys[i - 1] + Math.max(config.minLevelGap, gaps[i - 1] * unit));
    }
  }
  const contentBottom = ys.length > 0 ? ys[ys.length - 1] : config.topPad;

  /* --------------------------- 3. 轨道分配 --------------------------- */
  // 只有真正有事件的国家才占一条轨道，避免空分支浪费横向空间
  const usedCountryIds = new Set(events.map((event) => event.countryId));
  const branchesOrdered = countries
    .filter((country) => !country.isMain && usedCountryIds.has(country.id))
    .sort((a, b) => a.order - b.order);
  // 每条分支「第一个事件」的时间：用来决定它离主干多远
  const firstDayOf = new Map<string, number>();
  for (const event of events) {
    const day = toDayNumber(event.time.start);
    if (day === null) continue;
    const previous = firstDayOf.get(event.countryId);
    if (previous === undefined || day < previous) firstDayOf.set(event.countryId, day);
  }

  const laneOf = new Map<string, number>();
  if (mainCountry && usedCountryIds.has(mainCountry.id)) laneOf.set(mainCountry.id, 0);
  // 左右由 order 的奇偶固定：奇数在右、偶数在左（新增分支不会挤到另一侧）；
  // 环号（离主干的远近）按「该分支第一个事件的时间」排：**越早越靠近主干**。
  const byFirstDay = (a: Country, b: Country): number =>
    (firstDayOf.get(a.id) ?? Number.POSITIVE_INFINITY) -
      (firstDayOf.get(b.id) ?? Number.POSITIVE_INFINITY) || a.order - b.order;
  branchesOrdered
    .filter((country) => country.order % 2 === 1)
    .sort(byFirstDay)
    .forEach((country, index) => laneOf.set(country.id, index + 1));
  branchesOrdered
    .filter((country) => country.order % 2 === 0)
    .sort(byFirstDay)
    .forEach((country, index) => laneOf.set(country.id, -(index + 1)));
  const maxAbsLane = Math.max(0, ...[...laneOf.values()].map((lane) => Math.abs(lane)));

  const half = maxAbsLane * config.laneWidth + config.labelWidth + config.outerPad;
  const centerX = half;
  const width = half * 2;
  const xOfLane = (lane: number): number => centerX + lane * config.laneWidth;

  /* ----------------------------- 4. 节点 ----------------------------- */
  const levelIndex = new Map<string, number>();
  rawLevels.forEach((level, index) => levelIndex.set(level.key, index));

  const chipWidthOf = (node: NodeLayout): number =>
    node.isMain ? CHIP_WIDTH_MAIN : CHIP_WIDTH;

  const nodes: NodeLayout[] = [];
  for (const event of events) {
    const index = levelIndex.get(timeKey(event.time));
    if (index === undefined) continue;
    const country = byId.get(event.countryId) ?? mainCountry;
    const lane = country ? laneOf.get(country.id) ?? 0 : 0;
    const side = sideOf(lane);
    const x = xOfLane(lane);
    nodes.push({
      event,
      country,
      color: country?.color ?? NEUTRAL_COLOR,
      lane,
      side,
      x,
      y: ys[index],
      labelX: x,
      labelY: ys[index],
      isMain: Boolean(country?.isMain),
    });
  }

  /* ---------- 4.1 同一分支、同一时间层：胶囊左右并排 ----------
   * 旧做法只横向错开 26px，两个 160/200px 的胶囊会几乎完全叠住。
   * 现在按胶囊实际宽度并排；并排后如果压到相邻分支同一时间的节点，
   * 这一组退回上下错开，避免为了横向让位把整张图撑得过宽。 */
  const groupByKey = new Map<string, NodeLayout[]>();
  for (const node of nodes) {
    const index = levelIndex.get(timeKey(node.event.time));
    if (index === undefined) continue;
    const key = `${index}|${node.lane}`;
    const group = groupByKey.get(key);
    if (group) group.push(node);
    else groupByKey.set(key, [node]);
  }

  const groupsByLevel = new Map<number, NodeLayout[][]>();
  for (const [key, group] of groupByKey) {
    const level = Number(key.slice(0, key.indexOf('|')));
    const list = groupsByLevel.get(level);
    if (list) list.push(group);
    else groupsByLevel.set(level, [group]);
  }

  const chipSpan = (node: NodeLayout): [number, number] => {
    const width = chipWidthOf(node);
    if (node.side === 'center') return [node.labelX - width / 2, node.labelX + width / 2];
    if (node.side === 'right') {
      return [node.labelX + CHIP_SIDE_OFFSET, node.labelX + CHIP_SIDE_OFFSET + width];
    }
    return [node.labelX - CHIP_SIDE_OFFSET - width, node.labelX - CHIP_SIDE_OFFSET];
  };

  const chipsCollide = (a: NodeLayout, b: NodeLayout): boolean => {
    const [aLeft, aRight] = chipSpan(a);
    const [bLeft, bRight] = chipSpan(b);
    return (
      Math.min(aRight, bRight) - Math.max(aLeft, bLeft) > 2 &&
      Math.abs(a.labelY - b.labelY) < CHIP_HEIGHT - 2
    );
  };

  for (const [level, levelGroups] of groupsByLevel) {
    const levelY = ys[level];
    // 默认左右并排：主干分列两侧，其他分支沿轨道向外排
    for (const group of levelGroups) {
      const count = group.length;
      if (count < 2) continue;
      const step = chipWidthOf(group[0]) + config.siblingGap;
      const side = group[0].side;
      group.forEach((node, seat) => {
        const offset =
          side === 'center'
            ? (seat - (count - 1) / 2) * step
            : side === 'right'
              ? seat * step
              : -seat * step;
        node.labelX = xOfLane(node.lane) + offset;
        node.labelY = levelY;
      });
    }

    // 并排压到相邻分支时，把更靠外的那一组退回上下错开（最多 3 个）
    const stacked = new Set<NodeLayout[]>();
    for (let guard = 0; guard < 8; guard += 1) {
      let changed = false;
      outer: for (let i = 0; i < levelGroups.length; i += 1) {
        for (let j = i + 1; j < levelGroups.length; j += 1) {
          const first = levelGroups[i];
          const second = levelGroups[j];
          if (!first.some((a) => second.some((b) => chipsCollide(a, b)))) continue;
          const firstStacked = stacked.has(first);
          const secondStacked = stacked.has(second);
          if (firstStacked && secondStacked) continue;
          let target: NodeLayout[];
          if (firstStacked) target = second;
          else if (secondStacked) target = first;
          else target = Math.abs(first[0].lane) >= Math.abs(second[0].lane) ? first : second;
          if (target.length < 2 || target.length > 3) continue;
          const count = target.length;
          target.forEach((node, seat) => {
            node.labelX = xOfLane(node.lane);
            node.labelY = levelY + (seat - (count - 1) / 2) * SIBLING_FALLBACK_STEP;
          });
          stacked.add(target);
          changed = true;
          break outer;
        }
      }
      if (!changed) break;
    }
  }

  /* ----------------------------- 5. 分支轨道 ----------------------------- */
  const branches: BranchLayout[] = [];
  for (const country of countries) {
    const lane = laneOf.get(country.id);
    if (lane === undefined) continue;
    const own = nodes.filter((node) => node.country?.id === country.id);
    if (own.length === 0) continue;
    const isMain = Boolean(country.isMain);
    const ownYs = own.map((node) => node.y);
    const firstY = Math.min(...ownYs);
    // 主分支贯穿整条时间轴，读作「主轴」；其他分支只覆盖自己的事件范围。
    // 只有一个事件的分支就是零长度轨道（不额外向上补线），归属完全靠接入曲线体现。
    const yTop = isMain && ys.length > 0 ? ys[0] : firstY;
    const yBottom = isMain && ys.length > 0 ? ys[ys.length - 1] : Math.max(...ownYs);
    branches.push({
      country,
      color: country.color,
      lane,
      side: sideOf(lane),
      x: xOfLane(lane),
      yTop,
      yBottom,
      isMain,
      firstY,
    });
  }

  /* ------------------- 6. 分支曲线接入「最近且偏中间」的分支 ------------------- */
  const branchByLane = new Map<number, BranchLayout>();
  for (const branch of branches) branchByLane.set(branch.lane, branch);

  const ramps: RampLayout[] = [];
  // 由内向外处理：内层分支先接好，外层分支才能接到已经延长过的内层轨道上
  const childBranches = branches
    .filter((branch) => !branch.isMain)
    .sort((a, b) => Math.abs(a.lane) - Math.abs(b.lane));

  for (const child of childBranches) {
    const direction = child.lane > 0 ? 1 : -1;
    // 曲线跨度按「离主干的水平距离」自适应：越靠外越舒展，但受上下限约束
    const reach = config.laneWidth * Math.abs(child.lane);
    let rise = Math.min(Math.max(reach * RAMP_RISE_RATIO, config.rampRiseMin), config.rampRiseMax);
    rise = Math.min(rise, child.firstY - RAMP_TOP_MARGIN);
    if (rise < MIN_RAMP_RISE) continue;
    const startY = child.firstY - rise;

    // 由内向外找父分支：
    //  · 主干贯穿整条时间轴，是最终兜底，允许把它向上延长；
    //  · 其他分支只有在「本来就已经在那个时间点存在」时才能当父分支——否则就得把它的轨道
    //    向上延长（不希望出现这种延伸），于是继续往中间找，最终落到主干上。
    let parent: BranchLayout | undefined;
    for (let ring = Math.abs(child.lane) - 1; ring >= 0; ring -= 1) {
      const candidate = branchByLane.get(direction * ring);
      if (!candidate) continue;
      if (candidate.isMain) {
        parent = candidate;
        break;
      }
      if (candidate.yTop <= startY && startY <= candidate.yBottom) {
        parent = candidate;
        break;
      }
    }
    if (!parent) continue;

    const y1 = startY;
    const y2 = child.firstY;
    const mid = rise / 2;
    // 三次贝塞尔：两端竖直相切，与两条竖直轨道自然衔接
    ramps.push({
      d: `M ${parent.x} ${y1} C ${parent.x} ${y1 + mid}, ${child.x} ${y2 - mid}, ${child.x} ${y2}`,
      color: child.color,
      childId: child.country.id,
      parentId: parent.country.id,
    });
    // 父分支延长到曲线起点，接口处才不会断开
    parent.yTop = Math.min(parent.yTop, y1);
  }

  /* --------------------------- 7. 时间层水平线 --------------------------- */
  const railLeftX = maxAbsLane > 0 ? xOfLane(-maxAbsLane) : centerX;
  const railRightX = maxAbsLane > 0 ? xOfLane(maxAbsLane) : centerX;
  const levels: LevelLayout[] = rawLevels.map((level, index) => ({
    key: level.key,
    label: level.label,
    y: ys[index],
    count: level.events.length,
  }));

  const height = contentBottom + config.bottomPad;

  return { width, height, centerX, railLeftX, railRightX, levels, nodes, branches, ramps };
}
