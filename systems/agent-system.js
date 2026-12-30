// Agent System：國家自主決策（第 8 章）
// 流程：讀取狀態 → 判斷問題 → 產生候選政策 → 評估成本效果 → 依國家目標選擇 → 檢查限制 → 執行 → 保存原因
// 不依賴外部 AI：使用規則、評分模型與狀態檢查。
(function (root) {
  const WS = (root.WS = root.WS || {});
  const Agents = (WS.Agents = {});

  Agents.problemNames = {
    food: '糧食短缺', stability: '政治不穩', conflict: '社會衝突', fiscal: '財政壓力', threat: '外部威脅',
    growth: '經濟停滯', tech: '科技落後', education: '教育不足', corruption: '腐敗嚴重', legitimacy: '政府合法性不足',
    localPower: '地方勢力坐大', war: '戰爭', army: '軍隊忠誠不足', peace: '國際緊張'
  };

  Agents.goalBias = {
    stabilize: { stability: 1.5, conflict: 1.4, legitimacy: 1.3, localPower: 1.3 },
    expand: { threat: 1.3, growth: 1.2, army: 1.2 },
    prosper: { growth: 1.5, food: 1.2, fiscal: 1.2 },
    security: { threat: 1.6, army: 1.2 },
    industrialize: { growth: 1.5, tech: 1.4 },
    tech: { tech: 1.8, education: 1.5 },
    peace: { peace: 2, threat: 0.6, war: 1.5 },
    sharing: { food: 1.5, peace: 1.5 }
  };

  Agents.problems = function (c, w) {
    const U = WS.util;
    const pol = c.pol;
    const myP = Math.max(1e-6, c.mil.power);
    let threat = 0, tension = 0;
    for (const o of U.ids(w)) {
      if (o === c.id) continue;
      const r = U.relation(w, c.id, o);
      if (r.rel < -30) threat = Math.max(threat, U.clamp((w.countries[o].mil.power / myP - 0.8) / 1.5, 0, 1));
      if (r.rel < -20) tension = Math.max(tension, U.clamp((-r.rel - 20) / 60, 0, 1));
    }
    const war = WS.Policies.myWar(c, w);
    let warP = 0;
    if (war) { const side = war.attackers.includes(c.id) ? 1 : -1; warP = U.clamp(0.5 - war.score * side / 100 + pol.exhaustion / 100, 0, 1); }
    let maxTech = 0;
    for (const o of U.ids(w)) maxTech = Math.max(maxTech, WS.Technology.score(w.countries[o]));
    const debtRatio = c.fiscal.debt / Math.max(1e-6, c.econ.gdp);
    return {
      food: c.res.shortage > 0 ? 1 : c.res.foodStock < 1.5 ? 0.6 : c.res.foodRatio < 0.95 ? 0.3 : 0,
      stability: U.clamp((50 - pol.stability) / 40, 0, 1),
      conflict: U.clamp((pol.conflict - 45) / 40, 0, 1),
      fiscal: U.clamp((debtRatio - 0.6) / 0.8, 0, 1) + U.clamp((c.fiscal.spending - c.fiscal.revenue) / Math.max(1e-6, c.fiscal.revenue) - 0.2, 0, 0.5),
      threat, peace: tension,
      growth: U.clamp((0.02 - c.econ.growth) / 0.04, 0, 1),
      tech: U.clamp(1 - WS.Technology.score(c) / Math.max(1e-6, maxTech), 0, 1) * 0.5,
      education: U.clamp((50 - c.demo.edu) / 50, 0, 1) * 0.5,
      corruption: U.clamp((pol.corruption - 40) / 50, 0, 1),
      legitimacy: U.clamp((40 - pol.legitimacy) / 40, 0, 1),
      localPower: U.clamp((pol.localPower - 50) / 40, 0, 1),
      army: U.clamp((45 - pol.armyLoyalty) / 40, 0, 1),
      war: warP
    };
  };

  // 評估所有政策，回傳排序後的候選清單（玩家介面也使用）
  Agents.evaluate = function (c, w) {
    const probs = Agents.problems(c, w);
    const bias = Agents.goalBias[c.goal] || {};
    const ap = w.params.agents;
    // 先救命：糧食短缺、政局崩潰、社會衝突嚴重時，長期投資（科研、教育、成長）的評分打折，民生與穩定的評分加重
    // （三測：糧食與穩定壓力都滿了，國家還在選科研、教育）。係數 params.agents.crisisFocus／crisisBoost（示意值）
    const crisis = Agents.crisis(probs);
    const out = [];
    for (const id in WS.Policies.defs) {
      const d = WS.Policies.defs[id];
      const feas = WS.Policies.check(c, w, id);
      let score = 0;
      for (const p in d.effects) {
        const k = Agents.LONG_TERM.includes(p) ? 1 - (ap.crisisFocus || 0) * crisis : Agents.SURVIVAL.includes(p) ? 1 + (ap.crisisBoost || 0) * crisis : 1;
        score += (probs[p] || 0) * d.effects[p] * (bias[p] || 1) * k;
      }
      for (const k in d.costs) {
        const weight = k === 'fiscal' ? 0.3 + probs.fiscal : k === 'stability' ? 0.3 + probs.stability : k === 'legitimacy' ? 0.3 + probs.legitimacy : k === 'conflict' ? 0.2 + probs.conflict : 0.25;
        score -= d.costs[k] * weight;
      }
      if (id === 'declare_war' && feas === true) score = d.opportunity(c, w);
      // 領導人性格只改變「偏好」：加減這項政策的評分，政策能不能執行、效果如何仍由引擎檢查與計算
      const lean = Agents.leaderLean(c, w, id);
      score += lean;
      out.push({ id, name: WS.Policies.nameOf(id, w), score, feasible: feas, lean });
    }
    out.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    return { probs, list: out, crisis };
  };
  Agents.SURVIVAL = ['food', 'stability', 'conflict'];
  Agents.LONG_TERM = ['tech', 'education', 'growth'];
  // 危機程度 0–1：糧食短缺、政治不穩、社會衝突三者中最嚴重的一項
  Agents.crisis = (probs) => Math.max(probs.food || 0, probs.stability || 0, probs.conflict || 0);
  // 救命政策：主要效果是糧食、穩定或衝突的政策
  Agents.isSurvival = function (id) {
    const d = WS.Policies.defs[id];
    const main = d && Object.entries(d.effects).sort((a, b) => b[1] - a[1])[0];
    return !!main && Agents.SURVIVAL.includes(main[0]);
  };
  // 危機時，救命政策（主要效果是糧食、穩定、衝突的政策）目前的狀態：為什麼沒有被選上（冷卻中、制度不允許……）
  Agents.survivalStatus = function (c, w, ev, chosen) {
    const out = [];
    for (const x of ev.list) {
      if (x.id === chosen) continue;
      const d = WS.Policies.defs[x.id];
      const main = Object.entries(d.effects).sort((a, b) => b[1] - a[1])[0];
      if (!main || !Agents.SURVIVAL.includes(main[0])) continue;
      if (x.feasible !== true) out.push(`「${x.name}」${x.feasible}`);
    }
    return out;
  };

  Agents.TRAIT_NAMES = { reform: '改革傾向', aggr: '冒險傾向', care: '重視民生' };

  // 領導人性格對某項政策的評分加成；沒有這項性格（舊存檔、舊領導人）視為中性 0.5
  Agents.leaderLean = function (c, w, policyId) {
    const tb = (w.params.agents && w.params.agents.leaderTraitBias) || WS.DEFAULT_PARAMS.agents.leaderTraitBias;
    if (!c.leader) return 0;
    let s = 0;
    for (const t in tb) {
      const k = tb[t][policyId];
      if (!k) continue;
      const v = c.leader[t] == null ? 0.5 : c.leader[t];
      s += (v - 0.5) * k;
    }
    return s;
  };

  // 介面用：領導人性格的白話標籤（只描述性格，不代表結果）
  Agents.leaderTraits = function (leader) {
    if (!leader) return [];
    const out = [];
    const r = leader.reform, a = leader.aggr, cr = leader.care;
    if (r != null) out.push(r >= 0.65 ? '改革派' : r <= 0.35 ? '保守派' : null);
    if (a != null) out.push(a >= 0.65 ? '愛冒險' : a <= 0.3 ? '謹慎' : null);
    if (cr != null) out.push(cr >= 0.65 ? '重視民生' : cr <= 0.35 ? '輕忽民生' : null);
    return out.filter(Boolean);
  };

  Agents.step = function (w, ids, ctx) {
    const U = WS.util, ap = w.params.agents;
    if (w.tick % ap.decisionInterval !== 0) return;
    for (const id of ids) {
      const c = w.countries[id];
      if (!c.alive || c.controller === 'player') continue;
      const ev = Agents.evaluate(c, w);
      const top = ev.list.filter((x) => x.feasible === true);
      let best = top[0];
      // 四測：糧食與穩定壓力 1.00 時，6 次決策只有 1 次救濟，其餘是工業投資、集權、維持現狀。
      // 危機程度超過 crisisMustFrom 時，只要有可以執行、評分為正的救命政策，就優先採取（係數 params.agents，示意值）
      let urgent = false, held = null;
      // 只在真的危急時（正在缺糧，或政局快要崩潰）：窮國長期「糧食壓力」高，若一直只救濟，百年都不會發展
      if (ev.crisis >= (ap.crisisMustFrom ?? 1.1) && (c.res.shortage > 0.05 || c.pol.stability < 15) && best && !Agents.isSurvival(best.id)) {
        const sv = top.find((x) => Agents.isSurvival(x.id) && x.score > 0);
        if (sv) { best = sv; urgent = true; }
        else {
          // 五測：救命政策都在冷卻時，糧食 0、穩定 0 的國家改選工業投資或擴軍，等於把資源從救命挪走。
          // 這時不選會加重危機的長期投資與（沒有戰爭時的）擴軍，改選其他能幫上忙的政策，或等救命政策生效
          const drop = (x) => (ap.crisisHold || []).includes(x.id) && !(x.id === 'military_build' && c.flags.atWar);
          if (drop(best)) { held = best; best = top.find((x) => !drop(x)); }
        }
      }
      const topProblems = Object.entries(ev.probs).filter(([, v]) => v > 0.05).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const rec = {
        y: w.year, m: w.month,
        problems: topProblems.map(([k, v]) => [Agents.problemNames[k], +v.toFixed(2)]),
        alternatives: top.slice(1, 4).map((x) => [x.name, +x.score.toFixed(2)]),
        rejected: ev.list.filter((x) => x.feasible !== true && x.score > (best ? best.score : 0)).slice(0, 2).map((x) => [x.name, x.feasible])
      };
      // 危機中：寫出救命政策為什麼這次沒有選（例如兩年前已提高福利預算、還在冷卻），玩家不會以為國家不管死活
      if (ev.crisis >= (ap.crisisNoteFrom || 0.6) && !urgent) {
        const st = Agents.survivalStatus(c, w, ev, best && best.score >= ap.minScore ? best.id : null);
        if (st.length) rec.crisis = st.slice(0, 3);
      }
      if (urgent) rec.urgent = `危機程度 ${ev.crisis.toFixed(2)}：先採取救命政策（評分最高的「${top[0].name}」${top[0].score.toFixed(2)} 留到危機緩和後）`;
      if (held) rec.held = `危機程度 ${ev.crisis.toFixed(2)}：評分最高的「${held.name}」${held.score.toFixed(2)} 會占用救急的資源，危機緩和前先不做`;
      if (!best || (best.score < ap.minScore && !urgent)) {
        rec.policy = null; rec.name = '維持現行政策'; rec.score = best ? +best.score.toFixed(2) : 0;
        // 為什麼不採取行動：最好的可行方案評分不到門檻；評分更高的方案目前無法執行（冷卻中、財政不足、制度不允許……）
        const sc = best ? (best.score.toFixed(2) === ap.minScore.toFixed(2) ? best.score.toFixed(3) : best.score.toFixed(2)) : ''; // 0.149 不寫成 0.15（看起來像達到門檻）
        rec.why = (best ? [`評分最高的可行方案「${best.name}」只有 ${sc}，未達採取行動的門檻 ${ap.minScore}`] : ['目前沒有可以執行的政策'])
          .concat(rec.rejected.map(([n, r]) => `「${n}」評分較高，但無法執行：${r}`));
      } else {
        const res = WS.Policies.execute(c, w, best.id, ctx, 'ai');
        rec.policy = best.id; rec.name = best.name; rec.score = +best.score.toFixed(2); rec.effects = res.effects;
        if (Math.abs(best.lean) >= 0.01) rec.lean = +best.lean.toFixed(2);
        if (['declare_war', 'political_reform', 'sue_peace', 'seek_alliance'].includes(best.id) || (id === w.focus && w.mode === 'country')) {
          WS.Events.log(w, ctx, {
            type: 'decision', title: `${c.name}決定：${best.name}`, countries: [id], level: best.id === 'declare_war' ? 0 : 1,
            text: (res.effects || []).join('；'),
            causes: rec.problems.map(([n, v]) => `${n}（嚴重度 ${v}）`).concat([`國家目標：${WS.Data.goals[c.goal]}`])
              .concat(rec.lean ? [`領導人${c.leader.name}的性格讓這項政策評分 ${rec.lean > 0 ? '+' : ''}${rec.lean}`] : []),
            decision: rec
          });
        }
      }
      c.decisions.push(rec);
      if (c.decisions.length > 40) c.decisions.shift();
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
