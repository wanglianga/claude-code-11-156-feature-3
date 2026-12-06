import { useCallback, useEffect, useMemo, useState } from 'react';
import { NetDefinition } from '../core/engine';
import {
  MinimalSiphon,
  SiphonAnalyzer,
  SiphonMarkingStatus,
  SiphonReport,
} from '../core/siphon';

export interface SiphonHighlight {
  placeIds: Set<string>;
  producerTransitionIds: Set<string>;
  /** S 内全部正权弧（输出弧 + 消费见证弧） */
  arcIds: Set<string>;
  /** 其中“变迁从 S 内消费”的见证弧子集 */
  consumedWitnessArcIds: Set<string>;
}

/**
 * 虹吸分析的界面状态机。
 * 分析只针对“已提交定义”；任何一次发布 / 载入示例产生新的已提交对象，
 * 旧报告与高亮立即清空——绝不顺着同名库所把旧高亮套到新结构上猜身份。
 * 结构判断（analyzer）与当前标记叠加（overlay）分开派生：满标记也能看结构，
 * 只有集合真全零才标“该组已不可恢复”。
 */
export function useSiphonAnalysis(committed: NetDefinition, marking: Record<string, number>) {
  const analyzer = useMemo(() => new SiphonAnalyzer(committed), [committed]);
  const [report, setReport] = useState<SiphonReport | null>(null);
  const [analyzedSignature, setAnalyzedSignature] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [selectedSiphonId, setSelectedSiphonId] = useState<string | null>(null);
  const [expandedMember, setExpandedMember] = useState<string | null>(null);

  const signature = `${committed.id}@${committed.updatedAt}:${committed.nodes.length}:${committed.arcs.length}`;
  /** 报告基于的结构签名与当前已提交定义不一致即为失效（草稿发布后须重新核） */
  const stale = report !== null && analyzedSignature !== signature;

  // 已提交定义切换（发布 / 载入示例 / 清空）：清掉旧报告与全部高亮，不猜新身份
  useEffect(() => {
    setReport(null);
    setAnalyzedSignature(null);
    setSelectedSiphonId(null);
    setExpandedMember(null);
    setRunning(false);
  }, [committed]);

  const runAnalysis = useCallback(() => {
    setRunning(true);
    // 先让“计算中”渲染出来，再同步执行子集枚举（20 库所约百万级子集，秒级）
    window.setTimeout(() => {
      const r = analyzer.analyze();
      setReport(r);
      setAnalyzedSignature(signature);
      setSelectedSiphonId(r.minimal[0]?.id ?? null);
      setExpandedMember(null);
      setRunning(false);
    }, 30);
  }, [analyzer, signature]);

  const selectSiphon = useCallback((id: string | null) => {
    setSelectedSiphonId(id);
    setExpandedMember(null);
  }, []);

  /** 点某成员：展示把它去掉后由哪些变迁破坏条件；再点一次收起 */
  const toggleMember = useCallback((placeId: string) => {
    setExpandedMember((prev) => (prev === placeId ? null : placeId));
  }, []);

  const selectedSiphon: MinimalSiphon | null = useMemo(() => {
    if (!report || !selectedSiphonId) return report?.minimal[0] ?? null;
    return report.minimal.find((m) => m.id === selectedSiphonId) ?? report.minimal[0] ?? null;
  }, [report, selectedSiphonId]);

  const overlay: SiphonMarkingStatus | null = useMemo(
    () => (selectedSiphon ? analyzer.overlayMarking(selectedSiphon.members, marking) : null),
    [analyzer, selectedSiphon, marking],
  );

  const highlight: SiphonHighlight | null = useMemo(() => {
    if (!selectedSiphon) return null;
    const h = analyzer.highlight(selectedSiphon.members);
    return {
      placeIds: new Set(h.placeIds),
      producerTransitionIds: new Set(h.producerTransitionIds),
      arcIds: new Set(h.arcIds),
      consumedWitnessArcIds: new Set(h.consumedWitnessArcIds),
    };
  }, [analyzer, selectedSiphon]);

  return {
    analyzer,
    report,
    running,
    stale,
    selectedSiphon,
    expandedMember,
    overlay,
    highlight,
    runAnalysis,
    selectSiphon,
    toggleMember,
  };
}

export type SiphonAnalysisApi = ReturnType<typeof useSiphonAnalysis>;
