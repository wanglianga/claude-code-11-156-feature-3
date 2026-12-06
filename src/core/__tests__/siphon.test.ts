import { describe, it, expect } from 'vitest';
import { Arc, NetDefinition, NetNode, genId } from '../engine';
import {
  SIPHON_MAX_PLACES,
  SiphonAnalyzer,
} from '../siphon';
import {
  tenRingsExample,
  tenRingsWithSourceExample,
  structuralCasesExample,
  conflictExample,
  producerConsumerExample,
} from '../examples';

function makeDef(nodes: NetNode[], arcs: Arc[], name = 'siphon-test'): NetDefinition {
  return { id: genId('p').replace(/^p_/, 'd_'), name, nodes, arcs, createdAt: 0, updatedAt: 0 };
}
function place(id: string, x = 0, y = 0): NetNode {
  return { id, kind: 'place', label: id, x, y, initialMarking: 0, capacity: 5 };
}
function transition(id: string, x = 0, y = 0): NetNode {
  return { id, kind: 'transition', label: id, x, y };
}
function arc(id: string, source: string, target: string, weight = 1): Arc {
  return { id, source, target, weight };
}

/** 两个互不相连的二库所环，弧权可参数化 */
function twoRings(weightAB: number, weightBA: number): NetDefinition {
  return makeDef(
    [
      place('a1'), place('a2'), place('b1'), place('b2'),
      transition('ta12'), transition('ta21'), transition('tb12'), transition('tb21'),
    ],
    [
      arc('r1', 'a1', 'ta12', weightAB), arc('r2', 'ta12', 'a2', weightBA),
      arc('r3', 'a2', 'ta21', weightAB), arc('r4', 'ta21', 'a1', weightBA),
      arc('r5', 'b1', 'tb12', weightAB), arc('r6', 'tb12', 'b2', weightBA),
      arc('r7', 'b2', 'tb21', weightAB), arc('r8', 'tb21', 'b1', weightBA),
    ],
  );
}

describe('虹吸结构式判定（弧关系，无可达搜索）', () => {
  it('10 个独立二环（20 库所）：极小虹吸恰为 10 对，全部虹吸为环对的任意并（2^10−1=1023）', () => {
    const report = new SiphonAnalyzer(tenRingsExample()).analyze();
    expect(report.aborted).toBe(false);
    expect(report.minimal).toHaveLength(10);
    for (let i = 0; i < 10; i += 1) {
      const m = report.minimal[i];
      expect(m.members.sort()).toEqual([`p_${i}_A`, `p_${i}_B`]);
      // 极小性证据：两个非空真子集（单点）都检查过，且都不满足结构式
      expect(m.subsetExclusion.properSubsetsChecked).toBe(2);
      expect(m.subsetExclusion.siphonSubsets).toEqual([]);
      for (const ev of m.removalEvidence) {
        expect(ev.remainderIsSiphon).toBe(false);
        expect(ev.brokenBy.length).toBeGreaterThan(0);
      }
    }
    // 环对互不相交，虹吸的并仍是虹吸：10 个环对的任意非空并，共 2^10−1
    expect(report.allSiphons).toHaveLength(1023);
    expect(report.counters.siphonsFound).toBe(1023);
    expect(report.counters.residentMinimal).toBe(10);
    expect(report.counters.blockedCandidates).toBe(1023 - 10);
  });

  it('加无输入源变迁直产 p_0_A：含 p0 的环失去虹吸资格，其余 9 对保留', () => {
    const report = new SiphonAnalyzer(tenRingsWithSourceExample()).analyze();
    expect(report.minimal).toHaveLength(9);
    const allMembers = new Set(report.minimal.flatMap((m) => m.members));
    expect(allMembers.has('p_0_A')).toBe(false);
    expect(allMembers.has('p_0_B')).toBe(false);
    for (let i = 1; i < 10; i += 1) {
      expect(allMembers.has(`p_${i}_A`)).toBe(true);
      expect(allMembers.has(`p_${i}_B`)).toBe(true);
    }
    // 只剩 9 个环对的并：2^9−1
    expect(report.allSiphons).toHaveLength(511);
    // 直接对环 0 配对做见证判定：源变迁是破坏者（向环内产出、无环内消费）
    const check = new SiphonAnalyzer(tenRingsWithSourceExample()).explain(['p_0_A', 'p_0_B']);
    expect(check.isSiphon).toBe(false);
    expect(check.violators.map((v) => v.transitionId)).toContain('t_src');
    const src = check.violators.find((v) => v.transitionId === 't_src')!;
    expect(src.consumed).toEqual([]);
    expect(src.outputs.map((o) => o.placeId)).toEqual(['p_0_A']);
  });

  it('结构特例：孤点 / 只消费库所 / 自环库所各自是单元素极小虹吸，被源直产的库所不是', () => {
    const analyzer = new SiphonAnalyzer(structuralCasesExample());
    const report = analyzer.analyze();
    const minimalSets = report.minimal.map((m) => [...m.members].sort()).sort();
    expect(minimalSets).toEqual(
      [
        ['p_iso'],
        ['p_loop'],
        ['p_sink'],
        ['p_r1', 'p_r2'],
      ].map((s) => [...s].sort()).sort(),
    );
    // 孤点：没有任何生产者，条件空满足；0 个真子集需要核验
    const iso = report.minimal.find((m) => m.members[0] === 'p_iso')!;
    expect(iso.subsetExclusion.properSubsetsChecked).toBe(0);
    expect(analyzer.explain(['p_iso']).isSiphon).toBe(true);
    // 被无输入源变迁直产的库所：源变迁不消费任何标记，破坏条件
    const buf = analyzer.explain(['p_buf']);
    expect(buf.isSiphon).toBe(false);
    expect(buf.violators.map((v) => v.transitionId)).toEqual(['t_feed']);
    // 只消费库所：只有排泄变迁读它、没有任何变迁写它，空后永远空
    expect(analyzer.explain(['p_sink']).isSiphon).toBe(true);
  });

  it('资源冲突示例的唯一库所无任何生产者，是单元素虹吸；生产者/消费者示例的 buf 被无输入生产，不是', () => {
    const conflict = new SiphonAnalyzer(conflictExample()).analyze();
    expect(conflict.minimal.map((m) => m.members)).toEqual([['p']]);
    const pc = new SiphonAnalyzer(producerConsumerExample()).analyze();
    expect(pc.minimal).toEqual([]);
    expect(pc.allSiphons).toEqual([]);
  });

  it('权重大小不改变结构条件：权 3/7 的环与权 1 环得到同一组极小虹吸', () => {
    const w1 = new SiphonAnalyzer(twoRings(1, 1)).analyze();
    const w37 = new SiphonAnalyzer(twoRings(3, 7)).analyze();
    const norm = (r: typeof w1) => r.minimal.map((m) => [...m.members].sort()).sort();
    expect(norm(w37)).toEqual(norm(w1));
    expect(w37.minimal).toHaveLength(2);
  });

  it('权 0 弧不搬运标记：源变迁仅以权 0 弧“连接”环成员，不破坏虹吸；正权弧计数剔除零权', () => {
    const def = makeDef(
      [place('pA'), place('pB'), transition('tAB'), transition('tBA'), transition('tSrc')],
      [
        arc('a1', 'pA', 'tAB', 1), arc('a2', 'tAB', 'pB', 1),
        arc('a3', 'pB', 'tBA', 1), arc('a4', 'tBA', 'pA', 1),
        arc('az', 'tSrc', 'pA', 0), // 零权输出：保留连接但不产正权标记
      ],
    );
    const analyzer = new SiphonAnalyzer(def);
    const report = analyzer.analyze();
    expect(report.zeroWeightArcCount).toBe(1);
    expect(report.positiveArcCount).toBe(4);
    expect(report.minimal.map((m) => m.members.sort())).toEqual([['pA', 'pB']]);
    expect(analyzer.explain(['pA', 'pB']).isSiphon).toBe(true);
  });

  it('两环并集：逐去一成员都破坏条件，却仍包含完整小环——极小性必须排除任意真子集', () => {
    const analyzer = new SiphonAnalyzer(twoRings(1, 1));
    const union = ['a1', 'a2', 'b1', 'b2'];
    expect(analyzer.explain(union).isSiphon).toBe(true);
    // 逐个去掉一个成员：4 个三元子集全部不是虹吸（单点移除检查会误判它“极小”）
    for (const pid of union) {
      const rest = union.filter((x) => x !== pid);
      const r = analyzer.explain(rest);
      expect(r.isSiphon).toBe(false);
      expect(r.violators.length).toBeGreaterThan(0);
    }
    // 但完整小环 {a1,a2} 是它的非空真子集且满足结构式
    const report = analyzer.analyze();
    const minimalMasks = report.minimal.map((m) => [...m.members].sort()).sort();
    expect(minimalMasks).toEqual([['a1', 'a2'], ['b1', 'b2']]);
    expect(report.minimal.some((m) => m.members.length === 4)).toBe(false);
    // 并集仍登记在全部虹吸集合里，只是被包含封锁剔除
    expect(report.allSiphons.some((s) => s.length === 4)).toBe(true);
    expect(report.counters.blockedCandidates).toBeGreaterThan(0);
  });

  it('计数器为真实累加：20 库所访问 2^20−1 个子集；二环小网弧检查口径确定', () => {
    const ten = new SiphonAnalyzer(tenRingsExample()).analyze();
    expect(ten.counters.subsetsVisited).toBe(2 ** 20 - 1);
    expect(ten.counters.positiveArcChecks).toBeGreaterThan(0);
    expect(ten.counters.containmentChecks).toBeGreaterThan(0);
    expect(ten.counters.residentPeak).toBe(10);
    // 证据阶段：10 个极小集各移除 2 个成员
    expect(ten.counters.evidenceSubsetChecks).toBe(20);
    expect(ten.counters.evidenceArcChecks).toBeGreaterThan(0);

    const small = new SiphonAnalyzer(twoRings(1, 1));
    const pair = small.explain(['a1', 'a2']);
    // 输出侧 2 条正权弧 + 两个生产者各 1 条输入弧 = 4 次真实弧检查
    expect(pair.arcChecks).toBe(4);
    expect(pair.violators).toEqual([]);
  });

  it('结构集合叠加当前标记：只有真全零才标不可恢复，满标记可看结构但不标丢失', () => {
    const analyzer = new SiphonAnalyzer(twoRings(1, 1));
    const members = ['a1', 'a2'];
    expect(analyzer.overlayMarking(members, { a1: 0, a2: 0 }).allZero).toBe(true);
    const partial = analyzer.overlayMarking(members, { a1: 1, a2: 0 });
    expect(partial.allZero).toBe(false);
    expect(partial.markings).toEqual([
      { placeId: 'a1', marking: 1 },
      { placeId: 'a2', marking: 0 },
    ]);
    // 结构身份不随标记改变：两种标记下 explain 结论一致
    expect(analyzer.explain(members).isSiphon).toBe(true);
  });

  it('高亮证据：给出成员库所、生产者变迁与 S 内正权弧（含消费见证弧）', () => {
    const analyzer = new SiphonAnalyzer(twoRings(1, 1));
    const h = analyzer.highlight(['a1', 'a2']);
    expect(h.placeIds.sort()).toEqual(['a1', 'a2']);
    expect(h.producerTransitionIds.sort()).toEqual(['ta12', 'ta21']);
    expect(h.arcIds.sort()).toEqual(['r1', 'r2', 'r3', 'r4']);
    expect(h.consumedWitnessArcIds.sort()).toEqual(['r1', 'r3']);
  });

  it('库所超过枚举上限时 aborted 并如实说明，不静默截断；空网正常返回空结果', () => {
    const big = makeDef(
      Array.from({ length: SIPHON_MAX_PLACES + 1 }, (_, i) => place(`p${i}`)),
      [],
    );
    const report = new SiphonAnalyzer(big).analyze();
    expect(report.aborted).toBe(true);
    expect(report.abortReason).toContain(String(SIPHON_MAX_PLACES));
    expect(report.minimal).toEqual([]);

    const empty = new SiphonAnalyzer(makeDef([], [])).analyze();
    expect(empty.aborted).toBe(false);
    expect(empty.minimal).toEqual([]);
    expect(empty.counters.subsetsVisited).toBe(0);
  });
});
