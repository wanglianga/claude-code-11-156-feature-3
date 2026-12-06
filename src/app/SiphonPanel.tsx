import { NetDefinition } from '../core/engine';
import { MinimalSiphon, ProducerWitness } from '../core/siphon';
import { SiphonAnalysisApi } from './useSiphonAnalysis';

interface SiphonPanelProps {
  api: SiphonAnalysisApi;
  committed: NetDefinition;
  marking: Record<string, number>;
  /** 草稿与已提交定义不一致（正在编辑弧/节点）：分析仍只代表已提交结构 */
  dirty: boolean;
  /** 当前标记下全机可发射变迁 id（与虹吸结构判断互不蕴含，分开呈现） */
  enabledIds: Set<string>;
}

/**
 * 虹吸集面板：只呈现由弧关系算出的结构事实，并把两种判断严格分开——
 * A. 结构式：S 满足“每个生产者都从 S 内消费”，故全零后不能自生（与标记/容量/权重大小无关）；
 * B. 当前标记叠加：只有 S 真全零才标“该组已不可恢复”，且这不自动说明别处没有可发射变迁。
 */
export function SiphonPanel({ api, committed, marking, dirty, enabledIds }: SiphonPanelProps) {
  const { report, running, stale, selectedSiphon, expandedMember, overlay, runAnalysis, selectSiphon, toggleMember } = api;
  const label = (id: string) => committed.nodes.find((n) => n.id === id)?.label ?? id;

  return (
    <section className="panel siphon-panel">
      <h3>虹吸集（结构死锁）分析</h3>
      <p className="muted small">
        非空库所集合 S 为虹吸集 ⇔ 每条向 S 任一库所产出<b>正权</b>标记的变迁，
        也从 S 至少一个库所消费正权标记（•S ⊆ S•）。该条件只看弧的有无：
        权重大小不改变结论，容量只禁更多发射，不破坏“空后仍空”。引擎逐非空库所子集检查，
        不做可达搜索，也不把未搜到的填充轨迹当结构依据。
      </p>
      <div className="btn-row">
        <button className="btn primary" onClick={runAnalysis} disabled={running}>
          {running ? '枚举子集中…' : report ? '重新枚举全部非空子集' : '枚举全部非空子集'}
        </button>
        {report && !report.aborted && (
          <span className="small muted">
            极小虹吸 {report.minimal.length} 组 · 全部虹吸（含非极小）{report.allSiphons.length} 组
          </span>
        )}
      </div>

      {stale && (
        <div className="failure-box small">
          已提交定义在分析后发生变化（发布 / 载入示例）。旧高亮已按节点身份作废，不会顺着同名库所猜测新身份，请重新枚举。
        </div>
      )}
      {dirty && !stale && (
        <div className="failure-box small">
          草稿与已提交定义不一致：以下结构结论只代表<b>已提交定义</b>。编辑输入弧会改变涉及集合的虹吸资格，
          请发布为新实验后重新枚举；旧高亮不会顺着同名库所套用到新结构。
        </div>
      )}
      {report?.aborted && (
        <div className="failure-box small"><b>枚举中止：</b>{report.abortReason}</div>
      )}

      {report && !report.aborted && (
        <>
          <h4>真实计数（不是屏幕动画）</h4>
          <table className="bench-table siphon-counter-table">
            <tbody>
              <tr><td>访问非空子集数</td><td>{report.counters.subsetsVisited}</td></tr>
              <tr><td>正权弧检查数（输出侧+输入侧）</td><td>{report.counters.positiveArcChecks}</td></tr>
              <tr><td>命中虹吸集数（含非极小）</td><td>{report.counters.siphonsFound}</td></tr>
              <tr><td>包含封锁比较次数</td><td>{report.counters.containmentChecks}</td></tr>
              <tr><td>被驻留极小集包含而封锁剔除的候选</td><td>{report.counters.blockedCandidates}</td></tr>
              <tr><td>终态驻留极小集 / 驻留峰值</td><td>{report.counters.residentMinimal} / {report.counters.residentPeak}</td></tr>
              <tr><td>极小性证据：额外子集评估 / 弧检查</td><td>{report.counters.evidenceSubsetChecks} / {report.counters.evidenceArcChecks}</td></tr>
              <tr><td>正权弧 / 零权弧（不参与结构条件）</td><td>{report.positiveArcCount} / {report.zeroWeightArcCount}</td></tr>
              <tr><td>枚举耗时</td><td>{report.counters.elapsedMs.toFixed(1)} ms</td></tr>
            </tbody>
          </table>

          <h4>全部包含极小虹吸集（{report.minimal.length}）</h4>
          {report.minimal.length === 0 ? (
            <p className="muted small">本网络不存在非空虹吸集：每个库所都能被某条不从该组消费的变迁（如无输入源变迁）重新填充。</p>
          ) : (
            <div className="siphon-chip-list">
              {report.minimal.map((m) => (
                <button
                  key={m.id}
                  className={`btn small siphon-chip ${selectedSiphon?.id === m.id ? 'primary' : ''}`}
                  onClick={() => selectSiphon(m.id)}
                  title={m.members.map(label).join('，')}
                >
                  {m.id.replace('siphon-', '虹吸 ')}（{m.members.length} 库所）
                </button>
              ))}
            </div>
          )}

          {selectedSiphon && (
            <SiphonDetail
              key={selectedSiphon.id}
              siphon={selectedSiphon}
              api={api}
              committed={committed}
              marking={marking}
              enabledIds={enabledIds}
              expandedMember={expandedMember}
              onToggleMember={toggleMember}
              allZero={overlay?.allZero ?? false}
            />
          )}
        </>
      )}
    </section>
  );
}

function SiphonDetail(props: {
  siphon: MinimalSiphon;
  api: SiphonAnalysisApi;
  committed: NetDefinition;
  marking: Record<string, number>;
  enabledIds: Set<string>;
  expandedMember: string | null;
  onToggleMember: (placeId: string) => void;
  allZero: boolean;
}) {
  const { siphon, api, committed, marking, enabledIds, expandedMember, onToggleMember, allZero } = props;
  const label = (id: string) => committed.nodes.find((n) => n.id === id)?.label ?? id;
  const check = api.analyzer.explain(siphon.members);

  return (
    <div className="siphon-detail">
      <h4>结构集合 S = {'{'}{siphon.members.map(label).join('，')}{'}'}</h4>

      {/* 判断 A：结构式结论 */}
      <div className="stat-box ok-box small">
        <b>结构事实（与当前标记无关）：</b>该组是包含极小虹吸集。一旦其全部标记为零，
        没有任何变迁能从组外向它补入标记——能生产者都必须先消费组内标记，故空后永远空、不能自恢复。
      </div>

      {/* 判断 B：当前标记叠加，与 A 分开 */}
      <div className={`stat-box small ${allZero ? 'bad-box' : 'ok-box'}`}>
        <div>
          <b>当前标记叠加：</b>
          {allZero
            ? '该组已不可恢复（所有成员当前标记均为 0）。'
            : '成员仍持有标记，结构成立但当前未丢失（满标记也可查看结构，不标已丢失）。'}
        </div>
        <div className="small">
          成员标记：{siphon.members.map((p) => `${label(p)}=${marking[p] ?? 0}`).join('，')}
        </div>
        <div className="small muted">
          这条只判断该组能否自恢复，<b>不自动说明别处没有可发射变迁</b>：
          当前全网可发射变迁 {enabledIds.size} 条（其中组的生产者 {check.producers.filter((w) => enabledIds.has(w.transitionId)).length} 条）。
        </div>
      </div>

      <h4>成员（点成员查看“去掉它后谁破坏条件”）</h4>
      <div className="siphon-member-list">
        {siphon.members.map((pid) => (
          <button
            key={pid}
            className={`btn small siphon-member ${expandedMember === pid ? 'primary' : ''}`}
            onClick={() => onToggleMember(pid)}
          >
            {label(pid)} [{marking[pid] ?? 0}]
          </button>
        ))}
      </div>
      {expandedMember && (
        <RemovalEvidenceCard
          siphon={siphon}
          removedPlaceId={expandedMember}
          api={api}
          label={label}
        />
      )}

      <h4>每个输入 S 的生产者及其消费见证</h4>
      {check.producers.length === 0 && <p className="muted small">没有任何变迁向 S 产出正权标记（如孤点 / 只消费库所）：结构条件空满足。</p>}
      <div className="witness-list">
        {check.producers.map((w) => (
          <ProducerRow key={w.transitionId} w={w} label={label} />
        ))}
      </div>

      <h4>完整极小性证据（排除任意非空真子集，不止单点移除）</h4>
      <div className="stat-box small">
        <div>已核验非空真子集 <b>{siphon.subsetExclusion.properSubsetsChecked}</b> 个（2^|S|−2），
          其中仍满足结构式者 <b>{siphon.subsetExclusion.siphonSubsets.length}</b> 个。</div>
        {siphon.subsetExclusion.siphonSubsets.length === 0 ? (
          <div className="small ok-text">✓ 不存在任何满足结构式的非空真子集，包含极小成立。</div>
        ) : (
          <div className="small bad-text">
            ✗ 仍有真子集是虹吸：{siphon.subsetExclusion.siphonSubsets.map((s) => `{${s.map(label).join(',')}}`).join('；')}
          </div>
        )}
        <div className="small muted">
          单点移除只是该证据的一部分：两个独立环的并集可能每去一个点都破坏条件，却仍包含一个完整小环，
          因此极小性按全部真子集判定。
        </div>
      </div>
    </div>
  );
}

function RemovalEvidenceCard(props: {
  siphon: MinimalSiphon;
  removedPlaceId: string;
  api: SiphonAnalysisApi;
  label: (id: string) => string;
}) {
  const { siphon, removedPlaceId, api, label } = props;
  const ev = siphon.removalEvidence.find((e) => e.removedPlaceId === removedPlaceId);
  if (!ev) return null;
  // 直接再算一次移除后的完整见证，确保展示的破坏变迁与当前弧关系一致（不依赖缓存身份）
  const live = api.analyzer.explain(ev.remainingMembers);
  return (
    <div className="stat-box touched-box small removal-card">
      <div><b>去掉 {label(removedPlaceId)} 后：</b>{live.isSiphon ? '剩余集合仍是虹吸' : `剩余集合不再是虹吸，${live.violators.length} 条变迁破坏条件`}</div>
      {live.violators.map((v) => (
        <div key={v.transitionId} className="small">
          · 变迁 <b>{label(v.transitionId)}</b> 向 {v.outputs.map((o) => label(o.placeId)).join('、')} 产出正权标记，
          但在剩余集合内没有任何正权输入（消费见证为空）。
        </div>
      ))}
      <div className="muted">该判定真实弧检查 {live.arcChecks} 次。</div>
    </div>
  );
}

function ProducerRow(props: { w: ProducerWitness; label: (id: string) => string }) {
  const { w, label } = props;
  const ok = w.consumed.length > 0;
  return (
    <div className={`check-row ${ok ? 'ok' : 'bad'}`}>
      <span>{label(w.transitionId)}</span>
      <span className="small">
        产出→{w.outputs.map((o) => `${label(o.placeId)}(权${o.weight})`).join('、')}
      </span>
      <span className="small">
        {ok
          ? `✓ 消费见证：${w.consumed.map((c) => `${label(c.placeId)}(权${c.weight})`).join('、')}`
          : '✗ 组内无正权消费（破坏者）'}
      </span>
    </div>
  );
}
