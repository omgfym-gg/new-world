// History System：年度數列、因果結算、歷史敘述（模板，不依賴 AI）、數值驗證
(function (root) {
  const WS = (root.WS = root.WS || {});
  const History = (WS.History = {});

  History.METRICS = ['pop', 'gdp', 'gdppc', 'stability', 'legitimacy', 'edu', 'power', 'tech', 'urban', 'debtRatio', 'health'];
  History.LABELS = {
    pop: '人口', gdp: 'GDP（億美元）', gdppc: '人均 GDP（美元）', stability: '政治穩定', legitimacy: '政府合法性',
    edu: '教育水準', power: '軍事能力', tech: '科技累積', urban: '城市化率（%）', debtRatio: '國債／GDP（%）', health: '醫療水準'
  };

  History.emptySeries = function (n) {
    const s = {};
    for (const k of History.METRICS) s[k] = new Array(n).fill(null);
    return s;
  };

  History.snapshot = function (c) {
    const U = WS.util;
    return {
      pop: U.popTotal(c), gdp: c.econ.gdp, gdppc: c.econ.gdppc, stability: c.pol.stability, legitimacy: c.pol.legitimacy,
      edu: c.demo.edu, power: c.mil.power, tech: WS.Technology.score(c), urban: c.demo.urban * 100,
      debtRatio: (c.fiscal.debt / Math.max(1e-6, c.econ.gdp)) * 100, health: c.demo.health * 100
    };
  };

  History.record = function (w) {
    const s = w.series;
    s.labels.push(w.year);
    const n = s.labels.length;
    let pop = 0, gdp = 0;
    for (const id of Object.keys(w.countries).sort()) {
      const c = w.countries[id];
      const ser = s.c[id] || (s.c[id] = History.emptySeries(n - 1));
      const snap = c.alive ? History.snapshot(c) : null;
      for (const k of History.METRICS) ser[k].push(snap ? +snap[k].toFixed(4) : null);
      if (snap) { pop += snap.pop; gdp += snap.gdp; }
    }
    s.world.pop.push(+pop.toFixed(3));
    s.world.gdp.push(+gdp.toFixed(3));
  };

  // 每年一月：結算上一年的因果紀錄，並產生年度歷史敘述
  History.finalizeYear = function (w, ctx) {
    const U = WS.util;
    for (const id of U.ids(w)) {
      const c = w.countries[id];
      c.causes.years.push({ year: w.year - 1, data: c.causes.cur });
      if (c.causes.years.length > 30) c.causes.years.shift();
      c.causes.cur = {};
    }
    History.record(w);
    History.narrate(w);
    if (WS.Headlines) WS.Headlines.build(w);
  };

  // 舊版存檔的年度紀錄（2026-12 以前）寫的是「人口 435 百萬」「GDP 230」（十億，沒有單位）與「（-0）」「（-15）」：
  // 顯示時換成現在的寫法（4.35 億、2,300 億、0.0、-15.0），只改顯示，不改存檔內容
  History.displayText = function (text) {
    const U = WS.util;
    const num = (s) => parseFloat(String(s).replace(/,/g, ''));
    const sg = (s) => { const v = parseFloat(s); return isNaN(v) ? s : U.sgn(v); };
    return String(text || '')
      .replace(/(人口 )(-?[\d,.]+) 百萬(（)([-+]?[\d.]+)%(）)/g, (m, a, p, l, c, r) => a + U.fmtPop(num(p)) + l + sg(c) + '%' + r)
      .replace(/GDP (-?[\d,.]+)（([-+]?[\d.]+)%）/g, (m, g, c) => `GDP ${U.fmtGdp(num(g))}（${sg(c)}%）`)
      .replace(/政治穩定 (\d+)（([-+]?\d+)）/g, (m, v, c) => `政治穩定 ${v}（${sg(c)}）`);
  };

  // 某一國某一年的年度敘述（只讀年度數列、因果帳與事件紀錄，可以替任何國家、任何保存範圍內的年份產生）
  // 第九輪：換觀察國之後，歷史紀錄仍然只寫原本的國家 → 畫面改用這個函式，依目前觀察的國家重新寫
  History.yearText = function (w, id, y) {
    const U = WS.util;
    const s = w.series, i = s.labels.indexOf(y + 1), j = s.labels.indexOf(y);
    const c = w.countries[id], ser = s.c[id];
    if (!c || !ser || i < 0 || j < 0 || ser.pop[i] == null || ser.pop[j] == null) return null;
    const lines = [];
    const d = (k) => ser[k][i] - ser[k][j];
    const pct = (k) => (ser[k][j] ? (d(k) / ser[k][j]) * 100 : 0);
    lines.push(`${c.name}人口 ${U.fmtPop(ser.pop[i])}（${U.sgn(pct('pop'))}%），${w.rules.currency === false ? '產出（替代估值）' : 'GDP'} ${U.fmtGdp(ser.gdp[i])}（${U.sgn(pct('gdp'))}%），政治穩定 ${ser.stability[i].toFixed(0)}（${U.sgn(d('stability'))}）。`);
    const yearCauses = c.causes.years.find((x) => x.year === y);
    const st = yearCauses && yearCauses.data.stability;
    if (st) {
      const worst = Object.entries(st).sort((a, b) => a[1].v - b[1].v)[0];
      const best = Object.entries(st).sort((a, b) => b[1].v - a[1].v)[0];
      if (worst && worst[1].v < -1) lines.push(`穩定度最大的壓力來自「${worst[0]}」。`);
      if (best && best[1].v > 1) lines.push(`主要支撐來自「${best[0]}」。`);
    }
    History.eventLines(w, y, id, lines);
    return lines.join('\n');
  };
  // 五測：「中國：革命」和它造成的「中國制度轉變：革命成功」是同一件事，列成兩件像是發生兩次 → 有結果時只列結果
  // （只影響清單顯示，事件紀錄都還在；結果的事件裡可以點回源頭，「如果？」也會改寫源頭）
  History.mergeCauses = function (list) {
    const told = new Set(list.filter((e) => e.parent && ['regime', 'newcountry'].includes(e.type)).map((e) => e.parent));
    return list.filter((e) => !(e.type === 'conditional' && told.has(e.id)));
  };
  // 這一年的大事與年底還在打的戰爭（國家模式裡和這一國無關的事標「國際消息」）
  History.eventLines = function (w, y, id, lines) {
    // 全球災難（小行星、核戰、瘟疫…）影響全世界，每一國的紀錄都寫
    const big = History.mergeCauses(w.events.filter((e) => e.y === y && e.level >= 3 && (!id || e.countries.includes(id) || e.type === 'war' || e.type === 'organization' || e.type === 'catastrophe')));
    // 只寫這一年發生的事：一月初的事件記在新的一年，不會同時出現在兩年
    if (big.length) lines.push('這一年的大事：');
    for (const e of big.slice(0, 5)) lines.push(`• ${e.y} 年 ${e.m} 月：${e.title}${id && !e.countries.includes(id) ? '（國際消息）' : ''}`);
    if (big.length > 5) lines.push(`（另有 ${big.length - 5} 件，見事件紀錄）`);
    const wars = w.wars.filter((x) => (x.start.y < y || (x.start.y === y)) && (!x.ended || (x.end && x.end.y > y))).map((x) => x.name);
    if (wars.length) lines.push('進行中的戰爭：' + wars.join('、') + '。');
  };

  History.narrate = function (w) {
    const U = WS.util;
    const s = w.series, n = s.labels.length;
    if (n < 2) return;
    const y = w.year - 1;
    const focus = w.mode === 'country' && w.countries[w.focus] && w.countries[w.focus].alive ? w.focus : null;
    let text;
    if (focus) text = History.yearText(w, focus, y);
    else {
      const lines = [];
      if (w.mode === 'global') {
        const wp = s.world.pop, wg = s.world.gdp;
        lines.push(`世界人口 ${U.fmtPop(wp[n - 1])}（${U.sgn(((wp[n - 1] - wp[n - 2]) / wp[n - 2]) * 100)}%），${w.rules.currency === false ? '世界產出（替代估值）' : '世界 GDP'} ${U.fmtGdp(wg[n - 1])}（${U.sgn(((wg[n - 1] - wg[n - 2]) / wg[n - 2]) * 100)}%）。`);
      }
      History.eventLines(w, y, null, lines);
      text = lines.join('\n');
    }
    // 記下這一年寫的是哪一國（國家模式的觀察國；換觀察國後，畫面上可以分清楚每一年寫的是誰）
    w.chronicle.push(Object.assign({ year: y, text: text || '' }, focus ? { focus } : {}));
    if (w.chronicle.length > 400) w.chronicle.shift();
  };

  // ---- 數值驗證（第 14.2 節）----
  const Validation = (WS.Validation = {});
  Validation.walk = function (obj, path, issues) {
    for (const k in obj) {
      const v = obj[k];
      if (typeof v === 'number') {
        if (!isFinite(v)) { issues.push(path + k + ' 為無效數字'); obj[k] = 0; }
      } else if (v && typeof v === 'object' && k !== 'causes' && k !== 'decisions' && k !== 'memory') Validation.walk(v, path + k + '.', issues);
    }
  };
  Validation.step = function (w, ids, ctx, prevPop) {
    const U = WS.util;
    const issues = [];
    for (const id of ids) {
      const c = w.countries[id];
      Validation.walk(c, id + '.', issues);
      const P = U.popTotal(c);
      if (prevPop[id] && Math.abs(P / prevPop[id] - 1) > 0.03 && !ctx.territory) issues.push(`${c.name}人口單月變動 ${((P / prevPop[id] - 1) * 100).toFixed(1)}%（異常）`);
      for (const k of ['stability', 'legitimacy', 'support', 'conflict', 'corruption', 'admin', 'localPower', 'armyLoyalty', 'inequality', 'exhaustion']) {
        if (c.pol[k] < 0 || c.pol[k] > 100) { issues.push(`${c.name}.${k} 超出 0–100，已修正`); c.pol[k] = U.clamp(c.pol[k], 0, 100); }
      }
      if (c.res.coal < 0 || c.res.oil < 0) { issues.push(`${c.name}資源存量為負，已修正`); c.res.coal = Math.max(0, c.res.coal); c.res.oil = Math.max(0, c.res.oil); }
      const mp = WS.Military.manpower(c, w);
      if (c.mil.personnel > mp * 1.01) { issues.push(`${c.name}兵力超過可動員人口，已修正`); c.mil.personnel = mp; }
      for (const t in c.tech) {
        if (c.tech[t].adoption > 0 && !U.invented(c, w, t)) issues.push(`${c.name}的「${WS.Data.techs[t].name}」未完成研究卻已普及`);
      }
      if (w.month !== 1 && !ctx.territory && c.econ.gdp > (c.econ.gdpHist[c.econ.gdpHist.length - 2] || c.econ.gdp) * 1.1) issues.push(`${c.name} GDP 單月增加超過 10%`);
    }
    // 分支污染檢查：同一份世界物件不得被兩個分支共用（以 branch.id 標記）
    w.validation.checks++;
    if (issues.length) {
      for (const t of issues) w.validation.issues.push({ y: w.year, m: w.month, text: t });
      if (w.validation.issues.length > 100) w.validation.issues.splice(0, w.validation.issues.length - 100);
    }
    return issues;
  };
})(typeof window !== 'undefined' ? window : globalThis);
