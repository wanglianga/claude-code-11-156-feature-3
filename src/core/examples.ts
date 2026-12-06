import { Arc, NetDefinition, NetNode, genId } from './engine';

function def(name: string, nodes: NetNode[], arcs: Arc[]): NetDefinition {
  const now = Date.now();
  return { id: genId('p').replace(/^p_/, 'net_'), name, nodes, arcs, createdAt: now, updatedAt: now };
}

const P = (id: string, label: string, x: number, y: number, initialMarking: number, capacity: number): NetNode => ({
  id, kind: 'place', label, x, y, initialMarking, capacity,
});
const T = (id: string, label: string, x: number, y: number): NetNode => ({
  id, kind: 'transition', label, x, y,
});
const A = (source: string, target: string, weight = 1): Arc => ({ id: genId('a'), source, target, weight });

/** 两满库所交换：各自单发超容，合成一步原子成功 */
export function swapExample(): NetDefinition {
  return def(
    '满容交换（并发步语义）',
    [
      P('p1', 'P1 满 1/1', 180, 160, 1, 1),
      P('p2', 'P2 满 1/1', 480, 160, 1, 1),
      T('t1', 'T1 P1→P2', 330, 90),
      T('t2', 'T2 P2→P1', 330, 240),
    ],
    [
      A('p1', 't1'), A('t1', 'p2'),
      A('p2', 't2'), A('t2', 'p1'),
    ],
  );
}

/** 一库所 1 枚、两条各耗 1 的变迁：不能同发，次数 2 也失败 */
export function conflictExample(): NetDefinition {
  return def(
    '资源冲突（短缺解释）',
    [
      P('p', 'P 1/5', 330, 170, 1, 5),
      T('tA', 'TA 耗 1', 180, 300),
      T('tB', 'TB 耗 1', 480, 300),
    ],
    [A('p', 'tA'), A('p', 'tB')],
  );
}

/** 无输入生产者 / 无输出消费者 + 容量边界 */
export function producerConsumerExample(): NetDefinition {
  return def(
    '生产者 / 消费者',
    [
      P('buf', '缓冲 2/5', 360, 180, 2, 5),
      T('prod', '生产者（无输入）', 160, 180),
      T('cons', '消费者（无输出）', 580, 180),
    ],
    [A('prod', 'buf', 3), A('buf', 'cons', 2)],
  );
}

/** 净零自环：零标记时禁用，强调自环输入资格不省略 */
export function selfLoopExample(): NetDefinition {
  return def(
    '净零自环资格',
    [
      P('p', 'P 0/5', 360, 150, 0, 5),
      T('t', '自环变迁', 360, 300),
    ],
    [A('p', 't'), A('t', 'p')],
  );
}

/** 构造 N 个互不相连的二库所环（每环 p_i_A/p_i_B + 两条相反变迁，弧权均 1） */
function buildRings(ringCount: number): { nodes: NetNode[]; arcs: Arc[] } {
  const nodes: NetNode[] = [];
  const arcs: Arc[] = [];
  for (let i = 0; i < ringCount; i += 1) {
    const pA = `p_${i}_A`;
    const pB = `p_${i}_B`;
    const tAB = `t_${i}_AB`;
    const tBA = `t_${i}_BA`;
    const col = (i % 5) * 225;
    const row = Math.floor(i / 5) * 300;
    nodes.push(
      P(pA, `P${i}A 1/1`, 90 + col, 150 + row, 1, 1),
      P(pB, `P${i}B 0/1`, 200 + col, 150 + row, 0, 1),
      T(tAB, `T${i}AB`, 145 + col, 95 + row),
      T(tBA, `T${i}BA`, 145 + col, 205 + row),
    );
    arcs.push(
      A(pA, tAB), A(tAB, pB),
      A(pB, tBA), A(tBA, pA),
    );
  }
  return { nodes, arcs };
}

/**
 * 10 个独立二库所环（20 库所）：每个环的一对库所是一个虹吸集，
 * 全部包含极小虹吸集应恰为 10 对，程序由弧关系算出，不做可达搜索。
 */
export function tenRingsExample(): NetDefinition {
  const { nodes, arcs } = buildRings(10);
  return def('10 个独立二库所环（极小虹吸 = 10 对）', nodes, arcs);
}

/**
 * 同构 10 环，再加一条无输入源变迁直接生产环 0 的 p_0_A：
 * 该源变迁向环 0 产出正权标记却不从环内消费，环 0 失去虹吸资格，其余 9 对保留。
 */
export function tenRingsWithSourceExample(): NetDefinition {
  const { nodes, arcs } = buildRings(10);
  nodes.push(T('t_src', '源变迁（无输入直产 P0A）', 40, 90));
  arcs.push(A('t_src', 'p_0_A'));
  return def('10 环 + 源变迁（环 0 非虹吸，余 9 对）', nodes, arcs);
}

/**
 * 结构特例厨房水槽，全部不借可达搜索：
 * - 孤点库所（无任何弧）
 * - 只消费不产出的库所（接无输出变迁）
 * - 净零自环库所
 * - 无输入源变迁直产的库所（自身不是虹吸）
 * - 一个普通二库所环
 */
export function structuralCasesExample(): NetDefinition {
  return def(
    '结构特例：孤点 / 汇 / 自环 / 源 / 环',
    [
      P('p_iso', '孤点（无弧）0/5', 90, 110, 0, 5),
      P('p_sink', '只消费库所 1/5', 300, 110, 1, 5),
      T('t_drain', '排泄变迁（无输出）', 300, 240),
      P('p_loop', '自环库所 1/5', 510, 110, 1, 5),
      T('t_loop', '自环变迁', 510, 240),
      T('t_feed', '源变迁（无输入）', 720, 240),
      P('p_buf', '被源直产库所 0/5', 720, 110, 0, 5),
      T('t_use', '消费 buf（无输出）', 850, 240),
      P('p_r1', '环库所 R1 1/1', 980, 110, 1, 1),
      P('p_r2', '环库所 R2 0/1', 1100, 110, 0, 1),
      T('t_r12', 'R1→R2', 1040, 60),
      T('t_r21', 'R2→R1', 1040, 160),
    ],
    [
      A('p_sink', 't_drain'),
      A('p_loop', 't_loop'), A('t_loop', 'p_loop'),
      A('t_feed', 'p_buf'),
      A('p_buf', 't_use'),
      A('p_r1', 't_r12'), A('t_r12', 'p_r2'),
      A('p_r2', 't_r21'), A('t_r21', 'p_r1'),
    ],
  );
}

export function defaultNet(): NetDefinition {
  return swapExample();
}

export const EXAMPLES: Array<{ key: string; title: string; build: () => NetDefinition }> = [
  { key: 'swap', title: '满容交换（并发步）', build: swapExample },
  { key: 'conflict', title: '资源冲突', build: conflictExample },
  { key: 'pc', title: '生产者/消费者', build: producerConsumerExample },
  { key: 'selfloop', title: '净零自环', build: selfLoopExample },
  { key: 'rings10', title: '10 环虹吸', build: tenRingsExample },
  { key: 'rings10src', title: '10 环+源变迁', build: tenRingsWithSourceExample },
  { key: 'struct', title: '结构特例（孤点/汇/自环/源）', build: structuralCasesExample },
];
