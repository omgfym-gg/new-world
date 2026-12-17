// What-If System：「如果」平行世界
// 對任何可改寫的事件，回到事件之前的快照，用同一個種子、同樣的玩家指令重跑，
// 只改變那一件事（阻止發生／強制發生／翻轉結果），再並排比較兩條世界線。
// 原則：不寫入任何數值。改變只發生在事件「是否發生、結果為何」這一層，之後全部由引擎計算；
// 分岔點本身會寫入事件紀錄，比較報告只引用兩條世界線的實際模擬紀錄。
(function (root) {
  const WS = (root.WS = root.WS || {});
  const WhatIf = (WS.WhatIf = {});
  const U = () => WS.util;

  // 事件發生時的 tick（tick 0 = 起點年月；每推進一個月 +1）
  WhatIf.tickOf = (w, y, m) => (y - w.startYear) * 12 + (m - (w.startMonth || 1));

  const nameOf = (w, id) => (w.countries[id] ? w.countries[id].name : id);
  const defOf = (id) => WS.Events.defs.find((d) => d.id === id);

  // ---------- 1. 哪些事件可以「如果」 ----------
  // 回傳 [{ key, action, label, target }]，沒有可改寫的選項時回傳 []
  WhatIf.options = function (w, e) {
    if (!e) return [];
    if (w.era === 'ancient') return WhatIf.ancientOptions(w, e);
    // 制度轉變若是由條件事件（例如革命）直接造成，改寫它的源頭事件
    if (e.type === 'regime' && e.parent) {
      const p = w.events.find((x) => x.id === e.parent);
      if (p && p.defId) return WhatIf.options(w, p);
    }
    const tick = WhatIf.tickOf(w, e.y, e.m);
    const cid = e.countries[0];
    const base = { eventId: e.id, tick, y: e.y, m: e.m };
    const out = [];
    const add = (action, label, t) => out.push({ key: action, action, label, target: Object.assign({}, base, t) });

    if (e.type === 'war' && e.warPair) {
      add('block', `如果${nameOf(w, e.warPair[0])}沒有向${nameOf(w, e.warPair[1])}宣戰`, { kind: 'war', a: e.warPair[0], d: e.warPair[1] });
    } else if (e.type === 'historical' && e.defId) {
      add('block', `如果「${defOf(e.defId).name}」沒有發生`, { kind: 'event', defId: e.defId, country: cid });
    } else if (e.type === 'historical-missed' && e.defId) {
      add('force', `如果「${defOf(e.defId).name}」被強制發生（即使當時條件不成立）`, { kind: 'event', defId: e.defId, country: cid });
    } else if (e.type === 'tech' && e.first && MOMENTS[e.techId]) {
      // 關鍵發明的那一刻：從這個月起改變世界的一條根本規則（只在平行世界）
      for (const [k, v, label] of MOMENTS[e.techId]) {
        if (w.rules[k] === v) continue;
        add('rule-' + k + '-' + v, label, { kind: 'rule', key: k, value: v });
      }
    } else if (e.type === 'regime' && e.reformTo && !e.parent) {
      // 國家 AI 推動的政治改革完成（第十輪：制度轉變事件沒有「如果？」）
      add('block', `如果${nameOf(w, cid)}的政治改革沒有完成（維持原本的制度）`, { kind: 'reform', country: cid });
    } else if (e.type === 'organization' && e.orgFound) {
      add('block', `如果「${e.orgName}」沒有成立`, { kind: 'org', members: e.countries.slice().sort().join(',') });
    } else if (e.type === 'conditional' && (e.drought || (!e.defId && /^.+發生旱災$/.test(e.title) && !/^神之手/.test(e.title)))) {
      // 天氣造成的旱災（第十一輪：旱災沒有「如果？」）；舊存檔的旱災事件沒有 drought 標記，用標題辨認
      add('block', `如果${nameOf(w, cid)}這一年沒有發生旱災`, { kind: 'drought', country: cid });
    } else if (e.type === 'catastrophe' && e.fk) {
      add('block', `如果沒有發生「${e.title}」`, { kind: 'future', fk: e.fk });
    } else if (e.type === 'conditional' && e.defId && defOf(e.defId)) {
      const d = defOf(e.defId), cn = nameOf(w, cid);
      if (e.defId === 'revolution') {
        const won = (e.effects || []).includes('革命成功');
        add(won ? 'fail' : 'success', won ? `如果${cn}革命失敗` : `如果${cn}革命成功`, { kind: 'event', defId: e.defId, country: cid });
        if (won) add('block', `如果${cn}沒有爆發革命`, { kind: 'event', defId: e.defId, country: cid });
      } else {
        add('block', e.defId === 'atomicbomb' ? `如果${cn}沒有投下原子彈` : e.defId === 'crisis' && e.countries[1] ? `如果${cn}沒有和${nameOf(w, e.countries[1])}爆發國際危機` : `如果${cn}沒有發生${d.name}`, { kind: 'event', defId: e.defId, country: cid });
      }
    }
    // 由可改寫的事件直接造成的後續（例如示威迫使政府下台的領導人更替、金融恐慌的蔓延、戰爭結束、革命造成的制度轉變）：
    // 改寫它的源頭事件（第九輪：示威事件沒有「如果？」；第十輪：戰爭結束、制度轉變也沒有）
    if (!out.length && e.parent && !e._wiParent) {
      const p = w.events.find((x) => x.id === e.parent);
      if (p) return WhatIf.options(w, Object.assign({}, p, { _wiParent: true }));
    }
    return out;
  };

  // 關鍵發明 → 可以在那一刻改寫的世界規則
  const MOMENTS = WhatIf.MOMENTS = {
    ice: [['fossil', false, '如果這時地球上沒有石油與煤']],
    petrochem: [['fossil', false, '如果這時地球上沒有石油與煤']],
    automobile: [['fossil', false, '如果這時地球上沒有石油與煤']],
    atom: [['nukes', false, '如果原子彈從此不再被製造（核武從未出現）']],
    nuclear: [['nukes', false, '如果核武從未出現']],
    automation: [['work', 'ubi', '如果從這時起發放全民基本收入'], ['work', 'postwork', '如果從這時起人們不需要工作']],
    ai: [['work', 'postwork', '如果從這時起人們不需要工作'], ['work', 'ubi', '如果從這時起發放全民基本收入']],
    agi: [['work', 'postwork', '如果從這時起人們不需要工作']],
    antibiotics: [['lifespan', 'long', '如果從這時起人類變得長壽']],
    genetics: [['lifespan', 'ageless', '如果從這時起人類不會變老']],
    internet: [['language', true, '如果從這時起全世界說同一種語言']]
  };

  // 引擎掛鉤：平行世界在指定月份改變世界規則（每月開始時，在其他系統之前）
  WhatIf.applyRule = function (w, ctx) {
    const o = WhatIf.take(w, (x) => x.kind === 'rule');
    if (!o) return;
    const old = w.rules[o.key];
    const ev = WhatIf.logDivergence(w, ctx, o, [], [`原世界線中的規則：${WS.Data.rules[o.key].name}「${WS.Rules.describe(o.key, old)}」`]);
    const r = WS.Rules.change(w, ctx, o.key, o.value);
    ev.effects = r.ok ? [`${WS.Data.rules[o.key].name}改為「${WS.Rules.describe(o.key, o.value)}」`].concat(r.steps || []) : ['規則衝突，沒有改變'];
  };

  // ---------- 2. 引擎掛鉤：在指定的月份攔截一件事 ----------
  // 各引擎在事件即將發生時呼叫；找到尚未使用、同一個月、條件相符的設定就回傳並標記已使用
  WhatIf.take = function (w, pred) {
    const list = w.overrides;
    if (!list || !list.length) return null;
    const o = list.find((x) => !x.applied && x.tick === w.tick && pred(x));
    if (!o) return null;
    o.applied = true;
    return o;
  };

  // 分岔點寫入事件紀錄（因果的起點）
  WhatIf.logDivergence = function (w, ctx, o, countries, original) {
    const ev = WS.Events.log(w, ctx, {
      type: 'whatif', title: o.label, countries, level: 3,
      text: '這是平行世界的分岔點：只有這一件事被改寫，其他一切由引擎計算。',
      causes: ['玩家的「如果」設定（平行世界）'].concat(original || []),
      trigger: `在 ${w.year} 年 ${w.month} 月攔截`
    });
    o.eventId = ev.id;
    return ev;
  };

  // ---------- 3. 找出重跑的起點 ----------
  // 事件之前最近的一個快照；沒有快照時用世界建立時的設定重新生成
  WhatIf.source = function (engine, tick) {
    const w = engine.world;
    let best = null;
    for (const s of engine.snapshots) {
      const st = s.tick != null ? s.tick : WhatIf.tickOf(w, s.year, s.month);
      if (st < tick && (!best || st > best.tick)) best = { tick: st, json: s.json };
    }
    if (best) {
      const src = WS.Save.migrate(best.json);
      return { world: src, tick: best.tick, cmdStart: src.commandLog.length, from: src.era === 'ancient' ? `${WS.Ancient.yearLabel(src.year)}的快照` : `${src.year} 年 ${src.month} 月的快照` };
    }
    if (w.genesis) {
      const src = w.era === 'ancient' ? WS.Ancient.createWorld(w.genesis) : WS.State.createWorld(w.genesis);
      return { world: src, tick: 0, cmdStart: 0, from: '世界建立時的設定' };
    }
    return null;
  };

  WhatIf.available = function (engine, e) {
    const w = engine.world;
    const opts = WhatIf.options(w, e);
    if (!opts.length) return { ok: false, opts, reason: '這類事件目前不能改寫' };
    const tick = opts[0].target.tick;
    const has = engine.snapshots.some((s) => (s.tick != null ? s.tick : WhatIf.tickOf(w, s.year, s.month)) < tick) || !!w.genesis;
    return has ? { ok: true, opts } : { ok: false, opts, reason: '這件事發生在載入存檔之前，沒有更早的快照可以回溯' };
  };

  // ---------- 4. 建立並推進平行世界 ----------
  WhatIf.run = function (engine, eventId, key) {
    const w = engine.world;
    const e = w.events.find((x) => x.id === eventId);
    const opt = WhatIf.options(w, e).find((o) => o.key === key);
    if (!opt) return { ok: false, reason: '這個事件沒有這個「如果」選項' };
    const src = WhatIf.source(engine, opt.target.tick);
    if (!src) return { ok: false, reason: '沒有事件之前的快照可以回溯' };

    const alt = src.world;
    // 保留原世界線已有的「如果」設定（重跑時要重現它們），再加上這一次的新設定
    alt.overrides = U().clone(w.overrides || []).map((o) => (o.tick > src.tick ? Object.assign(o, { applied: false, eventId: null }) : o))
      .concat([Object.assign({ id: 'O' + ((w.overrides || []).length + 1), action: opt.action, label: opt.label, applied: false }, opt.target)]);
    alt.genesis = w.genesis ? U().clone(w.genesis) : null;
    alt.branch = {
      id: 'B' + WS.hashSeed(w.branch.id + opt.label + opt.target.tick).toString(36),
      name: opt.label, parent: w.branch.id, parentName: w.branch.name,
      createdTick: opt.target.tick, divergeYear: opt.target.y, divergeMonth: opt.target.m,
      reason: opt.label + '（平行世界）', whatif: true
    };

    const sim = new WS.WorldEngine();
    sim.load(alt);
    const cmds = (w.commandLog || []).slice(src.cmdStart);
    let i = 0;
    const failed = [];
    const due = () => {
      while (i < cmds.length && cmds[i].tick <= sim.world.tick) {
        const r = sim.exec(cmds[i]);
        if (r && r.ok === false) failed.push({ cmd: cmds[i], reason: r.reason });
        i++;
      }
    };
    due();
    // 剛分岔就比較看不出差別：原世界離分岔點還不到一段時間（近代 10 年、遠古 300 年）時，
    // 把原世界複製一份、照目前的設定往後推算到那個時間點，兩個世界都推到同一年再比較。
    // 只是推算用的副本：玩家正在玩的世界完全不動（之後的玩家決策可能讓實際結果不同）。
    const base = WhatIf.extendBase(w, opt.target);
    while (sim.world.tick < base.tick) { sim.step(); due(); }
    sim.world.pendingDecision = null;
    const ov = sim.world.overrides[sim.world.overrides.length - 1];
    const report = WhatIf.compare(base, sim.world, { eventId: opt.target.eventId, label: opt.label, tick: opt.target.tick, y: opt.target.y, m: opt.target.m, applied: ov.applied, from: src.from, failed });
    if (base !== w) report.extended = { fromY: w.year, fromM: w.month, y: base.year, m: base.month, years: WhatIf.minYears(w) };
    return { ok: true, world: sim.world, snapshots: sim.snapshots, report, orig: base };
  };

  // 比較至少要看分岔後幾年（係數在 params.whatif，示意值）
  WhatIf.minYears = function (w) {
    const p = (w.params && w.params.whatif) || WS.DEFAULT_PARAMS.whatif || {};
    return w.era === 'ancient' ? (p.ancientMinYears || 300) : (p.minYears || 10);
  };
  WhatIf.extendBase = function (w, target) {
    const yrs = WhatIf.minYears(w);
    const enough = (x) => (x.era === 'ancient' ? x.year >= target.y + yrs : x.tick >= target.tick + yrs * 12) || !!(x.future && x.future.ended);
    if (enough(w)) return w;
    const cont = new WS.WorldEngine();
    cont.load(JSON.parse(JSON.stringify(w)));
    cont.world.pendingDecision = null;
    while (!enough(cont.world)) cont.step();
    cont.world.pendingDecision = null;
    return cont.world;
  };

  // ---------- 5. 比較兩條世界線（只引用實際紀錄） ----------
  const MAJOR = (e) => (e.level >= 3 || e.type === 'historical-missed') && e.type !== 'branch' && e.type !== 'system';

  function countryRow(w, id) {
    const c = w.countries[id];
    if (!c) return null;
    const u = U();
    return {
      id, name: c.name, alive: c.alive, pop: u.popTotal(c), gdp: c.econ.gdp, gdppc: c.econ.gdppc,
      stability: c.pol.stability, legitimacy: c.pol.legitimacy,
      regime: c.alive ? (u.regime(w, c.regime) || { name: c.regime }).name : '已不存在', leader: c.leader ? c.leader.name : '—',
      atWar: !!c.flags.atWar, regions: c.regions.length
    };
  }

  // 因果帳：從分岔年份到現在，某指標各原因的累計（兩條世界線相減，找出差距來自哪裡）
  function ledger(w, id, metric, fromYear) {
    const c = w.countries[id];
    const out = {};
    if (!c) return out;
    const add = (data) => { for (const f in data || {}) out[f] = (out[f] || 0) + data[f].v; };
    for (const y of c.causes.years) if (y.year >= fromYear) add(y.data[metric]);
    add(c.causes.cur[metric]);
    return out;
  }

  WhatIf.ledgerDiff = function (orig, alt, id, metric, fromYear) {
    const a = ledger(orig, id, metric, fromYear), b = ledger(alt, id, metric, fromYear);
    const keys = new Set(Object.keys(a).concat(Object.keys(b)));
    return [...keys].map((k) => ({ factor: k, orig: a[k] || 0, alt: b[k] || 0, diff: (b[k] || 0) - (a[k] || 0) }))
      .filter((x) => Math.abs(x.diff) > 1e-9).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
  };

  function yearValue(w, id, metric, year) {
    const s = w.series.c[id];
    if (!s) return null;
    const i = w.series.labels.indexOf(year);
    return i >= 0 ? s[metric][i] : null;
  }

  WhatIf.compare = function (orig, alt, info) {
    if (orig.era === 'ancient') return WhatIf.compareAncient(orig, alt, info);
    const u = U();
    const fromYear = info.y;
    const ids = [...new Set(Object.keys(orig.countries).concat(Object.keys(alt.countries)))].sort();
    const rows = ids.map((id) => {
      const a = countryRow(orig, id), b = countryRow(alt, id);
      if ((!a || !a.alive) && (!b || !b.alive)) return null;
      // 排序依「GDP 或人口變化幅度」：取兩者百分比差距（用畫面上顯示的數字計算）較大的一個，
      // 和比較表上的百分比是同一個數字，所以「影響最大」一定是表上差距最大的國家。
      // 只存在於其中一個世界的國家排最前面；幅度相同時，制度改變、穩定度差距大的排前面。
      const both = a && b && a.alive && b.alive;
      const pg = both && a.gdp > 0 ? Math.abs(WhatIf.pctShown(a.gdp, b.gdp, 'gdp')) : 0;
      const pp = both && a.pop > 0 ? Math.abs(WhatIf.pctShown(a.pop, b.pop, 'pop')) : 0;
      const mag = both ? Math.max(pg, pp) : null;
      const score = !both ? 1000 : mag / 100 + (a.regime !== b.regime ? 1e-4 : 0) + Math.abs(a.stability - b.stability) / 1e7;
      return { id, name: (a || b).name, orig: a, alt: b, score, mag, regimeChanged: !!both && a.regime !== b.regime };
    }).filter(Boolean).sort((x, y) => (x.mag == null) !== (y.mag == null) ? (x.mag == null ? -1 : 1) : x.mag !== y.mag && x.mag != null ? y.mag - x.mag : y.score - x.score); // 先比幅度，相同才看制度與穩定度

    const sum = (w, f) => u.ids(w).reduce((s, id) => s + f(w.countries[id]), 0);
    const world = {
      orig: { pop: sum(orig, u.popTotal), gdp: sum(orig, (c) => c.econ.gdp), countries: u.ids(orig).length, wars: orig.wars.filter((x) => WhatIf.tickOf(orig, x.start.y, x.start.m) >= info.tick).length },
      alt: { pop: sum(alt, u.popTotal), gdp: sum(alt, (c) => c.econ.gdp), countries: u.ids(alt).length, wars: alt.wars.filter((x) => WhatIf.tickOf(alt, x.start.y, x.start.m) >= info.tick).length }
    };

    // 分岔之後只在其中一條世界線發生的重大事件
    const after = (w) => w.events.filter((e) => WhatIf.tickOf(w, e.y, e.m) >= info.tick && MAJOR(e));
    // 同名事件只是提早或延後（例如同一場戰爭晚兩個月結束）視為同一件事，依出現順序配對
    const unmatched = (list, other) => {
      const pool = {};
      for (const e of other) pool[e.title] = (pool[e.title] || 0) + 1;
      return list.filter((e) => { if (pool[e.title]) { pool[e.title]--; return false; } return true; });
    };
    const target = orig.events.find((e) => e.id === info.eventId);
    const skip = new Set(target ? [target.id].concat(target.followups || []) : []);
    const div = alt.events.find((e) => e.type === 'whatif' && e.title === info.label && WhatIf.tickOf(alt, e.y, e.m) === info.tick);
    // 分岔點本身（原本的事件與被改寫後的那一件）已經寫在擴散鏈第一步，不重複列出
    const oe = after(orig).filter((e) => !skip.has(e.id));
    const ae = after(alt).filter((e) => e.type !== 'whatif' && !(div && e.parent === div.id));
    const onlyOrig = unmatched(oe, ae);
    const onlyAlt = unmatched(ae, oe);

    // 擴散鏈：分岔點 → 依時間排列的差異事件，每一步附上紀錄中的原因與當年兩邊的數值
    const chain = [{ y: info.y, m: info.m, kind: 'start', title: info.label, why: [`從 ${info.from} 重跑，只改寫這件事`] }];
    const merged = onlyOrig.map((e) => ({ e, side: 'orig' })).concat(onlyAlt.map((e) => ({ e, side: 'alt' })))
      .sort((x, y) => x.e.y - y.e.y || x.e.m - y.e.m || (x.side === 'orig' ? -1 : 1));
    const seen = new Set();
    for (const { e, side } of merged) {
      if (chain.length >= 8) break;
      if (e.type === 'leader' || e.type === 'decision') continue;
      const k = side + e.title.replace(/^.*?：/, '') + (e.countries[0] || '');
      if (seen.has(k)) continue;
      seen.add(k);
      const cid = e.countries[0];
      const why = (e.causes || []).slice(0, 3);
      const yr = e.y + (e.m > 1 ? 1 : 0); // 年度數列在隔年一月記錄
      const vs = cid ? ['stability', 'legitimacy'].map((m) => {
        const o = yearValue(orig, cid, m, yr), a2 = yearValue(alt, cid, m, yr);
        return o != null && a2 != null ? `${WS.History.LABELS[m]}：原世界 ${o.toFixed(0)}／平行世界 ${a2.toFixed(0)}` : null;
      }).filter(Boolean) : [];
      chain.push({ y: e.y, m: e.m, kind: side === 'orig' ? 'gone' : 'new', title: e.title, why, compare: vs, eventId: e.id, side });
    }

    // 差距最大的國家：GDP 與人口差距來自哪些原因（因果帳相減）
    const topRow = rows.find((r) => r.mag != null);
    const top = topRow ? topRow.id : null;
    const focus = orig.mode === 'country' && rows.find((r) => r.id === orig.focus) ? orig.focus : top;
    const reasons = {};
    for (const id of [...new Set([focus, top].filter(Boolean))]) {
      reasons[id] = {};
      for (const m of ['gdp', 'population', 'stability']) reasons[id][m] = WhatIf.ledgerDiff(orig, alt, id, m, fromYear).slice(0, 3);
    }

    const rep = {
      label: info.label, y: info.y, m: info.m, tick: info.tick, applied: info.applied, from: info.from,
      years: Math.round((orig.tick - info.tick) / 12), now: { y: orig.year, m: orig.month },
      focus, rows, world, onlyOrig, onlyAlt, chain, reasons,
      failed: (info.failed || []).map((f) => ({ y: f.cmd.y, m: f.cmd.m, text: describeCmd(orig, f.cmd), reason: f.reason }))
    };
    rep.summary = WhatIf.summary(orig, alt, rep);
    return rep;
  };

  // ---------- 6. 重點摘要：改寫了什麼、差異何時出現、最後造成什麼結果（只引用比較結果與兩條世界線的紀錄） ----------
  // 世界總量（人口、GDP）在年度數列中第一次相差超過 threshold 的年份
  WhatIf.divergeYear = function (orig, alt, fromYear, threshold) {
    const th = threshold || 0.01;
    const tot = (w, y, m) => { const i = w.series.labels.indexOf(y); if (i < 0) return null; let s = 0; for (const id in w.series.c) { const v = w.series.c[id][m] && w.series.c[id][m][i]; if (v > 0) s += v; } return s; };
    for (const y of orig.series.labels) {
      if (y < fromYear) continue;
      for (const m of ['gdp', 'pop']) {
        const a = tot(orig, y, m), b = tot(alt, y, m);
        if (a > 0 && b != null && Math.abs(b / a - 1) >= th) return { y, metric: m, pct: (b / a - 1) * 100 };
      }
    }
    return null;
  };
  // 百分比差距的寫法（摘要與比較表共用）：一律寫到小數一位；四捨五入後是 0 的寫「0.0%」，不加正負號
  WhatIf.pctText = function (x) {
    const s = x.toFixed(1);
    if (/^-?0\.0$/.test(s)) return '0.0%';
    return (x > 0 ? '+' : '') + s + '%';
  };
  // 畫面上顯示的（四捨五入後的）數值：人口 5.19 億＝519 百萬、5,123 萬＝51.23 百萬、GDP 3,251 億＝325.1 十億、2.97 兆＝2,970 十億。
  // 百分比用這兩個顯示值計算，玩家拿畫面上的兩個數字自己算會得到同樣的結果
  WhatIf.shown = {
    pop: (p) => (p >= 100 ? Math.round(p) : p >= 1 ? Math.round(p * 100) / 100 : Math.round(p * 1000) / 1000),
    gdp: (g) => (g * 10 >= 10000 ? Math.round(g / 10) * 10 : Math.round(g * 10) / 10)
  };
  WhatIf.pctShown = function (a, b, kind) {
    const f = WhatIf.shown[kind] || ((v) => v);
    const x = f(a), y = f(b);
    return x > 0 ? ((y - x) / x) * 100 : 0;
  };
  WhatIf.summary = function (orig, alt, R) {
    const pct = (a, b, kind) => (a > 0 ? WhatIf.pctShown(a, b, kind) : 0);
    const sg = WhatIf.pctText;
    const first = R.chain.find((c) => c.kind !== 'start') || null;
    const div = WhatIf.divergeYear(orig, alt, R.y);
    const out = { changed: `${R.y} 年 ${R.m} 月：${R.label}`, first: null, diverge: null, result: [] };
    if (!R.applied) { out.result.push('重跑時沒有遇到這件事，兩個世界沒有分岔。'); return out; }
    if (first) out.first = { y: first.y, m: first.m, after: Math.max(0, first.y - R.y), title: first.title, side: first.side, eventId: first.eventId };
    if (div) out.diverge = { y: div.y, after: Math.max(0, div.y - R.y), metric: div.metric === 'gdp' ? '世界 GDP' : '世界人口', pct: div.pct };
    const W0 = R.world.orig, W1 = R.world.alt;
    const dp = pct(W0.pop, W1.pop, 'pop'), dg = pct(W0.gdp, W1.gdp, 'gdp');
    if (Math.abs(dp) >= 0.5 || Math.abs(dg) >= 0.5) out.result.push(`到 ${R.now.y} 年，世界人口 ${sg(dp)}、世界 GDP ${sg(dg)}（平行世界比原世界）`);
    else out.result.push(`到 ${R.now.y} 年，世界總人口與 GDP 幾乎一樣（差距不到 0.5%）`);
    // 「影響最大」＝GDP 或人口百分比差距最大的國家（和比較表同一個數字）；只存在於一個世界的國家另外寫
    const gone = R.rows.filter((r) => r.mag == null);
    for (const r of gone.slice(0, 2)) out.result.push(`${r.name}${r.alt && r.alt.alive ? '只存在於平行世界' : '在平行世界不存在'}`);
    const top = R.rows.find((r) => r.mag != null && r.mag >= 1);
    if (top) {
      const bits = [];
      const g = pct(top.orig.gdp, top.alt.gdp, 'gdp'), q = pct(top.orig.pop, top.alt.pop, 'pop');
      if (Math.abs(g) >= 1) bits.push(`GDP ${sg(g)}`);
      if (Math.abs(q) >= 1) bits.push(`人口 ${sg(q)}`);
      if (top.regimeChanged) bits.push(`制度 ${top.orig.regime} → ${top.alt.regime}`);
      out.result.push(`GDP 或人口差距（百分比）最大的是${top.name}：${bits.join('、')}`);
    }
    const reg = R.rows.filter((r) => r.regimeChanged && r !== top).map((r) => r.name);
    if (reg.length) out.result.push(`制度不同的國家：${reg.slice(0, 4).join('、')}${reg.length > 4 ? ` 等 ${reg.length} 國` : ''}`);
    if (W0.wars !== W1.wars) out.result.push(`分岔後爆發的戰爭：原世界 ${W0.wars} 場、平行世界 ${W1.wars} 場`);
    const E0 = orig.future && orig.future.ended, E1 = alt.future && alt.future.ended;
    if ((E0 || E1) && !(E0 && E1 && E0.kind === E1.kind && E0.y === E1.y)) {
      const t = (E) => (E ? `${E.title}（${E.y} 年）` : '還沒有走到結局');
      out.result.push(`世界結局：原世界 ${t(E0)}；平行世界 ${t(E1)}`);
    }
    const n = R.onlyOrig.length + R.onlyAlt.length;
    if (n) out.result.push(`分岔後共有 ${n} 件重大事件只在其中一個世界發生`);
    return out;
  };




  // ---------- 遠古時代 ----------
  // 遠古一期好幾年，事件用期數（e.tick）定位；可以改寫的事件：
  // 自行發明（之後這個地區只能等鄰居傳入）、政體形成、出兵、政體瓦解或失去地區、瘟疫
  WhatIf.ancientOptions = function (w, e) {
    if (e.tick == null) return [];
    const R = w.ancient.regions, P = w.ancient.polities;
    const rn = (id) => (R[id] ? R[id].name : id);
    const pn = (id) => (P[id] ? P[id].name : id);
    const base = { eventId: e.id, tick: e.tick, y: e.y, m: 1 };
    const out = [];
    const add = (label, t) => out.push({ key: 'block', action: 'block', label, target: Object.assign({}, base, t) });
    const rid = e.countries[0];
    if (e.type === 'tech' && e.techId && (e.causes || [])[0] === '自行發明') {
      add(`如果${rn(rid)}沒有自己發明「${WS.Data.ancientTechs[e.techId].name}」（只能等鄰近地區傳入）`, { kind: 'invent', region: rid, techId: e.techId });
    } else if (e.type === 'polity' && e.polity && /新政體形成/.test(e.title)) {
      add(`如果${rn(rid)}這時沒有形成「${pn(e.polity)}」`, { kind: 'polity', region: rid });
    } else if (e.type === 'polity' && e.polity && /^(.+)發展為(.+)：/.test(e.title)) {
      // 政體升級（酋邦 → 城邦 → 王國 → 帝國；第十一輪：這類大事沒有「如果？」）
      const m = e.title.match(/^(.+)發展為(.+)：/);
      add(`如果${m[1]}這時沒有發展為${m[2]}`, { kind: 'upgrade', polity: e.polity, countries: e.countries.slice() });
    } else if (e.type === 'polity' && e.polity && /(瓦解|失去)/.test(e.title)) {
      add(`如果${pn(e.polity)}這時沒有${/瓦解/.test(e.title) ? '瓦解' : '失去' + rn(e.countries[1])}`, { kind: 'collapse', polity: e.polity, countries: e.countries.slice() });
    } else if (e.type === 'war' && e.polity && e.countries[1]) {
      add(`如果${pn(e.polity)}沒有出兵${rn(e.countries[1])}`, { kind: 'war', a: e.polity, d: e.countries[1], countries: e.countries.slice() });
    } else if (e.type === 'conditional' && e.defId === 'plague') {
      add(`如果${rn(rid)}沒有發生這場瘟疫`, { kind: 'plague', region: rid });
    }
    return out;
  };

  WhatIf.compareAncient = function (orig, alt, info) {
    const A = WS.Ancient;
    const ids = A.ids(orig);
    const row = (w, id) => {
      const r = w.ancient.regions[id], p = r.polity ? w.ancient.polities[r.polity] : null;
      return { pop: A.popOf(r), farm: A.farmShare(r), cities: r.cities.length, polity: p ? p.name : '—', era: r.era, techs: Object.keys(r.tech).filter((t) => r.tech[t].done).length };
    };
    const rows = ids.map((id) => {
      const a = row(orig, id), b = row(alt, id);
      const score = Math.abs(Math.log(Math.max(1e-6, b.pop) / Math.max(1e-6, a.pop))) + Math.abs(b.farm - a.farm) + Math.abs(b.cities - a.cities) / 4 + (a.polity !== b.polity ? 0.3 : 0) + Math.abs(b.techs - a.techs) / 10;
      return { id, name: orig.ancient.regions[id].name, orig: a, alt: b, score };
    }).sort((x, y) => y.score - x.score);
    const sum = (w) => {
      const s = A.summary(w);
      return { pop: s.pop, polities: s.polities, states: s.states, cities: s.cities, writing: s.writing, farming: s.farming };
    };
    const world = { orig: sum(orig), alt: sum(alt) };
    // 世界第一次：哪些發明的地點或年代不同
    const firsts = [];
    const keys = new Set(Object.keys(orig.ancient.firsts).concat(Object.keys(alt.ancient.firsts)));
    for (const k of keys) {
      const a = orig.ancient.firsts[k], b = alt.ancient.firsts[k];
      if (a && b && a.region === b.region && a.year === b.year) continue;
      if ((a && a.region == null) || (b && b.region == null)) continue;
      firsts.push({ key: k, orig: a || null, alt: b || null });
    }
    const T = (e) => (e.tick != null ? e.tick : 0);
    const after = (w) => w.events.filter((e) => T(e) >= info.tick && e.level >= 2 && e.type !== 'branch' && e.type !== 'system');
    const unmatched = (list, other) => {
      const pool = {};
      for (const e of other) pool[e.title] = (pool[e.title] || 0) + 1;
      return list.filter((e) => { if (pool[e.title]) { pool[e.title]--; return false; } return true; });
    };
    const oe = after(orig).filter((e) => e.id !== info.eventId);
    const ae = after(alt).filter((e) => e.type !== 'whatif');
    const onlyOrig = unmatched(oe, ae), onlyAlt = unmatched(ae, oe);
    const chain = [{ y: info.y, m: 1, kind: 'start', title: info.label, why: [`從${info.from}重跑，只改寫這件事`] }];
    const merged = onlyOrig.map((e) => ({ e, side: 'orig' })).concat(onlyAlt.map((e) => ({ e, side: 'alt' }))).sort((x, y) => T(x.e) - T(y.e) || (x.side === 'orig' ? -1 : 1));
    for (const { e, side } of merged) {
      if (chain.length >= 8) break;
      if (e.level < 3 && e.type !== 'polity' && e.type !== 'war') continue;
      chain.push({ y: e.y, m: 1, kind: side === 'orig' ? 'gone' : 'new', title: e.title, why: (e.causes || []).slice(0, 3), eventId: e.id, side });
    }
    const top = rows[0] ? rows[0].id : null;
    const reasons = {};
    if (top) {
      reasons[top] = {};
      const led = (w) => { const out = {}; const r = w.ancient.regions[top]; for (const y of r.causes.years) if (y.year >= info.y) for (const f in y.data.population || {}) out[f] = (out[f] || 0) + y.data.population[f].v; return out; };
      const a = led(orig), b = led(alt);
      reasons[top].population = [...new Set(Object.keys(a).concat(Object.keys(b)))].map((k) => ({ factor: k, orig: a[k] || 0, alt: b[k] || 0, diff: (b[k] || 0) - (a[k] || 0) }))
        .filter((x) => Math.abs(x.diff) > 1e-9).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)).slice(0, 3);
    }
    const first = chain.find((c) => c.kind !== 'start');
    const wo = world.orig, wa = world.alt;
    const dpop = wo.pop > 0 ? (wa.pop / wo.pop - 1) * 100 : 0;
    const res = [];
    if (!info.applied) res.push('重跑時沒有遇到這件事，兩個世界沒有分岔。');
    else {
      res.push(Math.abs(dpop) >= 0.5 ? `到${A.yearLabel(orig.year)}，世界人口 ${dpop >= 0 ? '+' : ''}${dpop.toFixed(1)}%（平行世界比原世界）` : `到${A.yearLabel(orig.year)}，世界人口幾乎一樣`);
      if (wo.polities !== wa.polities || wo.states !== wa.states) res.push(`政體：原世界 ${wo.polities} 個（國家 ${wo.states}）、平行世界 ${wa.polities} 個（國家 ${wa.states}）`);
      if (rows[0] && rows[0].score > 0.05) { const r0 = rows[0]; res.push(`整體差異最大（人口、農業、城市、政體、科技合計）的是${r0.name}：人口 ${WhatIf.pctText(r0.orig.pop > 0 ? (r0.alt.pop / r0.orig.pop - 1) * 100 : 0)}${r0.orig.polity !== r0.alt.polity ? `，政體 ${r0.orig.polity} → ${r0.alt.polity}` : ''}`); }
      if (firsts.length) res.push(`有 ${firsts.length} 項發明的地點或年代不同`);
    }
    const summary = { changed: `${A.yearLabel(info.y)}：${info.label}`, first: first ? { y: first.y, after: Math.max(0, first.y - info.y), title: first.title, side: first.side, eventId: first.eventId, ancient: true } : null, diverge: null, result: res };
    return {
      summary,
      ancient: true, label: info.label, y: info.y, m: 1, tick: info.tick, applied: info.applied, from: info.from,
      years: orig.year - info.y, now: { y: orig.year, m: 1 }, focus: top, rows, world, firsts, onlyOrig, onlyAlt, chain, reasons,
      failed: (info.failed || []).map((f) => ({ y: f.cmd.y, m: 1, text: f.cmd.cmd === 'divine' && WS.Divine.ANCIENT_KINDS ? '神之手：' + ((WS.Divine.ANCIENT_KINDS[f.cmd.args[0]] || {}).name || f.cmd.args[0]) : f.cmd.cmd, reason: f.reason }))
    };
  };

  function describeCmd(w, c) {
    if (c.cmd === 'policy') return `${nameOf(w, c.args[0])}執行「${(WS.Policies.defs[c.args[1]] || { name: c.args[1] }).name}」`;
    if (c.cmd === 'rule') return `修改世界規則「${(WS.Data.rules[c.args[0]] || { name: c.args[0] }).name}」`;
    return c.cmd;
  }
})(typeof window !== 'undefined' ? window : globalThis);
