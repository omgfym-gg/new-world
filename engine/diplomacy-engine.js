// Diplomacy Engine：雙邊關係、互信、貿易、記憶、聯盟、國際組織（第 6.6 節）
// 外交關係變化 = 共同利益 + 合作 + 互信 − 威脅 − 衝突 − 歷史仇恨
(function (root) {
  const WS = (root.WS = root.WS || {});
  const Dip = (WS.Diplomacy = {});
  // 組織名稱用成員國名的第一個字組成（「法英俄合作組織」）。翻譯時要知道每個字是哪一國，
  // 這裡把簡稱與成員國全名記在 WS.orgAbbr（只給 i18n 顯示用，不寫進世界狀態、不影響模擬）
  Dip.noteAbbr = (w, org) => {
    const m = /^(.+?)(安全同盟|合作組織)$/.exec(org.name || '');
    if (!m) return;
    // 名稱只取創始成員（之後加入的成員接在後面，不在名稱裡）
    const founders = (org.founders || org.members || []).slice(0, m[1].length);
    const names = founders.map((id) => w.countries[id]).filter(Boolean).map((c) => (c.name[0] === m[1][founders.indexOf(c.id)] ? c.name : c.formerName || c.name));
    if (names.length === m[1].length) (WS.orgAbbr = WS.orgAbbr || {})[m[1]] = names;
  };
  Dip.noteAllAbbr = (w) => { for (const o of Object.values((w && w.organizations) || {})) Dip.noteAbbr(w, o); };

  Dip.regimeSimilarity = function (w, A, B) {
    const U = WS.util, dp = w.params.diplomacy;
    const fa = (U.regime(w, A.regime) || {}).family, fb = (U.regime(w, B.regime) || {}).family;
    if (fa === 'commune' && fb === 'commune') return 40;
    if (A.regime === B.regime) return dp.sameRegime;
    if ((fa === 'socialist') !== (fb === 'socialist')) return dp.socialistGap;
    if ((fa === 'democracy' && fb === 'autocracy') || (fb === 'democracy' && fa === 'autocracy')) return dp.democracyVsAutocracy;
    return 0;
  };

  // 地理距離（首都座標的大圓距離，公里）與「鄰近程度」0–1：越近往來越多、威脅也越直接
  Dip.distance = function (A, B) {
    const rad = Math.PI / 180;
    const la1 = (A.lat || 0) * rad, la2 = (B.lat || 0) * rad, dl = ((B.lon || 0) - (A.lon || 0)) * rad;
    const c = Math.sin(la1) * Math.sin(la2) + Math.cos(la1) * Math.cos(la2) * Math.cos(dl);
    return 6371 * Math.acos(Math.max(-1, Math.min(1, c)));
  };
  Dip.proximity = function (w, A, B) {
    const km = w.params.diplomacy.nearKm;
    return km ? Math.exp(-Dip.distance(A, B) / km) : 1;
  };
  // 宗主國與屬地、或同一宗主國的屬地：同一個帝國內部的往來
  Dip.sameEmpire = (A, B) => !!(A.overlord && (A.overlord === B.id || A.overlord === B.overlord)) || (B.overlord === A.id);

  // 貿易依存的目標：開放程度、關係，加上距離（鄰國往來多）、雙方經濟規模（大經濟體彼此貿易多）、同一帝國內部
  Dip.tradeTarget = function (w, r, A, B, worldGdp, near) {
    const dp = w.params.diplomacy;
    if (r.war) return 0;
    const size = Math.sqrt(Math.max(0, A.econ.gdp) * Math.max(0, B.econ.gdp)) / Math.max(1e-6, worldGdp);
    return WS.util.clamp(dp.tradeBase + dp.tradeOpen * Math.min(A.econ.openness, B.econ.openness) + r.rel / 250
      + dp.tradeNear * near + dp.tradeSize * Math.sqrt(size) + (Dip.sameEmpire(A, B) ? dp.tradeEmpire : 0), 0, 1);
  };
  // 介面用（只讀）：互信與貿易依存的目標值是怎麼組成的
  Dip.explain = function (w, r) {
    const U = WS.util, dp = w.params.diplomacy, ids = U.ids(w);
    const A = w.countries[r.a], B = w.countries[r.b];
    const near = Dip.proximity(w, A, B), mem = Dip.memorySum(w, r);
    const trust = [['基準', 50], ['關係 ÷ 2', r.rel / 2], ['同盟', r.alliance ? dp.trustAlliance : 0], ['共同國際組織', Dip.sharedOrg(w, r.a, r.b) ? dp.trustOrg : 0],
      ['長期貿易往來', dp.trustTrade * r.trade], ['戰爭與毀約的記憶', mem < 0 ? dp.trustGrudge * mem : 0], ['正在交戰', r.war ? -40 : 0]];
    const worldGdp = ids.reduce((s, id) => s + Math.max(0, w.countries[id].econ.gdp), 0);
    const size = Math.sqrt(Math.max(0, A.econ.gdp) * Math.max(0, B.econ.gdp)) / Math.max(1e-6, worldGdp);
    const trade = r.war ? [['正在交戰', 0]] : [['基礎', dp.tradeBase], ['雙方開放程度', dp.tradeOpen * Math.min(A.econ.openness, B.econ.openness)], ['關係', r.rel / 250],
      [`距離（首都相距約 ${(Math.round(Dip.distance(A, B) / 100) * 100).toLocaleString('en-US')} 公里）`, dp.tradeNear * near], ['雙方經濟規模', dp.tradeSize * Math.sqrt(size)], ['同一帝國', Dip.sameEmpire(A, B) ? dp.tradeEmpire : 0]];
    return { trust: trust.filter(([, v]) => v), trustTarget: U.clamp(trust.reduce((s2, [, v]) => s2 + v, 0), 0, 100), trade: trade.filter(([, v]) => v), tradeTarget: Dip.tradeTarget(w, r, A, B, worldGdp, near) };
  };
  // 世界建立時：互信與貿易直接從起點關係算出（不要全部從 50、15% 開始）
  Dip.init = function (w) {
    const U = WS.util, dp = w.params.diplomacy, ids = U.ids(w);
    const worldGdp = ids.reduce((s, id) => s + Math.max(0, w.countries[id].econ.gdp), 0);
    for (const key of Object.keys(w.relations)) {
      const r = w.relations[key], A = w.countries[r.a], B = w.countries[r.b];
      if (!A || !B) continue;
      r.trust = U.clamp(50 + r.rel / 2 + (r.alliance ? dp.trustAlliance : 0), 0, 100);
      r.trade = Dip.tradeTarget(w, r, A, B, worldGdp, Dip.proximity(w, A, B));
    }
  };

  Dip.memorySum = function (w, r) {
    const decay = w.params.diplomacy.memoryDecay;
    return r.memory.reduce((s, m) => s + m.v * Math.pow(decay, w.year - m.year), 0);
  };

  Dip.remember = function (w, a, b, v, text) {
    const r = WS.util.relation(w, a, b);
    if (!r) return;
    r.memory.push({ v, text, year: w.year, month: w.month });
    if (r.memory.length > 12) r.memory.shift();
  };

  Dip.sharedOrg = function (w, a, b) {
    for (const id in w.organizations) {
      const o = w.organizations[id];
      if (o.active && o.members.includes(a) && o.members.includes(b)) return o;
    }
    return null;
  };

  Dip.step = function (w, ids, ctx) {
    const U = WS.util, dp = w.params.diplomacy;
    const alive = new Set(ids);
    const worldGdp = ids.reduce((s, id) => s + Math.max(0, w.countries[id].econ.gdp), 0);
    for (const key of Object.keys(w.relations).sort()) {
      const r = w.relations[key];
      if (!alive.has(r.a) || !alive.has(r.b)) continue;
      const A = w.countries[r.a], B = w.countries[r.b];
      const near = Dip.proximity(w, A, B);
      // 遠方國家的威脅與野心打折（隔著半個地球的大國不像鄰國那樣有威脅）
      const reach = dp.nearKm ? dp.farThreat + (1 - dp.farThreat) * near : 1;
      const parts = {
        '既有爭端或情誼': r.base,
        '制度差異': Dip.regimeSimilarity(w, A, B),
        '貿易往來': r.trade * dp.tradeWeight,
        '同盟關係': r.alliance ? dp.allianceBonus : 0,
        '歷史記憶': Dip.memorySum(w, r),
        '軍備競賽': A.fiscal.budget.military > 0.45 || B.fiscal.budget.military > 0.45 ? dp.armsRace : 0,
        '國際組織': Dip.sharedOrg(w, r.a, r.b) ? 10 : 0,
        '軍事威脅': r.base < 0 && w.rules.states !== false ? reach * dp.threatWeight * Math.min(2, Math.max(0, Math.max(A.mil.power, B.mil.power) / Math.max(1e-6, Math.min(A.mil.power, B.mil.power)) - 1.2)) : 0,
        '擴張野心': r.base < 0 && (A.goal === 'expand' || B.goal === 'expand') ? reach * dp.ambition : 0,
        '和平合作方向': A.goal === 'peace' && B.goal === 'peace' ? 15 : 0
      };
      if (w.rules.language === true) parts['共同語言'] = w.params.rules.languageRelation;
      let target = 0;
      for (const k in parts) target += parts[k];
      if (r.war) target = -90;
      target = U.clamp(target, -100, 100);
      r.parts = parts;
      r.target = target;
      r.rel += (target - r.rel) * dp.adjust;
      // 互信：跟著關係走，但同盟、共同組織、長期貿易會累積信任，戰爭與毀約的記憶會留下陰影；
      // 信任建立得慢、失去得快（示意值見 params.diplomacy.trust*）
      const mem = Dip.memorySum(w, r);
      const trustTarget = U.clamp(50 + r.rel / 2 + (r.alliance ? dp.trustAlliance : 0) + (Dip.sharedOrg(w, r.a, r.b) ? dp.trustOrg : 0)
        + dp.trustTrade * r.trade + (mem < 0 ? dp.trustGrudge * mem : 0) + (r.war ? -40 : 0), 0, 100);
      r.trust = U.clamp(r.trust + (trustTarget - r.trust) * (trustTarget < r.trust ? dp.trustDown : dp.trustUp), 0, 100);
      let tt = Dip.tradeTarget(w, r, A, B, worldGdp, near);
      if (w.rules.currency === false) tt *= 0.7;
      if (w.rules.language === true) tt = Math.min(1, tt * w.params.rules.languageTrade);
      r.trade += (tt - r.trade) * dp.tradeAdjust;
      if (r.alliance && r.rel < 0) {
        r.alliance = false;
        WS.Events.log(w, ctx, { type: 'diplomacy', title: `${A.name}與${B.name}的同盟瓦解`, countries: [r.a, r.b], level: 1, causes: ['雙方關係降到 ' + r.rel.toFixed(0)] });
      }
    }

    // 每年一月：檢查是否形成或解散國際組織（動態新實體）
    if (w.month !== 1) return;
    for (const oid of Object.keys(w.organizations).sort()) {
      const o = w.organizations[oid];
      if (!o.active) continue;
      o.members = o.members.filter((m) => alive.has(m));
      let s = 0, n = 0;
      for (let i = 0; i < o.members.length; i++) for (let j = i + 1; j < o.members.length; j++) { s += U.relation(w, o.members[i], o.members[j]).rel; n++; }
      if (o.members.length < 2 || (n && s / n < 10)) {
        o.active = false; o.dissolved = w.year;
        WS.Events.log(w, ctx, { type: 'organization', title: `「${o.name}」解散`, countries: o.members, level: 2, causes: ['成員之間平均關係降到 ' + (n ? (s / n).toFixed(0) : '—')] });
      }
    }
    const blockedOrgs = new Set();
    for (const a of ids) {
      const friends = ids.filter((b) => b !== a && U.relation(w, a, b).rel > dp.orgFormRelation && !U.relation(w, a, b).war);
      if (friends.length < dp.orgFormMembers - 1) continue;
      const group = [a];
      for (const b of friends) if (group.every((g) => g === b || U.relation(w, g, b).rel > dp.orgFormRelation)) group.push(b);
      if (group.length < dp.orgFormMembers) continue;
      group.sort();
      const covered = Object.values(w.organizations).some((o) => o.active && group.every((g) => o.members.includes(g)));
      if (covered) continue;
      const threat = ids.some((x) => !group.includes(x) && group.filter((g) => U.relation(w, g, x).rel < -30).length >= 2);
      // 2026-12 自己試玩：關係好的國家很多時，每年都用略為不同的成員組合成立新組織（到 2030 年有 131 個、名字越來越長）。
      // 已經有同類組織包含這群國家的一半以上時，改成讓其餘國家加入那個組織；每個國家最多參加 orgMaxPerCountry 個組織
      const kind = threat ? 'security' : 'economic';
      const maxOrgs = dp.orgMaxPerCountry || Infinity;
      const orgCount = (g) => Object.values(w.organizations).filter((o) => o.active && o.members.includes(g)).length;
      const host = Object.values(w.organizations).filter((o) => o.active && o.purpose === kind && group.filter((g) => o.members.includes(g)).length * 2 >= group.length)
        .sort((x, y) => group.filter((g) => y.members.includes(g)).length - group.filter((g) => x.members.includes(g)).length || (x.id < y.id ? -1 : 1))[0];
      if (host) {
        const joiners = group.filter((g) => !host.members.includes(g) && orgCount(g) < maxOrgs && host.members.every((m) => U.relation(w, g, m).rel > dp.orgFormRelation / 2));
        if (!joiners.length) continue;
        host.founders = host.founders || host.members.slice();
        for (const g of joiners) {
          host.members.push(g);
          if (kind === 'security') for (const m of host.members) if (m !== g) U.relation(w, g, m).alliance = true;
        }
        WS.Events.log(w, ctx, {
          type: 'organization', title: `${joiners.map((g) => w.countries[g].name).join('、')}加入「${host.name}」`, countries: joiners.concat(host.members.filter((m) => !joiners.includes(m)).slice(0, 3)), level: 2,
          causes: joiners.map((g) => `${w.countries[g].name}和現有成員的關係都在 ${Math.round(dp.orgFormRelation / 2)} 以上`)
        });
        continue;
      }
      if (group.some((g) => orgCount(g) >= maxOrgs)) continue;
      // 「如果？」：這個組織沒有成立（只在平行世界；之後的年份仍可能依關係再成立）
      const gk = group.join(',');
      if (blockedOrgs.has(gk)) continue;
      const ov = WS.WhatIf ? WS.WhatIf.take(w, (o) => o.kind === 'org' && o.members === gk) : null;
      if (ov) {
        blockedOrgs.add(gk);
        const ev = WS.WhatIf.logDivergence(w, ctx, ov, group, ['原世界線中：成員國關係密切，成立國際組織']);
        ev.effects = ['這一年沒有成立這個組織', '之後是否成立，仍由各國關係決定'];
        continue;
      }
      const name = group.map((g) => w.countries[g].name[0]).join('') + (threat ? '安全同盟' : '合作組織');
      const org = WS.State.createOrganization(w, name, group, threat ? 'security' : 'economic');
      Dip.noteAbbr(w, org);
      if (threat) for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) U.relation(w, group[i], group[j]).alliance = true;
      WS.Events.log(w, ctx, {
        type: 'organization', title: `新的國際組織成立：「${org.name}」`, countries: group, level: 3,
        major: group.includes(w.focus), orgFound: true, orgName: org.name,
        text: threat ? '成員國面對共同威脅，結成安全同盟。' : '成員國關係密切，建立經濟與外交合作機制。',
        causes: group.slice(1).map((g) => `${w.countries[group[0]].name}與${w.countries[g].name}關係 ${U.relation(w, group[0], g).rel.toFixed(0)}`)
          .concat(threat ? ['存在共同敵對國家'] : [])
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
