// ============================================================
// DSS PLM — RCATools Enhanced Component
// Drop-in replacement for the RCATools function in CAPA.jsx
// Features:
//   • 5 Whys with up to 7 levels, save/load from DB
//   • Fishbone (Ishikawa) — dynamic SVG, all 6M categories,
//     save to CAPA, load previously saved fishbones
//   • Pareto — real Recharts ComposedChart (bar + cumulative
//     line), save to CAPA, load past analyses, CSV export
// ============================================================
import React, { useState, useCallback, useEffect } from 'react';
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer, ReferenceLine,
} from 'recharts';
import { capaAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';

// ── Constants ─────────────────────────────────────────────────
const FISHBONE_CATEGORIES = [
  'Man (People)', 'Machine (Equipment)', 'Method (Process)',
  'Material', 'Measurement', 'Environment',
];

const CAT_COLORS = {
  'Man (People)':       '#3182ce',
  'Machine (Equipment)':'#e53e3e',
  'Method (Process)':   '#805ad5',
  'Material':           '#d69e2e',
  'Measurement':        '#319795',
  'Environment':        '#38a169',
};

// ── Fishbone SVG (dynamic, data-driven) ───────────────────────
function FishboneSVG({ problem, data, activeCat, onCatClick }) {
  const W = 980, H = 480, spineY = 240;
  const HEAD_X = 900, TAIL_X = 50;

  const CATS = [
    { name:'Man (People)',         upper:true,  anchorX:205, tipX:82,  tipY:68  },
    { name:'Method (Process)',     upper:true,  anchorX:415, tipX:292, tipY:68  },
    { name:'Environment',          upper:true,  anchorX:625, tipX:502, tipY:68  },
    { name:'Machine (Equipment)',  upper:false, anchorX:205, tipX:82,  tipY:412 },
    { name:'Material',             upper:false, anchorX:415, tipX:292, tipY:412 },
    { name:'Measurement',          upper:false, anchorX:625, tipX:502, tipY:412 },
  ];

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg
        width="100%"
        viewBox={`0 0 ${W} ${H}`}
        style={{ minWidth: 700, display: 'block' }}
        id="fishbone-svg-el"
      >
        <defs>
          <marker id="fb-arrow" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">
            <polygon points="0 0, 9 3.5, 0 7" fill="#2d3748" />
          </marker>
        </defs>

        {/* Background */}
        <rect width={W} height={H} fill="#f8fafc" rx={4} />
        <rect x={0} y={0} width={W} height={32} fill="#2d3748" rx={4} />
        <rect x={0} y={28} width={W} height={4} fill="#2d3748" />
        <text x={W / 2} y={21} textAnchor="middle" fontSize={11} fontWeight="700" fill="white" letterSpacing={1.5}>
          FISHBONE (ISHIKAWA) — CAUSE AND EFFECT DIAGRAM
        </text>

        {/* Spine */}
        <line x1={TAIL_X + 56} y1={spineY} x2={HEAD_X - 54} y2={spineY}
          stroke="#2d3748" strokeWidth={5} strokeLinecap="round"
          markerEnd="url(#fb-arrow)" />

        {/* Tail */}
        <polygon
          points={`${TAIL_X},${spineY} ${TAIL_X + 38},${spineY - 44} ${TAIL_X + 56},${spineY} ${TAIL_X + 38},${spineY + 44}`}
          fill="#4a5568"
        />

        {/* Head — fish eye */}
        <ellipse cx={HEAD_X} cy={spineY} rx={54} ry={52} fill="#e53e3e" />
        <ellipse cx={HEAD_X} cy={spineY} rx={54} ry={52} fill="none" stroke="#c53030" strokeWidth={2.5} />
        <circle cx={HEAD_X + 22} cy={spineY - 22} r={8} fill="white" />
        <circle cx={HEAD_X + 24} cy={spineY - 21} r={4} fill="#1a202c" />

        {/* Problem text in head */}
        {(() => {
          const words = (problem || 'EFFECT').split(' ');
          const lines = []; let cur = '';
          words.forEach(w => {
            if ((cur + ' ' + w).trim().length <= 8) cur = (cur + ' ' + w).trim();
            else { if (cur) lines.push(cur); cur = w; }
          });
          if (cur) lines.push(cur);
          const display = lines.slice(0, 4);
          return display.map((line, i) => (
            <text key={i}
              x={HEAD_X} y={spineY - (display.length - 1) * 9 + i * 18}
              textAnchor="middle" dominantBaseline="middle"
              fill="white" fontSize={10} fontWeight="700"
            >{line}</text>
          ));
        })()}

        {/* Anchor dots on spine */}
        {[205, 415, 625].map(x => (
          <circle key={x} cx={x} cy={spineY} r={6} fill="#2d3748" stroke="#f8fafc" strokeWidth={2} />
        ))}

        {/* Category bones */}
        {CATS.map(({ name, upper, anchorX, tipX, tipY }) => {
          const color     = CAT_COLORS[name] || '#718096';
          const isActive  = activeCat === name;
          const rawCauses = data[name] || [];
          const causeTexts = rawCauses.map(c => (typeof c === 'string' ? c : c?.text || '')).filter(Boolean);
          const shortName  = name.split(' ')[0] + (name.includes('(') ? ' ' + name.split('(')[1].replace(')', '') : '');

          return (
            <g key={name} onClick={() => onCatClick && onCatClick(name)} style={{ cursor: 'pointer' }}>
              {/* Active highlight glow */}
              {isActive && (
                <line x1={anchorX} y1={spineY} x2={tipX} y2={tipY}
                  stroke={color} strokeWidth={14} opacity={0.18} strokeLinecap="round" />
              )}
              {/* Bone line */}
              <line x1={anchorX} y1={spineY} x2={tipX} y2={tipY}
                stroke={isActive ? color : color + 'aa'} strokeWidth={isActive ? 4 : 2.8}
                strokeLinecap="round" />
              {/* Category label box */}
              <rect x={tipX - 58} y={upper ? tipY - 27 : tipY + 8}
                width={116} height={20} rx={4}
                fill={isActive ? color : 'white'}
                stroke={color} strokeWidth={1.8} />
              <text x={tipX} y={upper ? tipY - 13 : tipY + 21}
                textAnchor="middle" fontSize={10} fontWeight="700"
                fill={isActive ? 'white' : color}>
                {shortName}
              </text>
              {/* Cause count badge */}
              {causeTexts.length > 0 && (
                <g>
                  <circle cx={tipX + 56} cy={upper ? tipY - 16 : tipY + 16} r={10} fill={color} />
                  <text x={tipX + 56} y={upper ? tipY - 13 : tipY + 19}
                    textAnchor="middle" fontSize={9} fill="white" fontWeight="700">
                    {causeTexts.length}
                  </text>
                </g>
              )}
              {/* Individual causes as rib lines */}
              {causeTexts.slice(0, 8).map((cause, j) => {
                const t   = 0.16 + j * 0.105;
                const bx  = anchorX + (tipX - anchorX) * t;
                const by  = spineY + (tipY - spineY) * t;
                const sx  = bx - 38;
                const sy  = upper ? by - 38 : by + 38;
                return (
                  <g key={j}>
                    <line x1={bx} y1={by} x2={sx} y2={sy}
                      stroke={color + '90'} strokeWidth={1.5} strokeLinecap="round" />
                    <circle cx={bx} cy={by} r={2.5} fill={color} opacity={0.85} />
                    <text x={sx - 4} y={upper ? sy - 4 : sy + 10}
                      textAnchor="end" fontSize={8.5} fill="#2d3748">
                      {cause.length > 17 ? cause.slice(0, 16) + '…' : cause}
                    </text>
                  </g>
                );
              })}
              {causeTexts.length > 8 && (
                <text x={(anchorX + tipX) / 2 - 5} y={upper ? spineY - 30 : spineY + 40}
                  textAnchor="middle" fontSize={8} fill={color} fontStyle="italic">
                  +{causeTexts.length - 8} more
                </text>
              )}
            </g>
          );
        })}

        <text x={W - 8} y={H - 6} textAnchor="end" fontSize={8} fill="#a0aec0" fontStyle="italic">
          DSS PLM — Quality & CAPA Management
        </text>
      </svg>
    </div>
  );
}

// ── Pareto Recharts Component ─────────────────────────────────
function ParetoChart({ data }) {
  if (!data || data.length === 0) {
    return (
      <div style={{ textAlign: 'center', color: '#a0aec0', padding: 40, fontSize: 13 }}>
        Enter data to see Pareto chart
      </div>
    );
  }

  // Compute cumulative percentages
  const total = data.reduce((s, d) => s + d.count, 0);
  let cum = 0;
  const chartData = data.map(d => {
    cum += d.count;
    return {
      ...d,
      pct:    Math.round((d.count / total) * 100),
      cumPct: Math.round((cum / total) * 100),
    };
  });

  const vitalFew = chartData.filter(d => d.cumPct <= 80).length;

  return (
    <div>
      <ResponsiveContainer width="100%" height={260}>
        <ComposedChart data={chartData} margin={{ top: 10, right: 30, bottom: 60, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis
            dataKey="category"
            tick={{ fontSize: 11 }}
            angle={-35}
            textAnchor="end"
            interval={0}
          />
          <YAxis yAxisId="left" tick={{ fontSize: 11 }} label={{ value: 'Count', angle: -90, position: 'insideLeft', style: { fontSize: 11 } }} />
          <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tick={{ fontSize: 11 }}
            label={{ value: 'Cum %', angle: 90, position: 'insideRight', style: { fontSize: 11 } }} />
          <Tooltip
            contentStyle={{ fontSize: 12, borderRadius: 6 }}
            formatter={(v, name) => [name === 'cumPct' ? `${v}%` : v, name === 'cumPct' ? 'Cumulative %' : 'Count']}
          />
          <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
          <Bar yAxisId="left" dataKey="count" name="Frequency" fill="#3182ce" radius={[4, 4, 0, 0]} />
          <Line yAxisId="right" type="monotone" dataKey="cumPct" name="Cumulative %" stroke="#e53e3e" strokeWidth={2} dot={{ r: 4, fill: '#e53e3e' }} />
          <ReferenceLine yAxisId="right" y={80} stroke="#f6ad55" strokeDasharray="6 3"
            label={{ value: '80%', position: 'right', fontSize: 11, fill: '#f6ad55' }} />
        </ComposedChart>
      </ResponsiveContainer>

      <div style={{ marginTop: 10, padding: '8px 12px', background: '#fffbeb', borderRadius: 6, fontSize: 12, border: '1px solid #f6e05e' }}>
        🎯 <strong>Vital Few:</strong> {vitalFew} of {chartData.length} categories account for ~80% of issues.
        <strong> Trivial Many:</strong> {chartData.length - vitalFew} categories.
        Total count: <strong>{total}</strong>
      </div>
    </div>
  );
}

// ── Saved RCA Record viewer ───────────────────────────────────
function SavedRCAPanel({ rcaRecords }) {
  const [expanded, setExpanded] = useState(null);

  if (!rcaRecords?.length) {
    return (
      <div style={{ textAlign: 'center', color: '#a0aec0', padding: 30, fontSize: 13 }}>
        No RCA records saved for this CAPA yet
      </div>
    );
  }

  return (
    <div>
      {rcaRecords.map((rca, i) => {
        const isOpen = expanded === i;
        const method = rca.method === '5whys' ? '5 Whys Analysis'
          : rca.method === 'fishbone' ? 'Fishbone (Ishikawa)'
          : 'Pareto Analysis';
        const icon = rca.method === '5whys' ? '❓' : rca.method === 'fishbone' ? '🐟' : '📊';

        return (
          <div key={i} style={{ border: '1px solid #e2e8f0', borderRadius: 8, marginBottom: 10, overflow: 'hidden' }}>
            <div
              onClick={() => setExpanded(isOpen ? null : i)}
              style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                padding: '12px 16px', cursor: 'pointer',
                background: isOpen ? '#ebf8ff' : '#f7fafc',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 18 }}>{icon}</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{method}</div>
                  <div style={{ fontSize: 11, color: '#a0aec0' }}>
                    By {rca.createdBy} · {rca.createdAt ? new Date(rca.createdAt).toLocaleString() : '—'}
                  </div>
                </div>
              </div>
              <span style={{ fontSize: 14, color: '#718096' }}>{isOpen ? '▲' : '▼'}</span>
            </div>

            {isOpen && (
              <div style={{ padding: 16, borderTop: '1px solid #e2e8f0' }}>
                {rca.method === '5whys' && rca.data && (
                  <div>
                    {rca.data.problem && (
                      <div style={{ marginBottom: 12, padding: 10, background: '#f0fff4', borderRadius: 6, borderLeft: '3px solid #38a169' }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#276749', marginBottom: 4 }}>PROBLEM STATEMENT</div>
                        <div style={{ fontSize: 13 }}>{rca.data.problem}</div>
                      </div>
                    )}
                    {(rca.data.whys || []).filter(w => w.q).map((w, j) => (
                      <div key={j} style={{ display: 'flex', gap: 12, marginBottom: 10 }}>
                        <div style={{
                          minWidth: 28, height: 28, borderRadius: '50%', background: '#3182ce',
                          color: 'white', fontWeight: 700, fontSize: 12,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>W{j + 1}</div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{w.q}</div>
                          {w.a && <div style={{ fontSize: 12, color: '#4a5568', marginTop: 3 }}>→ {w.a}</div>}
                        </div>
                      </div>
                    ))}
                    {rca.data.rootCause && (
                      <div style={{ marginTop: 12, padding: 10, background: '#fff5f5', borderRadius: 6, borderLeft: '3px solid #e53e3e' }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#c53030', marginBottom: 4 }}>ROOT CAUSE</div>
                        <div style={{ fontSize: 13 }}>{rca.data.rootCause}</div>
                      </div>
                    )}
                  </div>
                )}

                {rca.method === 'fishbone' && rca.data && (
                  <div>
                    <FishboneSVG
                      problem={rca.data.problem || ''}
                      data={(rca.data.categories || []).reduce((acc, cat) => ({
                        ...acc, [cat.name]: cat.causes || [],
                      }), {})}
                      activeCat={null}
                      onCatClick={null}
                    />
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 12 }}>
                      {(rca.data.categories || []).filter(c => c.causes?.length > 0).map(cat => (
                        <div key={cat.name} style={{
                          background: '#f7fafc', border: `1px solid ${CAT_COLORS[cat.name] || '#e2e8f0'}44`,
                          borderRadius: 6, padding: 10,
                        }}>
                          <div style={{ fontWeight: 700, fontSize: 11, color: CAT_COLORS[cat.name] || '#718096', marginBottom: 6 }}>
                            {cat.name}
                          </div>
                          {cat.causes.map((c, k) => (
                            <div key={k} style={{ fontSize: 11, color: '#4a5568', padding: '2px 0' }}>• {c}</div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {rca.method === 'pareto' && rca.data && (
                  <div>
                    <ParetoChart data={rca.data.items || []} />
                    {rca.data.total && (
                      <div style={{ marginTop: 8, fontSize: 12, color: '#718096' }}>
                        Total defects/issues: <strong>{rca.data.total}</strong>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Main RCATools Export ──────────────────────────────────────
export default function RCATools({ capas }) {
  const { addToast } = useToast();
  const [selectedCapa, setSelectedCapa]     = useState('');
  const [selectedCapaData, setSelectedCapaData] = useState(null);
  const [rcaMethod, setRcaMethod]           = useState('5whys');
  const [viewSaved, setViewSaved]           = useState(false);

  // 5 Whys state
  const [problem, setProblem]               = useState('');
  const [whys, setWhys]                     = useState(Array.from({length:5}, () => ({q:'',a:''})));
  const [rootCause5why, setRootCause5why]   = useState('');

  // Fishbone state
  const [fishboneProblem, setFishboneProblem] = useState('');
  const [fishboneData, setFishboneData]       = useState(
    FISHBONE_CATEGORIES.reduce((a, c) => ({...a, [c]: ['']}), {})
  );
  const [activeFishCat, setActiveFishCat]   = useState(FISHBONE_CATEGORIES[0]);

  // Pareto state
  const [paretoInput, setParetoInput] = useState(
    Array.from({length:5}, () => ({category:'', count:0}))
  );

  // Load CAPA detail when selected
  useEffect(() => {
    if (!selectedCapa) { setSelectedCapaData(null); return; }
    capaAPI.get(selectedCapa)
      .then(r => setSelectedCapaData(r.data))
      .catch(() => {});
  }, [selectedCapa]);

  const saveRCA = async (method, data) => {
    if (!selectedCapa) { addToast('Please select a CAPA first', 'error'); return; }
    try {
      await capaAPI.addRCA(selectedCapa, { method, data });
      addToast(
        `${method==='5whys'?'5 Whys':method==='fishbone'?'Fishbone':'Pareto'} RCA saved to ${selectedCapa}`,
        'success'
      );
      // Reload CAPA to show newly saved RCA
      const r = await capaAPI.get(selectedCapa);
      setSelectedCapaData(r.data);
    } catch (err) { addToast(err.response?.data?.error || 'Failed to save RCA', 'error'); }
  };

  const exportFishboneSVG = () => {
    const el = document.getElementById('fishbone-svg-el');
    if (!el) { addToast('No diagram to export', 'error'); return; }
    const svgData = new XMLSerializer().serializeToString(el);
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `fishbone-${(fishboneProblem||'diagram').replace(/[^a-z0-9]/gi,'-').slice(0,32)}.svg`;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
    addToast('Fishbone SVG exported', 'success');
  };

  const exportParetoCSV = () => {
    const rows = paretoCalc.map(d => `${d.category},${d.count},${d.pct}%,${d.cumPct}%`);
    const csv  = ['Category,Count,Percentage,Cumulative%', ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = 'pareto-analysis.csv';
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
    addToast('Pareto CSV exported', 'success');
  };

  // Pareto calculation
  const paretoValid = paretoInput.filter(p => p.category && p.count > 0)
    .sort((a, b) => b.count - a.count);
  const paretoTotal = paretoValid.reduce((s, p) => s + p.count, 0);
  let cumPct = 0;
  const paretoCalc = paretoValid.map(p => {
    cumPct += p.count;
    return {
      ...p,
      pct:    Math.round((p.count / paretoTotal) * 100),
      cumPct: Math.round((cumPct / paretoTotal) * 100),
    };
  });

  const openCapas = capas.filter(c => c.status !== 'closed');

  return (
    <div>
      {/* CAPA Selection + Method */}
      <div style={{ display:'flex', gap:16, marginBottom:16, flexWrap:'wrap', alignItems:'flex-end' }}>
        <div style={{ flex:2, minWidth:260 }}>
          <label style={{ fontSize:11, fontWeight:700, textTransform:'uppercase', color:'#718096', display:'block', marginBottom:4 }}>
            CAPA for RCA
          </label>
          <select
            value={selectedCapa}
            onChange={e => setSelectedCapa(e.target.value)}
            style={{ width:'100%', padding:'8px 12px', borderRadius:6, border:'1px solid #e2e8f0', fontSize:13, background:'#fff' }}
          >
            <option value="">— Select CAPA —</option>
            {openCapas.map(c => (
              <option key={c.id} value={c.id}>
                {c.capaNumber || c.id} — {c.title}
              </option>
            ))}
          </select>
        </div>
        <div style={{ flex:1, minWidth:200 }}>
          <label style={{ fontSize:11, fontWeight:700, textTransform:'uppercase', color:'#718096', display:'block', marginBottom:4 }}>
            RCA Method
          </label>
          <select
            value={rcaMethod}
            onChange={e => setRcaMethod(e.target.value)}
            style={{ width:'100%', padding:'8px 12px', borderRadius:6, border:'1px solid #e2e8f0', fontSize:13, background:'#fff' }}
          >
            <option value="5whys">❓ 5 Whys Analysis</option>
            <option value="fishbone">🐟 Fishbone (Ishikawa) Diagram</option>
            <option value="pareto">📊 Pareto Analysis</option>
          </select>
        </div>
        {selectedCapa && (
          <button
            onClick={() => setViewSaved(v => !v)}
            style={{ padding:'8px 14px', borderRadius:6, border:'1px solid #3182ce', background: viewSaved ? '#3182ce' : 'transparent', color: viewSaved ? 'white' : '#3182ce', fontSize:12, fontWeight:700, cursor:'pointer', whiteSpace:'nowrap' }}
          >
            {viewSaved ? '← Back to Editor' : `📋 Saved RCA (${selectedCapaData?.rcaRecords?.length || 0})`}
          </button>
        )}
      </div>

      {/* Saved RCA Panel */}
      {viewSaved && selectedCapaData && (
        <div className="card" style={{ marginBottom:16 }}>
          <div style={{ padding:'12px 16px', fontWeight:700, borderBottom:'1px solid #e2e8f0', fontSize:13 }}>
            Saved RCA Records — {selectedCapaData.capaNumber || selectedCapaData.id}
          </div>
          <div style={{ padding:16 }}>
            <SavedRCAPanel rcaRecords={selectedCapaData.rcaRecords || []} />
          </div>
        </div>
      )}

      {!viewSaved && (
        <>
          {/* ── 5 WHYS ── */}
          {rcaMethod === '5whys' && (
            <div className="card">
              <div style={{ padding:'12px 16px', fontWeight:700, borderBottom:'1px solid #e2e8f0', display:'flex', justifyContent:'space-between' }}>
                <span>5 Whys Analysis — Iterative Root Cause Interrogation</span>
                <span style={{ fontSize:11, color:'#a0aec0' }}>Min 3 levels · Max 7 levels</span>
              </div>
              <div style={{ padding:16 }}>
                <div style={{ background:'#ebf8ff', border:'1px solid #bee3f8', borderRadius:6, padding:'10px 14px', marginBottom:16, fontSize:13 }}>
                  ℹ️ Start with the problem, ask "Why?" until the root cause is found.
                </div>

                {/* Problem */}
                <div style={{ marginBottom:14 }}>
                  <label style={{ fontSize:11, fontWeight:700, textTransform:'uppercase', color:'#718096', display:'block', marginBottom:4 }}>Problem Statement</label>
                  <textarea
                    style={{ width:'100%', padding:'8px 12px', borderRadius:6, border:'1px solid #e2e8f0', fontSize:13, minHeight:60, resize:'vertical' }}
                    placeholder="Clearly describe the problem or nonconformance…"
                    value={problem}
                    onChange={e => setProblem(e.target.value)}
                  />
                </div>

                {/* Why chain */}
                {whys.map((w, i) => (
                  <div key={i} style={{ display:'flex', gap:12, marginBottom:12 }}>
                    <div style={{
                      minWidth:36, height:36, borderRadius:'50%',
                      background: i < 3 ? '#3182ce' : '#e53e3e',
                      color:'white', fontWeight:800, fontSize:13,
                      display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0,
                    }}>W{i+1}</div>
                    <div style={{ flex:1 }}>
                      <input
                        style={{ width:'100%', padding:'7px 10px', borderRadius:6, border:'1px solid #e2e8f0', fontSize:13, marginBottom:6 }}
                        placeholder={`Why does this happen? (Level ${i+1})`}
                        value={w.q}
                        onChange={e => setWhys(p => p.map((x,j) => j===i ? {...x, q:e.target.value} : x))}
                      />
                      <input
                        style={{ width:'100%', padding:'7px 10px', borderRadius:6, border:'1px solid #e2e8f0', fontSize:13 }}
                        placeholder="Answer / evidence / data…"
                        value={w.a}
                        onChange={e => setWhys(p => p.map((x,j) => j===i ? {...x, a:e.target.value} : x))}
                      />
                    </div>
                    {i < whys.length - 1 && (
                      <div style={{ alignSelf:'center', color:'#a0aec0', fontSize:18 }}>↓</div>
                    )}
                  </div>
                ))}

                <div style={{ display:'flex', gap:8, marginBottom:16 }}>
                  <button
                    style={{ padding:'5px 12px', borderRadius:6, border:'1px solid #e2e8f0', background:'white', fontSize:12, cursor:'pointer' }}
                    onClick={() => setWhys(p => [...p, {q:'',a:''}])}
                    disabled={whys.length >= 7}
                  >+ Add Why</button>
                  <button
                    style={{ padding:'5px 12px', borderRadius:6, border:'1px solid #e2e8f0', background:'white', fontSize:12, cursor:'pointer' }}
                    onClick={() => setWhys(p => p.slice(0, -1))}
                    disabled={whys.length <= 3}
                  >- Remove Last</button>
                </div>

                {/* Root Cause */}
                <div style={{ marginBottom:16 }}>
                  <label style={{ fontSize:11, fontWeight:700, textTransform:'uppercase', color:'#276749', display:'block', marginBottom:4 }}>
                    ✅ Identified Root Cause
                  </label>
                  <textarea
                    style={{ width:'100%', padding:'8px 12px', borderRadius:6, border:'2px solid #38a169', fontSize:13, minHeight:64, resize:'vertical' }}
                    placeholder="Document the final root cause identified through this analysis…"
                    value={rootCause5why}
                    onChange={e => setRootCause5why(e.target.value)}
                  />
                </div>

                <div style={{ display:'flex', justifyContent:'flex-end', gap:8 }}>
                  <button
                    style={{ padding:'7px 16px', borderRadius:6, border:'1px solid #e2e8f0', background:'white', fontSize:13, cursor:'pointer' }}
                    onClick={() => { setProblem(''); setRootCause5why(''); setWhys(Array.from({length:5}, ()=>({q:'',a:''}))); }}
                  >Clear</button>
                  <button
                    style={{ padding:'7px 16px', borderRadius:6, border:'none', background: (!selectedCapa||!whys.some(w=>w.q)) ? '#a0aec0' : '#3182ce', color:'white', fontSize:13, fontWeight:700, cursor:'pointer' }}
                    disabled={!selectedCapa || !whys.some(w => w.q)}
                    onClick={() => saveRCA('5whys', { problem, whys: whys.filter(w=>w.q), rootCause: rootCause5why })}
                  >💾 Save RCA to CAPA</button>
                </div>
              </div>
            </div>
          )}

          {/* ── FISHBONE ── */}
          {rcaMethod === 'fishbone' && (
            <div className="card">
              <div style={{ padding:'12px 16px', fontWeight:700, borderBottom:'1px solid #e2e8f0', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                <span>Fishbone (Ishikawa) Diagram — Cause-and-Effect Analysis</span>
                <button
                  style={{ padding:'5px 12px', borderRadius:6, border:'1px solid #e2e8f0', background:'white', fontSize:12, cursor:'pointer' }}
                  onClick={exportFishboneSVG}
                >⬇ Export SVG</button>
              </div>
              <div style={{ padding:16 }}>
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:11, fontWeight:700, textTransform:'uppercase', color:'#718096', display:'block', marginBottom:4 }}>
                    Problem Statement (Fish Head / Effect)
                  </label>
                  <input
                    style={{ width:'100%', padding:'8px 12px', borderRadius:6, border:'1px solid #e2e8f0', fontSize:13 }}
                    value={fishboneProblem}
                    onChange={e => setFishboneProblem(e.target.value)}
                    placeholder="Enter the problem/effect (e.g., Product fails quality inspection)…"
                  />
                </div>

                {/* Live Fishbone SVG */}
                <FishboneSVG
                  problem={fishboneProblem}
                  data={fishboneData}
                  activeCat={activeFishCat}
                  onCatClick={setActiveFishCat}
                />

                {/* Active category editor */}
                <div style={{ margin:'16px 0', padding:'12px 16px', background:'#f0f0ff', border:`2px solid ${CAT_COLORS[activeFishCat] || '#3182ce'}`, borderRadius:8 }}>
                  <div style={{ fontSize:12, fontWeight:700, marginBottom:10, display:'flex', gap:8, alignItems:'center' }}>
                    <span style={{ color: CAT_COLORS[activeFishCat] || '#3182ce' }}>▶ Editing category:</span>
                    <select
                      value={activeFishCat}
                      onChange={e => setActiveFishCat(e.target.value)}
                      style={{ padding:'3px 8px', fontSize:12, borderRadius:4, border:'1px solid #e2e8f0' }}
                    >
                      {FISHBONE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  {(fishboneData[activeFishCat] || ['']).map((cause, i) => (
                    <div key={i} style={{ display:'flex', gap:8, marginBottom:6, alignItems:'center' }}>
                      <span style={{ fontSize:12, color:'#a0aec0', minWidth:22 }}>#{i+1}</span>
                      <input
                        style={{ flex:1, padding:'6px 10px', borderRadius:6, border:'1px solid #e2e8f0', fontSize:12 }}
                        placeholder={`Cause in ${activeFishCat.split(' ')[0]}…`}
                        value={cause}
                        onChange={e => setFishboneData(p => ({
                          ...p,
                          [activeFishCat]: p[activeFishCat].map((c, j) => j===i ? e.target.value : c),
                        }))}
                      />
                      {i > 0 && (
                        <button
                          style={{ background:'none', border:'none', color:'#e53e3e', cursor:'pointer', fontSize:16 }}
                          onClick={() => setFishboneData(p => ({
                            ...p,
                            [activeFishCat]: p[activeFishCat].filter((_, j) => j !== i),
                          }))}
                        >✕</button>
                      )}
                    </div>
                  ))}
                  <button
                    style={{ fontSize:12, color: CAT_COLORS[activeFishCat] || '#3182ce', background:'none', border:'none', cursor:'pointer', marginTop:4 }}
                    onClick={() => setFishboneData(p => ({ ...p, [activeFishCat]: [...p[activeFishCat], ''] }))}
                  >+ Add cause to {activeFishCat}</button>
                </div>

                {/* All categories summary */}
                <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:8, marginBottom:16 }}>
                  {FISHBONE_CATEGORIES.map(cat => {
                    const causes = (fishboneData[cat] || ['']).filter(c => c.trim());
                    const color  = CAT_COLORS[cat] || '#718096';
                    return (
                      <div
                        key={cat}
                        onClick={() => setActiveFishCat(cat)}
                        style={{
                          padding:10, borderRadius:6, cursor:'pointer',
                          border: `1px solid ${activeFishCat===cat ? color : '#e2e8f0'}`,
                          background: activeFishCat===cat ? `${color}11` : '#f7fafc',
                        }}
                      >
                        <div style={{ fontSize:11, fontWeight:700, color, marginBottom:4 }}>{cat} ({causes.length})</div>
                        {causes.length === 0
                          ? <div style={{ fontSize:11, color:'#a0aec0', fontStyle:'italic' }}>No causes yet</div>
                          : causes.map((c, i) => <div key={i} style={{ fontSize:11, padding:'1px 0' }}>• {c}</div>)
                        }
                      </div>
                    );
                  })}
                </div>

                <div style={{ display:'flex', justifyContent:'flex-end', gap:8 }}>
                  <button
                    style={{ padding:'7px 16px', borderRadius:6, border:'1px solid #e2e8f0', background:'white', fontSize:13, cursor:'pointer' }}
                    onClick={() => {
                      setFishboneProblem('');
                      setFishboneData(FISHBONE_CATEGORIES.reduce((a, c) => ({...a, [c]: ['']}), {}));
                    }}
                  >Clear</button>
                  <button
                    style={{ padding:'7px 16px', borderRadius:6, border:'none', background: (!selectedCapa||!fishboneProblem) ? '#a0aec0' : '#3182ce', color:'white', fontSize:13, fontWeight:700, cursor:'pointer' }}
                    disabled={!selectedCapa || !fishboneProblem}
                    onClick={() => saveRCA('fishbone', {
                      problem: fishboneProblem,
                      categories: FISHBONE_CATEGORIES.map(name => ({
                        name,
                        causes: (fishboneData[name] || []).filter(c => c.trim()),
                      })),
                    })}
                  >💾 Save Fishbone to CAPA</button>
                </div>
              </div>
            </div>
          )}

          {/* ── PARETO ── */}
          {rcaMethod === 'pareto' && (
            <div className="card">
              <div style={{ padding:'12px 16px', fontWeight:700, borderBottom:'1px solid #e2e8f0', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                <span>Pareto Analysis — 80/20 Rule Visualization</span>
                <button
                  style={{ padding:'5px 12px', borderRadius:6, border:'1px solid #e2e8f0', background:'white', fontSize:12, cursor:'pointer' }}
                  onClick={exportParetoCSV}
                  disabled={paretoCalc.length === 0}
                >⬇ Export CSV</button>
              </div>
              <div style={{ padding:16 }}>
                <div style={{ background:'#ebf8ff', border:'1px solid #bee3f8', borderRadius:6, padding:'10px 14px', marginBottom:16, fontSize:13 }}>
                  ℹ️ Identify the vital few causes (20%) responsible for 80% of problems.
                  Bars show frequency · Red line shows cumulative % · Orange line = 80% threshold.
                </div>

                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:20 }}>
                  {/* Data input */}
                  <div>
                    <div style={{ fontSize:12, fontWeight:700, textTransform:'uppercase', color:'#718096', marginBottom:8, letterSpacing:0.5 }}>
                      Defect Data Input
                    </div>
                    {paretoInput.map((p, i) => (
                      <div key={i} style={{ display:'flex', gap:8, marginBottom:7 }}>
                        <input
                          style={{ flex:2, padding:'7px 10px', borderRadius:6, border:'1px solid #e2e8f0', fontSize:13 }}
                          placeholder="Cause / defect category…"
                          value={p.category}
                          onChange={e => setParetoInput(prev => prev.map((x, j) => j===i ? {...x, category:e.target.value} : x))}
                        />
                        <input
                          style={{ flex:1, padding:'7px 10px', borderRadius:6, border:'1px solid #e2e8f0', fontSize:13 }}
                          type="number" min={0} placeholder="Count"
                          value={p.count || ''}
                          onChange={e => setParetoInput(prev => prev.map((x, j) => j===i ? {...x, count:parseInt(e.target.value)||0} : x))}
                        />
                        {i >= 5 && (
                          <button
                            style={{ background:'none', border:'none', color:'#e53e3e', cursor:'pointer', fontSize:16, padding:'0 4px' }}
                            onClick={() => setParetoInput(p => p.filter((_, j) => j !== i))}
                          >✕</button>
                        )}
                      </div>
                    ))}
                    <button
                      style={{ fontSize:12, color:'#3182ce', background:'none', border:'none', cursor:'pointer', marginTop:4 }}
                      onClick={() => setParetoInput(p => [...p, {category:'', count:0}])}
                    >+ Add Row</button>
                  </div>

                  {/* Pareto chart */}
                  <div>
                    <div style={{ fontSize:12, fontWeight:700, textTransform:'uppercase', color:'#718096', marginBottom:8, letterSpacing:0.5 }}>
                      Pareto Chart{paretoTotal > 0 ? ` — Total: ${paretoTotal}` : ''}
                    </div>
                    <ParetoChart data={paretoCalc} />
                  </div>
                </div>

                <div style={{ display:'flex', justifyContent:'flex-end', gap:8, marginTop:16 }}>
                  <button
                    style={{ padding:'7px 16px', borderRadius:6, border:'1px solid #e2e8f0', background:'white', fontSize:13, cursor:'pointer' }}
                    onClick={() => setParetoInput(Array.from({length:5}, () => ({category:'', count:0})))}
                  >Clear</button>
                  <button
                    style={{ padding:'7px 16px', borderRadius:6, border:'none', background: (!selectedCapa||paretoCalc.length===0) ? '#a0aec0' : '#3182ce', color:'white', fontSize:13, fontWeight:700, cursor:'pointer' }}
                    disabled={!selectedCapa || paretoCalc.length === 0}
                    onClick={() => saveRCA('pareto', { items: paretoCalc, total: paretoTotal })}
                  >💾 Save Pareto to CAPA</button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
