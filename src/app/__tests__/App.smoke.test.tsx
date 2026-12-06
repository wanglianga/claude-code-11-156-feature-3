import { describe, it, expect } from 'vitest';
import { renderToString } from 'react-dom/server';
import App from '../App';
import { SiphonPanel } from '../SiphonPanel';
import { SiphonAnalyzer } from '../../core/siphon';
import { tenRingsExample } from '../../core/examples';
import { SiphonAnalysisApi } from '../useSiphonAnalysis';

describe('App 渲染冒烟（node 环境 SSR，不触发 effect/IndexedDB）', () => {
  it('默认示例可完整渲染出标题、画布、并发步面板与基准入口', () => {
    const html = renderToString(<App />);
    expect(html).toContain('加权标记网实验室');
    expect(html).toContain('并发步');
    expect(html).toContain('满容交换');
    expect(html).toContain('net-canvas');
    expect(html).toContain('虹吸集（结构）');
    // 默认网两条变迁都应渲染
    expect(html).toContain('T1 P1→P2');
    expect(html).toContain('T2 P2→P1');
  });

  it('虹吸面板可基于真实分析报告渲染出计数、极小集与极小性证据', () => {
    const def = tenRingsExample();
    const analyzer = new SiphonAnalyzer(def);
    const report = analyzer.analyze();
    const selectedSiphon = report.minimal[0];
    const rawHighlight = analyzer.highlight(selectedSiphon.members);
    const api: SiphonAnalysisApi = {
      analyzer,
      report,
      running: false,
      stale: false,
      selectedSiphon,
      expandedMember: null,
      overlay: analyzer.overlayMarking(selectedSiphon.members, {}),
      highlight: {
        placeIds: new Set(rawHighlight.placeIds),
        producerTransitionIds: new Set(rawHighlight.producerTransitionIds),
        arcIds: new Set(rawHighlight.arcIds),
        consumedWitnessArcIds: new Set(rawHighlight.consumedWitnessArcIds),
      },
      runAnalysis: () => undefined,
      selectSiphon: () => undefined,
      toggleMember: () => undefined,
    };
    const html = renderToString(
      <SiphonPanel api={api} committed={def} marking={{}} dirty={false} enabledIds={new Set()} />,
    );
    expect(html).toContain('虹吸集（结构死锁）分析');
    expect(html).toContain('1048575'); // 访问子集 2^20−1
    expect(html).toContain('包含极小虹吸集');
    expect(html).toContain('完整极小性证据');
    expect(html).toContain('该组已不可恢复'); // 空标记叠加 -> 真全零
  });
});
