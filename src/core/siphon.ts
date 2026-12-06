/**
 * 虹吸集（Siphon / 结构死锁）分析 —— 只取基础普通加权网的弧关系，不跑任何可达轨迹。
 *
 * 结构式定义（与弧权大小、容量、当前标记无关）：
 *   非空库所集合 S 是虹吸集，当且仅当
 *     对每条“向 S 中某库所产出正权标记”的变迁 t（存在 p∈S 使 Post(t,p)>0），
 *     t 也至少从 S 中一个库所消费正权标记（存在 q∈S 使 Pre(q,t)>0）。
 *   等价地：•S ⊆ S•（S 的前置变迁集合被其后置变迁集合包含）。
 *
 * 结构推论（不靠某条恰好没补回的轨迹）：
 *   S 一旦在某个可达标记下全部为零，则此后永远为零——
 *   能往 S 里放标记的变迁都必须先从 S 取标记，而 S 已空，这些变迁无一具备输入资格，
 *   于是没有任何变迁能向 S 补入标记。容量只会禁掉更多发射，不破坏“空后仍空”；
 *   权重大小不改变这条结构条件（只看权 > 0 的有/无；权 0 弧不搬运标记，视为无连接）。
 *
 * 引擎选择（本文件只实现“逐非空子集检查”一种，不使用 SAT 布尔编码，也不以编码名词代替证据）：
 * - 枚举全部 2^P−1 个非空库所子集，逐个用正权邻接做结构式判定；
 * - 命中集合再做包含极小筛选：S 包含极小 ⇔ 不存在任何满足结构式的非空真子集。
 *   必须排除“任意真子集”，不能只逐个去掉一个成员——
 *   两个独立环的并集可能每去一个点都破坏条件，却仍包含一个完整小环（见测试）。
 * - 全部计数器为真实累加：访问子集数、正权弧检查数、包含封锁比较与驻留数，
 *   与渲染/动画无关。库所超过 SIPHON_MAX_PLACES 时拒绝枚举并如实报告 aborted，
 *   不静默截断。
 */

import { NetDefinition, NetView, buildView } from './engine';

/** 子集枚举的务实上限：2^24−1 ≈ 1678 万个非空子集 */
export const SIPHON_MAX_PLACES = 24;

export interface ArcRefDetail {
  placeId: string;
  arcId: string;
  weight: number;
}

/** 一条“向 S 产出正权标记”的变迁及其在 S 内的消费见证 */
export interface ProducerWitness {
  transitionId: string;
  /** 该变迁向 S 内库所产出的正权输出弧 */
  outputs: ArcRefDetail[];
  /** 该变迁从 S 内库所消费的正权输入弧；结构式要求至少 1 条，为空即破坏条件 */
  consumed: ArcRefDetail[];
}

export interface SiphonCheck {
  members: string[];
  isSiphon: boolean;
  /** 每个向 S 正权产出的变迁见证（含破坏者——其 consumed 为空） */
  producers: ProducerWitness[];
  /** 破坏条件的变迁：向 S 正权产出，却不从 S 正权消费；空数组 ⇔ 虹吸 */
  violators: ProducerWitness[];
  /** 本次判定真实发生的正权弧检查次数 */
  arcChecks: number;
}

export interface RemovalEvidence {
  removedPlaceId: string;
  remainingMembers: string[];
  /** 移除后破坏条件的变迁（在原集合中它们有 S 内消费见证，移除后见证消失） */
  brokenBy: ProducerWitness[];
  /** S\\{p} 是否仍是虹吸（极小虹吸对每个单点移除都应为 false） */
  remainderIsSiphon: boolean;
  arcChecks: number;
}

export interface MinimalSiphon {
  /** 稳定序号 id，按成员数升序编号，如 siphon-1 */
  id: string;
  members: string[];
  /** 逐成员移除证据：每个成员被去掉后由哪条变迁破坏条件 */
  removalEvidence: RemovalEvidence[];
  /**
   * 完整极小性证据：枚举阶段已检查过该集合的全部 2^|S|−2 个非空真子集，
   * siphonSubsets 列出其中仍满足结构式者——极小集上必为空数组。
   * 这排除的是“任意真子集”，不止单点移除。
   */
  subsetExclusion: {
    properSubsetsChecked: number;
    siphonSubsets: string[][];
  };
}

export interface SiphonCounters {
  /** 访问过的非空子集总数（含命中与未命中） */
  subsetsVisited: number;
  /** 结构式判定中真实检查的正权弧条数（输出侧 + 输入侧累计） */
  positiveArcChecks: number;
  /** 命中的虹吸集数量（含非极小） */
  siphonsFound: number;
  /** 极小化阶段的包含关系比较次数（封锁检查） */
  containmentChecks: number;
  /** 因被已驻留极小集包含而被封锁剔除的候选数 */
  blockedCandidates: number;
  /** 终态驻留的极小集数 */
  residentMinimal: number;
  /** 枚举过程中驻留极小候选的峰值 */
  residentPeak: number;
  /** 极小性证据阶段额外评估的子集数（逐成员移除 + 真子集核验复用枚举结果） */
  evidenceSubsetChecks: number;
  /** 证据阶段额外的正权弧检查数 */
  evidenceArcChecks: number;
  elapsedMs: number;
}

export interface SiphonReport {
  placeCount: number;
  transitionCount: number;
  /** 正权弧总数（结构条件只认正权弧） */
  positiveArcCount: number;
  zeroWeightArcCount: number;
  placeOrder: string[];
  minimal: MinimalSiphon[];
  /** 全部命中的虹吸集（含非极小），按成员数升序、同位按字典序 */
  allSiphons: string[][];
  counters: SiphonCounters;
  aborted: boolean;
  abortReason: string | null;
}

/** 结构集合与当前标记的叠加：结构判断与“别处是否还有可发射变迁”互不蕴含 */
export interface SiphonMarkingStatus {
  members: string[];
  markings: Array<{ placeId: string; marking: number }>;
  /** 仅当该组所有成员当前标记都为 0 时为 true：该组已不可恢复 */
  allZero: boolean;
}

interface PositiveArc {
  arcId: string;
  /** 弧的库所端 */
  placeId: string;
  /** 弧的变迁端 */
  transitionId: string;
  weight: number;
}

export class SiphonAnalyzer {
  readonly view: NetView;
  private readonly placeOrder: string[];
  private readonly placeIndex = new Map<string, number>();
  /** 变迁 -> 正权输入弧（库所 → 变迁） */
  private readonly inputsOf = new Map<string, PositiveArc[]>();
  /** 变迁 -> 正权输出弧（变迁 → 库所） */
  private readonly outputsOf = new Map<string, PositiveArc[]>();
  /** 库所 -> 指向它的正权输出弧（即谁能生产该库所） */
  private readonly producersTo = new Map<string, PositiveArc[]>();
  private readonly positiveArcCount: number;
  private readonly zeroWeightArcCount: number;

  constructor(def: NetDefinition) {
    this.view = buildView(def);
    this.placeOrder = this.view.places.map((p) => p.id);
    this.placeOrder.forEach((id, i) => this.placeIndex.set(id, i));
    for (const t of this.view.transitions) {
      this.inputsOf.set(t.id, []);
      this.outputsOf.set(t.id, []);
    }
    for (const p of this.placeOrder) this.producersTo.set(p, []);

    let positive = 0;
    let zero = 0;
    for (const arc of def.arcs) {
      const src = def.nodes.find((n) => n.id === arc.source);
      const dst = def.nodes.find((n) => n.id === arc.target);
      // 与 buildView 同口径：只接受库所 ↔ 变迁之间的连接
      if (!src || !dst || src.kind === dst.kind) continue;
      if (arc.weight <= 0) {
        zero += 1;
        continue; // 权 0 弧不搬运标记，不进入结构条件
      }
      positive += 1;
      if (src.kind === 'place' && dst.kind === 'transition') {
        const pa: PositiveArc = { arcId: arc.id, placeId: src.id, transitionId: dst.id, weight: arc.weight };
        this.inputsOf.get(dst.id)!.push(pa);
      } else {
        const pa: PositiveArc = { arcId: arc.id, placeId: dst.id, transitionId: src.id, weight: arc.weight };
        this.outputsOf.get(src.id)!.push(pa);
        this.producersTo.get(dst.id)!.push(pa);
      }
    }
    this.positiveArcCount = positive;
    this.zeroWeightArcCount = zero;
  }

  /** 成员 id 列表 -> 位掩码（按 placeOrder 定位） */
  maskOf(members: readonly string[]): number {
    let mask = 0;
    for (const id of members) {
      const i = this.placeIndex.get(id);
      if (i !== undefined) mask |= 1 << i;
    }
    return mask;
  }

  membersOf(mask: number): string[] {
    const out: string[] = [];
    for (let i = 0; i < this.placeOrder.length; i += 1) {
      if (mask & (1 << i)) out.push(this.placeOrder[i]);
    }
    return out;
  }

  /**
   * 热路径：只做结构式判定与真实弧计数，不分配见证数组。
   * 输出侧：逐成员沿其正权生产弧检查（每条计 1）；
   * 输入侧：对每个生产者变迁逐条检查其正权 Pre 弧是否发自 S（每条计 1，不短路，便于口径固定）。
   */
  private evaluate(mask: number): { ok: boolean; arcChecks: number; violatorIds: string[] } {
    let arcChecks = 0;
    const producerIds: string[] = [];
    const seenProducer = new Set<string>();
    for (let i = 0; i < this.placeOrder.length; i += 1) {
      if (!(mask & (1 << i))) continue;
      for (const pa of this.producersTo.get(this.placeOrder[i]) ?? []) {
        arcChecks += 1; // 正权输出弧检查
        if (!seenProducer.has(pa.transitionId)) {
          seenProducer.add(pa.transitionId);
          producerIds.push(pa.transitionId);
        }
      }
    }
    const violatorIds: string[] = [];
    for (const tid of producerIds) {
      let hasInsideInput = false;
      for (const ia of this.inputsOf.get(tid) ?? []) {
        arcChecks += 1; // 正权输入弧检查
        const bit = this.placeIndex.get(ia.placeId)!;
        if (mask & (1 << bit)) hasInsideInput = true;
      }
      if (!hasInsideInput) violatorIds.push(tid);
    }
    return { ok: violatorIds.length === 0, arcChecks, violatorIds };
  }

  /** 完整见证版判定，供面板高亮与极小性证据使用（只对少量集合调用） */
  explain(members: readonly string[]): SiphonCheck {
    const mask = this.maskOf(members);
    const inSet = new Set(members);
    const producerMap = new Map<string, ProducerWitness>();
    let arcChecks = 0;
    for (const pid of members) {
      for (const pa of this.producersTo.get(pid) ?? []) {
        arcChecks += 1;
        const w = producerMap.get(pa.transitionId) ?? { transitionId: pa.transitionId, outputs: [], consumed: [] };
        w.outputs.push({ placeId: pa.placeId, arcId: pa.arcId, weight: pa.weight });
        producerMap.set(pa.transitionId, w);
      }
    }
    for (const w of producerMap.values()) {
      for (const ia of this.inputsOf.get(w.transitionId) ?? []) {
        arcChecks += 1;
        if (inSet.has(ia.placeId)) {
          w.consumed.push({ placeId: ia.placeId, arcId: ia.arcId, weight: ia.weight });
        }
      }
    }
    const producers = [...producerMap.values()];
    const violators = producers.filter((w) => w.consumed.length === 0);
    return {
      members: this.membersOf(mask),
      isSiphon: violators.length === 0,
      producers,
      violators,
      arcChecks,
    };
  }

  /** 画布高亮所需：成员库所、生产者变迁、S 内正权弧（输出弧 + 消费见证弧） */
  highlight(members: readonly string[]): {
    placeIds: string[];
    producerTransitionIds: string[];
    arcIds: string[];
    consumedWitnessArcIds: string[];
  } {
    const check = this.explain(members);
    const arcIds = new Set<string>();
    const consumed = new Set<string>();
    for (const w of check.producers) {
      for (const o of w.outputs) arcIds.add(o.arcId);
      for (const c of w.consumed) {
        arcIds.add(c.arcId);
        consumed.add(c.arcId);
      }
    }
    return {
      placeIds: [...members],
      producerTransitionIds: check.producers.map((w) => w.transitionId),
      arcIds: [...arcIds],
      consumedWitnessArcIds: [...consumed],
    };
  }

  /** 结构集合叠加当前标记：只有真全零才标“该组已不可恢复”，满标记也可看结构但不标丢失 */
  overlayMarking(members: readonly string[], marking: Record<string, number>): SiphonMarkingStatus {
    const markings = members.map((placeId) => ({ placeId, marking: marking[placeId] ?? 0 }));
    return {
      members: [...members],
      markings,
      allZero: markings.every((m) => m.marking === 0),
    };
  }

  /** 枚举全部非空子集并求全部包含极小虹吸集（含完整证据与真实计数） */
  analyze(): SiphonReport {
    const n = this.placeOrder.length;
    const base = {
      placeCount: n,
      transitionCount: this.view.transitions.length,
      positiveArcCount: this.positiveArcCount,
      zeroWeightArcCount: this.zeroWeightArcCount,
      placeOrder: [...this.placeOrder],
    };
    const emptyCounters = (): SiphonCounters => ({
      subsetsVisited: 0,
      positiveArcChecks: 0,
      siphonsFound: 0,
      containmentChecks: 0,
      blockedCandidates: 0,
      residentMinimal: 0,
      residentPeak: 0,
      evidenceSubsetChecks: 0,
      evidenceArcChecks: 0,
      elapsedMs: 0,
    });
    if (n === 0) {
      return { ...base, minimal: [], allSiphons: [], counters: emptyCounters(), aborted: false, abortReason: null };
    }
    if (n > SIPHON_MAX_PLACES) {
      return {
        ...base,
        minimal: [],
        allSiphons: [],
        counters: emptyCounters(),
        aborted: true,
        abortReason: `库所数 ${n} 超过子集枚举上限 ${SIPHON_MAX_PLACES}（2^${n}−1 个非空子集），拒绝静默截断；请缩小网络或改用布尔编码引擎。`,
      };
    }

    const t0 = performance.now();
    const counters = emptyCounters();
    const total = 2 ** n - 1;
    const hitMasks: number[] = [];
    for (let mask = 1; mask <= total; mask += 1) {
      counters.subsetsVisited += 1;
      const r = this.evaluate(mask);
      counters.positiveArcChecks += r.arcChecks;
      if (r.ok) hitMasks.push(mask);
    }
    counters.siphonsFound = hitMasks.length;

    // 包含极小筛选：按成员数升序驻留；被任一已驻留集合真包含即封锁剔除。
    // 比较的是位掩码包含关系，覆盖任意真子集，不止单点移除。
    hitMasks.sort((a, b) => popCount(a) - popCount(b) || a - b);
    const resident: number[] = [];
    for (const cand of hitMasks) {
      let blocked = false;
      for (const kept of resident) {
        counters.containmentChecks += 1;
        if ((kept & cand) === kept && kept !== cand) {
          blocked = true;
          counters.blockedCandidates += 1;
          break;
        }
      }
      if (!blocked) {
        resident.push(cand);
        counters.residentPeak = Math.max(counters.residentPeak, resident.length);
      }
    }
    counters.residentMinimal = resident.length;

    const allSiphons = hitMasks.map((m) => this.membersOf(m));

    // 极小性证据：逐成员移除（给出破坏变迁）+ 全真子集核验（复用枚举命中表）。
    const minimal: MinimalSiphon[] = resident.map((mask, idx) => {
      const members = this.membersOf(mask);
      const removalEvidence: RemovalEvidence[] = [];
      for (const pid of members) {
        const subMask = mask & ~(1 << this.placeIndex.get(pid)!);
        counters.evidenceSubsetChecks += 1;
        const sub = this.explain(this.membersOf(subMask));
        counters.evidenceArcChecks += sub.arcChecks;
        removalEvidence.push({
          removedPlaceId: pid,
          remainingMembers: sub.members,
          brokenBy: sub.violators,
          remainderIsSiphon: sub.isSiphon,
          arcChecks: sub.arcChecks,
        });
      }
      const properSubsetsChecked = 2 ** members.length - 2;
      const siphonSubsets = hitMasks
        .filter((h) => h !== mask && h !== 0 && (h & mask) === h)
        .map((h) => this.membersOf(h));
      return {
        id: `siphon-${idx + 1}`,
        members,
        removalEvidence,
        subsetExclusion: { properSubsetsChecked, siphonSubsets },
      };
    });

    counters.elapsedMs = performance.now() - t0;
    return { ...base, minimal, allSiphons, counters, aborted: false, abortReason: null };
  }
}

function popCount(mask: number): number {
  let x = mask;
  let c = 0;
  while (x) {
    x &= x - 1;
    c += 1;
  }
  return c;
}
