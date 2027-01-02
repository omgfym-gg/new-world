// Event System：固定歷史事件、條件事件、動態事件與因果紀錄（第 10 章）
// 每個事件都記錄：時間、相關國家、原因、觸發條件、直接影響、後續事件。
(function (root) {
  const WS = (root.WS = root.WS || {});
  const Events = (WS.Events = {});
  const U = () => WS.util;

  Events.log = function (w, ctx, e) {
    w.counters.event++;
    const ev = Object.assign({ id: 'E' + w.counters.event, y: w.year, m: w.month, level: 1, countries: [], causes: [], effects: [], followups: [] }, e);
    if (w.era === 'ancient') ev.tick = w.tick;   // 遠古：一期好幾年，用期數定位（「如果？」重跑用）
    if (ev.parent) {
      const p = w.events.find((x) => x.id === ev.parent);
      if (p) p.followups.push(ev.id);
    }
    w.events.push(ev);
    if (w.events.length > 3000) w.events.splice(0, w.events.length - 3000);
    // 這一期記下的事件（只給介面決定要不要暫停，不影響模擬）
    if (ctx) (ctx.logged || (ctx.logged = [])).push(ev);
    return ev;
  };

  // ---------- 事件節奏：哪些事件要暫停自動播放 ----------
  // 只決定「要不要停下來問玩家」，不改變世界；事件本身照樣由引擎依條件產生。
  //   critical：只暫停重大危機（戰爭爆發、革命、全球災難、世界結局；國家模式另含觀察國的政變與分裂）
  //   all：所有重要事件都詢問（舊版行為：政權更替、新國家、國際組織……）
  //   none：全部交由系統處理，不暫停（世界結局仍會顯示）
  Events.PAUSE_MODES = {
    critical: { name: '只暫停重大危機', desc: '戰爭爆發、革命、全球災難、文明毀滅時才停下來；其他事件收進年度摘要' },
    all: { name: '所有事件都詢問', desc: '政權更替、制度改革、新國家等重要事件都停下來讓你決定' },
    none: { name: '全部交由系統', desc: '不暫停，世界一路運轉；事件都收進年度摘要，結局時才停' }
  };
  const PACE = (w) => (w.params && w.params.pacing) || WS.DEFAULT_PARAMS.pacing;
  // 事件當事國占世界人口的比例（太小的部落或城邦的動盪，不打斷全球觀察）
  Events.share = function (w, ev) {
    const ids = U().ids(w);
    let tot = 0, mine = 0;
    for (const id of ids) { const p = U().popTotal(w.countries[id]); tot += p; if (ev.countries.includes(id)) mine += p; }
    return tot ? mine / tot : 0;
  };
  Events.isCritical = function (w, ev) {
    if (ev.type === 'ending' || ev.type === 'catastrophe' || ev.crisis) return true;
    const war = ev.type === 'war' && !!ev.warPair;                      // 戰爭爆發（結束不算）
    const revo = ev.type === 'conditional' && ev.defId === 'revolution';
    if (w.mode === 'country') {
      if (!ev.countries.includes(w.focus)) return false;
      return war || revo || (ev.type === 'conditional' && ['coup', 'secession'].includes(ev.defId));
    }
    if (!war && !revo) return false;
    if (Events.share(w, ev) < PACE(w).criticalMinShare) return false;
    return !(war && Events.settling(w) && Events.recentWarPause(w, ev));
  };
  // 剛從遠古接到近代的頭幾年（params.pacing.settleYears）
  Events.settling = function (w) {
    const y = PACE(w).settleYears;
    return !!(y && w.origin && w.origin.fromAncient && w.year < w.origin.year + y);
  };
  // 不久前已經為一場戰爭停過（同一個月同時爆發的戰爭一起顯示，不算）：只看事件紀錄推算，不另外存狀態
  Events.recentWarPause = function (w, ev) {
    const gap = PACE(w).settleWarGapMonths, min = PACE(w).criticalMinShare, at = (e) => e.y * 12 + e.m;
    let last = -Infinity;
    for (const e of w.events) {
      if (e.type !== 'war' || !e.warPair || at(e) >= at(ev)) continue;
      if (at(e) - last >= gap && Events.share(w, e) >= min) last = at(e);
    }
    return at(ev) - last < gap;
  };
  Events.isNotable = function (w, ev) {
    if (w.mode === 'country') return !!ev.major && ev.countries.includes(w.focus);
    return ev.level >= 3 && ['war', 'regime', 'newcountry', 'organization', 'newregime', 'conditional'].includes(ev.type);
  };
  Events.shouldPause = function (w, ev, mode) {
    if (mode === 'none') return false;
    if (Events.isCritical(w, ev)) return true;
    return mode === 'all' && Events.isNotable(w, ev);
  };

  // ---- 領導人的壽命 ----
  // 史實人物依真實的生卒年（WS.Data.leaderLives）；史實死於暗殺、處決的人物與虛構人物用一般壽命（依種子決定，不用亂數，不影響模擬的亂數順序）。
  // 只決定「什麼時候過世」；過世後由誰接任仍由引擎決定。
  const EP = (w, k) => (w.params.events && w.params.events[k] != null ? w.params.events[k] : WS.DEFAULT_PARAMS.events[k]);
  const bare = (name) => String(name || '').replace(/（.*）$/, '');
  Events.realLife = function (w, name) {
    const R = (WS.Data.leaderLives || {})[bare(name)];
    if (!R) return null;
    if (!R[2]) return { born: R[0], died: R[1], src: 'real' };
    const [a, b] = EP(w, 'violentLife'), h = WS.hashSeed(String(w.seed) + '|life|' + bare(name)) >>> 0;
    return { born: R[0], died: R[0] + a + (h % (b + 1)), src: 'natural' };
  };
  Events.life = function (w, c, L) {
    if (!L) return null;
    if (L.born == null || L.died == null) {
      const h = WS.hashSeed(String(w.seed) + '|' + c.id + '|' + L.name + '|' + (L.since || 0)) >>> 0;
      const R = Events.realLife(w, L.name);
      if (R) { L.born = R.born; L.died = R.died; L.lifeSrc = R.src; }
      else {
        const yearAt = w.year - Math.floor(Math.max(0, w.tick - (L.since || 0)) / 12); // 上台那一年
        const [a0, a1] = EP(w, 'leaderAge'), [l0, l1] = EP(w, 'leaderLife');
        L.born = yearAt - a0 - (h % (a1 + 1));
        L.died = Math.max(yearAt + 1, L.born + l0 + ((h >>> 8) % (l1 + 1)));
        L.lifeSrc = 'sim';
      }
      L.diedM = 1 + ((h >>> 16) % 12);
    }
    return L;
  };
  // 這個月過世了嗎？
  Events.leaderDies = function (w, c) {
    const L = Events.life(w, c, c.leader);
    return !!L && (w.year > L.died || (w.year === L.died && w.month >= L.diedM));
  };
  // 退休年齡：依種子在 leaderRetire 範圍內決定（不用亂數）；一月才判斷
  Events.retires = function (w, c) {
    const L = Events.life(w, c, c.leader);
    if (!L || w.month !== 1) return false;
    const [a, b] = EP(w, 'leaderRetire'), h = WS.hashSeed(String(w.seed) + '|retire|' + c.id + '|' + L.name) >>> 0;
    return w.year - L.born >= a + (h % (b + 1));
  };
  // 歷史人物名單裡的人物這時候還在世、而且年紀夠嗎？（不在生卒年表裡的人物不檢查）
  Events.poolOk = function (w, x) {
    const R = Events.realLife(w, x.name);
    return !R || (w.year < R.died && w.year - R.born >= EP(w, 'leaderMinAge') && w.year - R.born <= EP(w, 'leaderMaxAge'));
  };
  // 名單沒有人選時的虛構人物：殖民地是宗主國改派的總督，君主制是繼承人，其餘是一般人物（名字依當地常見的名與姓組成）
  Events.fictionalName = function (w, c) {
    const key = String(w.seed) + '|' + c.id + '|' + w.tick + '|' + (c.flags.leaderTerm || 0);
    const N = WS.Names;
    if (c.overlord && c.regime === 'colonial' && w.countries[c.overlord]) return N.governor(N.culture(w, w.countries[c.overlord]), key);
    if (c.regime === 'monarchy') return N.monarch(N.culture(w, c), key, c.leader && c.leader.name);
    // 同一國不重複用過的名字（第九輪：虛構繼任者同名重複）；換幾次種子還是重複就照用
    const used = new Set(c.flags.usedNames || []);
    if (c.leader) used.add(c.leader.name);
    let name = N.person(N.culture(w, c), key);
    for (let i = 1; i < 12 && used.has(name); i++) name = N.person(N.culture(w, c), key + '|' + i);
    return name;
  };
  // 用過的領導人名字（虛構人物避免重名，只給 fictionalName 用）
  Events.noteName = function (c, name) {
    const a = c.flags.usedNames || (c.flags.usedNames = []);
    if (!a.includes(name)) a.push(name);
    if (a.length > 60) a.shift();
  };

  Events.changeLeader = function (w, c, reason, ctx, parent, preferred) {
    const old = c.leader ? c.leader.name : '—';
    let nl = null;
    // 神之手安排的候選者：只在自然更替時參與競爭，結果由機率決定
    const contest = WS.Divine ? WS.Divine.contest(w, c, ctx) : null;
    if (contest && contest.won) nl = contest.leader;
    else if (preferred) nl = preferred;
    let fromPool = false;
    // 歷史人物名單：標了制度類型（fam）的人物只在相符的制度下接任（社會主義革命後不會由李沃夫接任），其餘照順序
    const famNow = (U().regime(w, c.regime) || {}).family;
    // 已經過世或還太年輕的歷史人物不會接任
    const pick = c.leaderPool.findIndex((x) => (!x.fam || x.fam.includes(famNow)) && Events.poolOk(w, x));
    // 第幾任：起點的領導人是第 1 任，之後每次更替（歷史人物、神之手候選者、虛構人物）都算一任
    // （舊版存檔沒有 leaderTerm：從舊的虛構計數接著算）
    c.flags.leaderTerm = (c.flags.leaderTerm || c.flags.leaderCount || 1) + 1;
    let fictional = false;
    if (!(contest && contest.won) && !preferred && pick >= 0) { nl = c.leaderPool.splice(pick, 1)[0]; fromPool = true; }
    else if (!nl) { nl = { name: Events.fictionalName(w, c), fictional: true, comp: 0.35 + ctx.rng.next() * 0.4, aggr: 0.2 + ctx.rng.next() * 0.6, reform: 0.2 + ctx.rng.next() * 0.6 }; fictional = true; }
    if (c.leader) Events.noteName(c, c.leader.name);
    c.leader = Object.assign({ since: w.tick }, nl);
    delete c.leader.born; delete c.leader.died; delete c.leader.diedM; delete c.leader.lifeSrc;
    Events.life(w, c, c.leader);
    const ev = Events.log(w, ctx, {
      type: 'leader', title: `${c.name}領導人更替：${old} → ${c.leader.name}`, countries: [c.id], level: contest && contest.won ? 3 : 2, parent,
      major: c.id === w.focus,
      causes: [reason].concat(contest ? [contest.note] : []).concat(fromPool ? ['接任者取自起點時的歷史人物名單（依序接任，只選當時在世、35 到 78 歲的人物）；上台時間由模擬決定，和真實歷史不一定相同'] : [])
        .concat(fictional ? ['歷史人物名單裡已經沒有適合這個制度、當時在世的人選，由模擬產生虛構人物（名字依當地常見的名與姓組成，不是真實人物）'] : []),
      effects: [`新領導人能力 ${(c.leader.comp * 100).toFixed(0)}、改革傾向 ${(c.leader.reform * 100).toFixed(0)}、侵略傾向 ${(c.leader.aggr * 100).toFixed(0)}` + (c.leader.care != null ? `、重視民生 ${(c.leader.care * 100).toFixed(0)}` : '')]
    });
    // 讓神之手的施展紀錄也連到這次上台（追蹤後續）
    if (contest && contest.won && contest.parent) { const g = w.events.find((x) => x.id === contest.parent); if (g && !g.followups.includes(ev.id)) g.followups.push(ev.id); }
    return ev;
  };

  Events.changeRegime = function (w, c, to, title, causes, ctx, parent, extra) {
    const from = U().regime(w, c.regime).name;
    const oldName = c.name;
    c.regime = to;
    c.regimeSince = w.year; // 只給畫面顯示「這個制度從哪一年起」，引擎不讀
    const R = U().regime(w, to);
    // 國名就是王朝名稱的國家（鄂圖曼）：君主制結束後改用新國名（只改名稱，不影響任何數值）
    const rn = (WS.Data.republicNames || {})[c.id];
    if (rn && !['monarchy', 'constitutional'].includes(to) && c.name !== rn) { c.formerName = c.name; c.name = rn; }
    c.regimeLabel = c.name + '（' + R.name + '）';
    const ev = Events.log(w, ctx, Object.assign({
      // 標題寫出從什麼制度改成什麼（第九輪：俄國兩次「政治改革完成」看起來像重複觸發）
      type: 'regime', title: from === R.name ? `${oldName}政權更替：${title}（仍是${R.name}）` : `${oldName}制度轉變：${title}（${from} → ${R.name}）`, countries: [c.id], level: 3, parent, major: c.id === w.focus,
      text: `政治制度由「${from}」轉為「${R.name}」。`, causes
    }, extra || {}));
    if (R.planned && w.rules.capitalism !== false) ev.effects.push('改採計畫經濟，投資由國家分配');
    if (c.name !== oldName) ev.effects.push(`國名由「${oldName}」改為「${c.name}」`);
    return ev;
  };

  // 四測：「地方勢力 62 > 62 ✔」——62.3 四捨五入後和門檻一樣，看起來邏輯錯誤。和門檻寫成同一個數字時多寫一位小數
  function nv(v, t) { const a = v.toFixed(0); return +a === t ? v.toFixed(1) : a; }
  function cond(list) { // list of [boolean, text]
    const ok = list.every((x) => x[0]);
    // 四測：「✘ 社會衝突 47 > 50」讀起來像寫錯不等式 → 沒成立的條件寫成「社會衝突 47（需要 > 50）」
    const miss = (t) => String(t).replace(/([\d.,]+) ([<>]) ([\d.,]+)/g, '$1（需要 $2 $3）');
    return { ok, reasons: list.map((x) => (x[0] ? '✔ ' + x[1] : '✘ ' + miss(x[1]))) };
  }

  // ---- 事件定義 ----
  Events.defs = [
    // ===== 固定歷史事件（有條件，不強制發生）=====
    {
      id: 'wuchang', type: 'historical', name: '武昌起義', scenario: ['1911', '1911w'], date: [1911, 10], country: 'CHN',
      check: (w, c) => cond([[c.regime === 'monarchy', '清廷仍為君主專制'], [c.pol.stability < 50, `政治穩定度 ${nv(c.pol.stability, 50)} < 50`], [c.pol.legitimacy < 40, `政府合法性 ${nv(c.pol.legitimacy, 40)} < 40`]]),
      prob: 0.85,
      apply(w, c) { c.pol.conflict = Math.min(100, c.pol.conflict + 15); c.pol.revolutionPressure += 40; U().cause(c, 'conflict', '武昌起義', 15); return ['社會衝突 +15', '革命壓力大幅上升（之後數月革命機率提高）']; }
    },
    {
      id: 'sarajevo', type: 'historical', name: '巴爾幹危機（塞拉耶佛事件）', scenario: ['1911', '1911w'], date: [1914, 6], country: 'DEU',
      check: (w, c) => {
        const r1 = U().relation(w, 'DEU', 'RUS'), r2 = U().relation(w, 'DEU', 'FRA');
        return cond([[w.rules.war !== false && w.rules.states !== false, '世界允許國家間戰爭'], [!!r1 && r1.rel < -10, `德俄關係 ${r1 ? r1.rel.toFixed(0) : '—'} < −10`], [!!r2 && r2.rel < -30, `德法關係 ${r2 ? r2.rel.toFixed(0) : '—'} < −30`]]);
      },
      prob: 1,
      apply(w, c) {
        WS.Diplomacy.remember(w, 'DEU', 'RUS', -35, '巴爾幹危機'); WS.Diplomacy.remember(w, 'DEU', 'FRA', -15, '巴爾幹危機');
        const out = ['德俄關係急遽惡化', '德法關係惡化'];
        // 巴爾幹危機也是一場國際危機：之後幾年德國考慮對俄開戰的門檻較低（奧匈對塞爾維亞亦同）；開不開戰仍由國家 AI 判斷
        const until = w.tick + w.params.agents.crisisWarMonths;
        c.flags.crisisWith = { id: 'RUS', until, y: w.year, m: w.month };
        // 全世界劇本：奧匈與塞爾維亞都還存在時，雙方關係也惡化
        const live = (id) => w.countries[id] && w.countries[id].alive;
        if (live('AUT') && live('SRB')) { WS.Diplomacy.remember(w, 'AUT', 'SRB', -45, '塞拉耶佛刺殺事件'); WS.Diplomacy.remember(w, 'AUT', 'RUS', -15, '巴爾幹危機'); out.push('奧匈與塞爾維亞關係急遽惡化', '奧俄關係惡化'); w.countries.AUT.flags.crisisWith = { id: 'SRB', until, y: w.year, m: w.month }; }
        return out.concat(['各國將依自身判斷決定是否開戰（不強制）']);
      }
    },
    {
      id: 'twentyone', type: 'historical', name: '日本對華二十一條要求', scenario: ['1911', '1911w'], date: [1915, 1], country: 'JPN',
      check: (w, c) => {
        const C = w.countries.CHN; const r = U().relation(w, 'CHN', 'JPN');
        return cond([[!!C && C.alive, '中國存在'], [!!C && c.mil.power > C.mil.power * 1.3, '日本軍力明顯優於中國'], [!!C && C.pol.stability < 55, '中國國內不穩'], [!!r && r.rel < -10, '中日關係緊張']]);
      },
      prob: 0.9,
      apply(w, c) { const C = w.countries.CHN; WS.Diplomacy.remember(w, 'CHN', 'JPN', -25, '二十一條'); C.pol.legitimacy -= 5; C.pol.conflict += 5; U().cause(C, 'legitimacy', '二十一條屈辱', -5); U().cause(C, 'conflict', '二十一條引發民憤', 5); return ['中日關係大幅惡化', '中國政府合法性 −5', '中國社會衝突 +5']; }
    },

    // ===== 條件事件 =====
    {
      id: 'revolution', type: 'conditional', name: '革命', cooldown: 36,
      check: (w, c) => cond([[c.regime !== 'commune' && (c.regime !== 'republic' || c.pol.legitimacy < 20), c.regime === 'republic' ? '共和政府已失去合法性（< 20）' : '非民主共和或共治制度'], [c.pol.stability < 35 || c.pol.revolutionPressure > 20, `穩定度 ${nv(c.pol.stability, 35)} < 35 或革命壓力高`], [c.pol.conflict > 50, `社會衝突 ${nv(c.pol.conflict, 50)} > 50`], [c.pol.legitimacy < 40, `合法性 ${nv(c.pol.legitimacy, 40)} < 40`]]),
      prob: (w, c) => w.params.events.revolutionBase + Math.max(0, 35 - c.pol.stability) * 0.002 + c.pol.revolutionPressure * 0.003,
      apply(w, c, ctx, ev) {
        const pol = c.pol;
        const success = U().clamp(0.3 + (pol.conflict - 50) / 100 + (60 - pol.armyLoyalty) / 100 + pol.revolutionPressure / 100, 0.1, 0.9);
        const roll = ctx.rng.next();
        ev.causes.push(`革命成功機率 ${(success * 100).toFixed(0)}%（衝突、軍隊忠誠 ${pol.armyLoyalty.toFixed(0)}、革命壓力）`);
        let won = roll < success;
        if (ctx.forced === 'success' || ctx.forced === 'fail') {
          won = ctx.forced === 'success';
          ev.causes.push(`平行世界設定：革命${won ? '成功' : '失敗'}（成功機率不變，結果被改寫）`);
        }
        const P = U().popTotal(c);
        const deaths = P * 0.0005;
        c.pop.c2 -= deaths; U().cause(c, 'population', '死亡', -deaths, '革命動亂');
        if (won) {
          let to = 'republic';
          if (pol.inequality > 60 && c.demo.edu > 20 && ctx.rng.chance(0.5)) to = 'socialist';
          let born = false;
          if (to === 'republic' && c.demo.edu > 60 && pol.inequality > 55) {
            born = !U().regime(w, 'socialdemocracy');
            to = WS.State.ensureRegime(w, 'socialdemocracy', { name: '社會民主共和', family: 'democracy', elections: true, repression: false, emergent: true });
          }
          pol.legitimacy = 55; pol.stability = Math.max(15, pol.stability - 10); pol.conflict -= 15; pol.armyLoyalty = 50; pol.revolutionPressure = 0;
          for (const s in c.econ.sec) c.econ.sec[s].K *= 0.99;
          const e2 = Events.changeRegime(w, c, to, '革命成功', ['由革命直接造成'], ctx, ev.id);
          if (born) Events.log(w, ctx, { type: 'newregime', title: '新的政治制度誕生：社會民主共和', countries: [c.id], level: 3, parent: e2.id, causes: [`教育 ${nv(c.demo.edu, 60)} > 60`, `貧富差距 ${nv(pol.inequality, 55)} > 55`, '民主參與與再分配要求結合，形成既有制度表中沒有的型態'] });
          Events.changeLeader(w, c, '革命後新政權成立', ctx, e2.id);
          return ['革命成功', '舊政權被推翻'];
        }
        pol.conflict -= 10; pol.stability += 3; pol.legitimacy -= 8; pol.revolutionPressure = 0;
        U().cause(c, 'legitimacy', '鎮壓革命', -8);
        return ['革命失敗，遭到鎮壓', '社會衝突 −10', '合法性 −8'];
      }
    },
    {
      id: 'coup', type: 'conditional', name: '軍事政變', cooldown: 48,
      check: (w, c) => cond([[w.rules.states !== false, '存在國家軍隊'], [c.pol.armyLoyalty < 35, `軍隊忠誠 ${nv(c.pol.armyLoyalty, 35)} < 35`], [c.pol.stability < 45, `穩定度 ${nv(c.pol.stability, 45)} < 45`]]),
      prob: (w) => w.params.events.coupBase,
      apply(w, c, ctx, ev) {
        let to = 'authoritarian';
        const born = c.goal === 'expand' && c.pol.exhaustion < 30 && !U().regime(w, 'militarist');
        if (c.goal === 'expand' && c.pol.exhaustion < 30) to = WS.State.ensureRegime(w, 'militarist', { name: '軍國主義', family: 'autocracy', elections: false, repression: true, emergent: true });
        c.pol.armyLoyalty = 70; c.pol.legitimacy = 40; c.pol.stability += 5;
        const e2 = Events.changeRegime(w, c, to, '軍事政變', ['軍方接管政府'], ctx, ev.id);
        Events.changeLeader(w, c, '軍方推舉新領導人', ctx, e2.id);
        if (to === 'militarist') shiftMil(c);
        if (born) Events.log(w, ctx, { type: 'newregime', title: '新的政治制度誕生：軍國主義', countries: [c.id], level: 3, parent: e2.id, causes: ['以擴張為國家目標', '軍方發動政變並掌握國家', '軍事目標凌駕其他政策，形成新的制度型態'] });
        return ['軍方掌權'];
      }
    },
    {
      id: 'warlordism', type: 'conditional', name: '地方割據', cooldown: 60,
      check: (w, c) => cond([[['republic', 'authoritarian', 'constitutional', 'socialdemocracy'].includes(c.regime), '中央政府存在但脆弱'], [c.pol.stability < 35, `穩定度 ${nv(c.pol.stability, 35)} < 35`], [c.pol.localPower > 62, `地方勢力 ${nv(c.pol.localPower, 62)} > 62`], [c.pol.admin < 40, `行政效率 ${nv(c.pol.admin, 40)} < 40`]]),
      prob: 0.03,
      apply(w, c, ctx, ev) {
        c.pol.admin -= 8; c.pol.localPower = Math.min(100, c.pol.localPower + 10);
        Events.changeRegime(w, c, 'warlord', '地方勢力割據', ['中央無法控制地方軍事與財政'], ctx, ev.id);
        return ['中央權威瓦解', '行政效率 −8', '地方勢力 +10'];
      }
    },
    {
      id: 'reunification', type: 'conditional', name: '國家重新統一', cooldown: 24,
      check: (w, c) => cond([[c.regime === 'warlord', '目前處於割據'], [c.pol.stability > 42, `穩定度 ${nv(c.pol.stability, 42)} > 42`], [c.pol.localPower < 62, `地方勢力 ${nv(c.pol.localPower, 62)} < 62`]]),
      prob: 0.04,
      apply(w, c, ctx, ev) {
        c.pol.legitimacy += 15; c.pol.localPower -= 10;
        const e2 = Events.changeRegime(w, c, 'authoritarian', '中央政府重新統一全國', ['某一勢力取得優勢並收編地方'], ctx, ev.id);
        Events.changeLeader(w, c, '統一者成為國家領導人', ctx, e2.id);
        return ['合法性 +15', '地方勢力 −10'];
      }
    },
    {
      id: 'democratization', type: 'conditional', name: '民主化', cooldown: 60,
      check: (w, c) => cond([[['authoritarian', 'militarist', 'constitutional'].includes(c.regime), '非民主制度'], [c.demo.edu > 60, `教育 ${nv(c.demo.edu, 60)} > 60`], [c.pol.support < 45, `民眾支持 ${nv(c.pol.support, 45)} < 45`], [c.pol.conflict > 40, `社會衝突 ${nv(c.pol.conflict, 40)} > 40`]]),
      prob: 0.006,
      apply(w, c, ctx, ev) {
        c.pol.legitimacy = Math.max(c.pol.legitimacy, 55); c.pol.conflict -= 10;
        const e2 = Events.changeRegime(w, c, 'republic', '民主化轉型', ['受過教育的民眾要求政治參與'], ctx, ev.id);
        Events.changeLeader(w, c, '首次自由選舉', ctx, e2.id);
        return ['社會衝突 −10'];
      }
    },
    {
      id: 'secession', type: 'conditional', name: '分裂獨立', cooldown: 36,
      check: (w, c) => cond([[w.rules.states !== false, '存在國家'], [c.regions.length >= 3, `擁有 ${c.regions.length} 個地區`], [c.pol.localPower > 68 || (c.flags.atWar && c.pol.exhaustion > 60), `地方勢力 ${nv(c.pol.localPower, 68)} > 68 或戰爭耗竭`], [c.pol.stability < 30, `穩定度 ${nv(c.pol.stability, 30)} < 30`]]),
      prob: (w, c) => w.params.events.secessionBase * (1 + Math.max(0, c.pol.localPower - 68) / 8),
      apply(w, c, ctx, ev) {
        const cand = c.regions.filter((r) => !w.regions[r].capital);
        const reg = cand[Math.floor(ctx.rng.next() * cand.length)];
        const rn = w.regions[reg].name;
        const nc = WS.State.splitCountry(w, c.id, [reg], {
          name: rn + (c.regime === 'warlord' ? '自治政府' : '共和國'),
          regime: c.regime === 'warlord' ? 'warlord' : 'authoritarian',
          color: '#' + (0x404040 + Math.floor(ctx.rng.next() * 0xbfbfbf)).toString(16).padStart(6, '0'),
          dLat: (ctx.rng.next() - 0.5) * 14, dLon: (ctx.rng.next() - 0.5) * 18
        });
        ev.countries.push(nc.id);
        Events.log(w, ctx, {
          type: 'newcountry', title: `新國家成立：${nc.name}`, countries: [nc.id, c.id], level: 3, parent: ev.id, major: c.id === w.focus,
          text: `「${rn}」脫離${c.name}，成為獨立政治實體。`, causes: ['地方勢力長期坐大', '中央政府無力控制'],
          effects: [`約 ${U().fmtPop(U().popTotal(nc))}人移轉至新國家`]
        });
        return [`${rn}脫離${c.name}`];
      }
    },
    {
      id: 'famine', type: 'conditional', name: '饑荒', cooldown: 24,
      check: (w, c) => cond([[c.res.shortage > 0.25, `糧食短缺程度 ${(c.res.shortage * 100).toFixed(0)}%`]]),
      prob: 1,
      apply(w, c) { c.pol.support -= 8; return ['民眾支持 −8', '死亡率上升（已計入人口系統）']; }
    },
    {
      id: 'debt_crisis', type: 'conditional', name: '債務危機', cooldown: 60,
      check: (w, c) => {
        const ec = w.params.economy, stress = (c.flags.debtStress || 0) >= (ec.debtStressMonths || Infinity);
        return cond([[w.rules.currency !== false, '存在貨幣與國債'], [c.fiscal.debt / c.econ.gdp > 1.5 || stress,
          stress ? `利息連續 ${c.flags.debtStress} 個月超過稅收的 ${Math.round(ec.debtStressShare * 100)}%（每年利息 ${U().fmtGdp(c.fiscal.interest)}、稅收 ${U().fmtGdp(c.fiscal.revenue)}），政府幾乎沒有錢做其他事` : `國債／GDP ${(c.fiscal.debt / c.econ.gdp * 100).toFixed(0)}% > 150%`]]);
      },
      prob: 0.05,
      apply(w, c) {
        c.flags.debtStress = 0;
        // 四測（play1 中國 1924–1930 年仍付不起利息）：只減半時利息仍超過稅收，又要等 5 年冷卻 →
        // 違約重整至少減到利息不超過稅收的一半（利息與國債成正比）
        const share = c.fiscal.interest > 0 ? (c.fiscal.revenue * 0.5) / c.fiscal.interest : 1;
        const cut = c.fiscal.debt * Math.max(0.5, Math.min(0.9, 1 - share)); c.fiscal.debt -= cut; U().cause(c, 'debt', '債務違約重整', -cut);
        c.pol.stability -= 10; c.pol.legitimacy -= 5; c.econ.openness = Math.max(0.1, c.econ.openness - 0.1);
        U().cause(c, 'stability', '債務危機', -10); U().cause(c, 'legitimacy', '債務違約，政府威信受損', -5);
        return [`國債減少 ${Math.round(cut / (c.fiscal.debt + cut) * 100)}%（違約重整）`, '穩定度 −10', '政府合法性 −5', '貿易開放度下降', '利息負擔變輕，政府重新有錢投入教育、科研與軍隊'];
      }
    },
    {
      id: 'protest', type: 'conditional', name: '大規模示威', cooldown: 12,
      check: (w, c) => cond([[c.pol.support < 30, `民眾支持 ${nv(c.pol.support, 30)} < 30`], [c.pol.conflict > 45, `社會衝突 ${nv(c.pol.conflict, 45)} > 45`]]),
      prob: 0.04,
      apply(w, c, ctx, ev) {
        c.pol.stability -= 4; c.pol.conflict += 3; U().cause(c, 'stability', '大規模示威', -4);
        // 四測：俄國革命那個月李沃夫剛上台，同月的示威又讓他下台 → 這個月才上台的領導人不會被示威逼下台
        if (U().regime(w, c.regime).elections && c.leader.since !== w.tick && ctx.rng.chance(0.5)) Events.changeLeader(w, c, '示威迫使政府下台', ctx, ev.id);
        return ['穩定度 −4', '社會衝突 +3'];
      }
    },
    // ===== 國際危機（第九輪試玩：塞拉耶佛事件被跳過後，世界就再也沒有戰爭）=====
    // 有擴張野心或軍事優勢的國家，會和鄰近的對手發生邊界、殖民地、勢力範圍的危機。危機只留下「歷史記憶」讓關係惡化，
    // 盟國也會跟著選邊；要不要開戰仍由各國 AI 依關係與軍力自己判斷（政策「發動戰爭」），不強制、不照史實年份。
    {
      id: 'crisis', type: 'conditional', name: '國際危機', cooldown: 24, ownRng: true,
      target(w, c) { return Events.crisisTarget(w, c); },
      check: (w, c) => {
        const t = Events.crisisTarget(w, c);
        const T = t && w.countries[t.id];
        return cond([
          [w.rules.war !== false && w.rules.states !== false, '世界允許國家間的衝突'],
          [!c.overlord, '有自主的外交（不是殖民地或保護國）'],
          [!c.flags.atWar, '目前沒有在打仗'],
          [!!t, t ? `鄰近的對手：${T.name}（關係 ${t.r.rel.toFixed(0)}，首都相距約 ${(Math.round(WS.Diplomacy.distance(c, T) / 100) * 100).toLocaleString('en-US')} 公里）` : '附近沒有關係緊張的對手'],
          [!!t && (c.goal === 'expand' || c.mil.power > T.mil.power * EP(w, 'crisisPowerRatio')), t ? (c.goal === 'expand' ? '國家目標是擴張' : `軍事能力是對方的 ${(c.mil.power / Math.max(1e-6, T.mil.power)).toFixed(1)} 倍`) : '有擴張野心或軍事優勢']
        ]);
      },
      prob: (w, c) => {
        const t = Events.crisisTarget(w, c);
        if (!t) return 0;
        return EP(w, 'crisisBase') * Math.min(2, 1 + Math.max(0, -t.r.rel - 10) / 30) * (0.5 + c.leader.aggr) * (0.5 + t.near);
      },
      apply(w, c, ctx, ev) {
        const t = Events.crisisTarget(w, c), T = w.countries[t.id];
        // 關係已經很差時，新的危機加深的敵意較少（避免危機一再疊加，敵意無限擴大）
        const fl = EP(w, 'crisisFloor'), room = U().clamp((t.r.rel - fl) / (EP(w, 'crisisRelation') - fl), 0.2, 1);
        const m = Math.round(EP(w, 'crisisMemory') * room), side = Math.round(EP(w, 'crisisAllyMemory') * room);
        WS.Diplomacy.remember(w, c.id, T.id, -m, `${c.name}與${T.name}的國際危機`);
        // 危機是突發的衝擊：關係當下就惡化一部分（其餘經由歷史記憶慢慢反映，params.events.crisisShock）
        const shock = Math.round(m * (EP(w, 'crisisShock') || 0));
        if (shock) { t.r.rel = U().clamp(t.r.rel - shock, -100, 100); }
        // 危機未解的這段期間，挑起危機的一方考慮開戰時門檻放寬（見政策「發動戰爭」）；仍由國家 AI 依軍力與評分決定
        c.flags.crisisWith = { id: T.id, until: w.tick + w.params.agents.crisisWarMonths, y: w.year, m: w.month };
        ev.title = `${c.name}與${T.name}爆發國際危機`;
        ev.countries = [c.id, T.id];
        const out = [`${c.name}與${T.name}的關係惡化（當下 −${shock}，並留下 −${m} 的歷史記憶，每年淡化 ${Math.round((1 - w.params.diplomacy.memoryDecay) * 100)}%）`];
        const allies = [];
        for (const x of U().ids(w)) {
          if (x === c.id || x === T.id) continue;
          if (!side) break;
          if (U().relation(w, x, T.id).alliance && !U().relation(w, x, c.id).alliance) { WS.Diplomacy.remember(w, x, c.id, -side, `支持盟國${T.name}`); allies.push(w.countries[x].name); }
          else if (U().relation(w, x, c.id).alliance && !U().relation(w, x, T.id).alliance) { WS.Diplomacy.remember(w, x, T.id, -side, `支持盟國${c.name}`); allies.push(w.countries[x].name); }
        }
        if (allies.length) out.push(`盟國跟著選邊：${allies.slice(0, 4).join('、')}${allies.length > 4 ? ` 等 ${allies.length} 國` : ''}`);
        c.pol.support = U().clamp(c.pol.support + 2, 0, 100); U().cause(c, 'support', '國際危機中的民族情緒', 2);
        out.push(`之後 ${Math.round(w.params.agents.crisisWarMonths / 12)} 年內，${c.name}考慮對${T.name}開戰的門檻較低；會不會演變成戰爭，仍由各國依關係與軍力自行判斷（不強制）`);
        return out;
      }
    },
    // ===== 金融恐慌（第九輪試玩：1929 年前後的經濟大恐慌完全沒有對應）=====
    // 市場經濟連續幾年景氣過熱（GDP 年成長超過門檻）後，可能發生金融恐慌：資本毀損、投資信心崩落幾年；
    // 經濟規模越大，越會經由貿易蔓延到往來密切的國家。不照史實年份，什麼時候、在哪裡發生由模擬決定。
    {
      id: 'panic', type: 'conditional', name: '金融恐慌', cooldown: 96, ownRng: true,
      check: (w, c) => cond([
        [w.rules.currency !== false, '存在貨幣與金融市場'],
        [!WS.Economy.isPlanned(c, w), '市場經濟（計畫經濟沒有股市與民間信用）'],
        [(c.econ.market ?? 0.6) >= EP(w, 'panicMinMarket'), `市場化程度 ${((c.econ.market ?? 0.6) * 100).toFixed(0)}%`],
        [(c.econ.boomYears || 0) >= EP(w, 'panicMinBoom'), `景氣連續 ${c.econ.boomYears || 0} 年過熱（GDP 年成長超過 ${(EP(w, 'panicBoomGrowth') * 100).toFixed(0)}%）`],
        [!(w.lastPanicTick != null && w.tick - w.lastPanicTick < EP(w, 'panicWorldGap')), `世界上最近 ${Math.round(EP(w, 'panicWorldGap') / 12)} 年沒有發生金融恐慌（剛經歷恐慌後各地信用緊縮，不容易再次過熱）`]
      ]),
      prob: (w, c) => EP(w, 'panicBase') * (1 + ((c.econ.boomYears || 0) - EP(w, 'panicMinBoom'))) * (0.5 + c.econ.openness),
      apply(w, c, ctx, ev) { return Events.panic(w, c, ctx, ev); }
    }
  ];

  // 國際危機的對象：鄰近、關係緊張、沒有同盟、沒有在打仗、不是同一個帝國（宗主國與屬地）
  Events.crisisTarget = function (w, c) {
    const near0 = EP(w, 'crisisNear');
    let best = null;
    for (const id of U().ids(w)) {
      if (id === c.id) continue;
      const T = w.countries[id], r = U().relation(w, c.id, id);
      if (!r || r.war || r.alliance || WS.Diplomacy.sameEmpire(c, T) || (r.truceUntil || 0) > w.tick) continue;
      if (r.rel >= EP(w, 'crisisRelation')) continue;
      const near = WS.Diplomacy.proximity(w, c, T);
      if (near < near0) continue;
      const score = -r.rel + 40 * near;
      if (!best || score > best.score || (score === best.score && id < best.id)) best = { id, r, near, score };
    }
    return best;
  };

  // 金融恐慌：發生國的工業與服務業資本毀損、投資信心崩落；經由貿易蔓延（大經濟體影響大）
  Events.panic = function (w, c, ctx, ev) {
    const u = U(), ids = u.ids(w);
    const worldGdp = ids.reduce((s, id) => s + Math.max(0, w.countries[id].econ.gdp), 0);
    const share = c.econ.gdp / Math.max(1e-6, worldGdp);
    const boom = c.econ.boomYears || 0;
    const shock = Math.min(EP(w, 'panicShockMax'), EP(w, 'panicShock') * (1 + 0.15 * (boom - EP(w, 'panicMinBoom'))));
    const hit = (X, s, why) => {
      for (const k of ['ind', 'serv']) X.econ.sec[k].K *= 1 - s;
      X.flags.capShock = why;
      X.econ.slump = Math.max(X.econ.slump || 0, Math.min(1, s / EP(w, 'panicShock')));
      X.econ.boomYears = 0;
      const ds = Math.round(s * EP(w, 'panicStability') * 10) / 10;
      X.pol.stability = u.clamp(X.pol.stability - ds, 0, 100); u.cause(X, 'stability', why, -ds);
      X.pol.support = u.clamp(X.pol.support - ds, 0, 100); u.cause(X, 'support', why, -ds);
    };
    w.lastPanicTick = w.tick;
    hit(c, shock, '金融恐慌');
    const out = [`工業與服務業資本毀損 ${(shock * 100).toFixed(1)}%`, `投資信心崩落，之後幾年投資減少（每年恢復約 ${Math.round(EP(w, 'panicRecover') * 100)}%）`, '經濟衰退會推高失業'];
    ev.causes.push(`${c.name}經濟占世界 ${(share * 100).toFixed(1)}%：規模越大，越會經由貿易蔓延`);
    const spread = [];
    for (const id of ids) {
      if (id === c.id) continue;
      const X = w.countries[id], r = u.relation(w, c.id, id);
      if (!r || r.war || WS.Economy.isPlanned(X, w)) continue;
      const s = shock * u.clamp((r.trade - EP(w, 'panicTradeFloor')) * EP(w, 'panicContagion'), 0, EP(w, 'panicContagionMax')) * Math.min(1, share * EP(w, 'panicSizeScale'));
      if (s < EP(w, 'panicMinSpread')) continue;
      hit(X, s, `${c.name}金融恐慌蔓延`);
      spread.push([X.name, s, id]);
    }
    spread.sort((a, b) => b[1] - a[1]);
    if (spread.length) {
      out.push(`經由貿易蔓延到 ${spread.length} 國：${spread.slice(0, 5).map(([n, s]) => `${n}（資本 −${(s * 100).toFixed(1)}%）`).join('、')}${spread.length > 5 ? `；其餘 ${spread.length - 5} 國影響較小` : ''}`);
      const big = spread.length >= EP(w, 'panicGlobalCount') && share >= EP(w, 'panicGlobalShare'); // 大經濟體的恐慌、蔓延很廣，才稱為世界經濟危機
      const e2 = Events.log(w, ctx, {
        type: 'conditional', title: big ? `${c.name}金融恐慌演變成世界經濟危機` : `${c.name}金融恐慌蔓延到 ${spread.length} 國`, countries: [c.id].concat(spread.map((x) => x[2])), level: big ? 3 : 2,
        major: spread.some((x) => x[2] === w.focus) && big, parent: ev.id,
        causes: [`${c.name}經濟占世界 ${(share * 100).toFixed(1)}%`, '和它貿易往來越密切的國家，受到的衝擊越大'],
        effects: spread.slice(0, 8).map(([n, s]) => `${n}：工業與服務業資本 −${(s * 100).toFixed(1)}%，投資信心下降`)
      });
      if (e2) e2.panicSpread = true;
    }
    return out;
  };

  // ---- 原子彈（2026-11-25）----
  // 戰時、有足夠科研能力的國家可能推動原子彈計畫（另外撥出的研究，不影響一般科技研究、不用亂數）；
  // 做出來後，對沒有原子彈的敵國可能動用。這是條件事件，不照史實年份或國家強制發生，可用「如果？」阻止。
  // 2026-12 第十一輪試玩：原本挑敵方陣營人口最多的國家（常常是只是盟國的中國）。現在只對敵方的交戰主角（宣戰國或被攻擊國）動用，
  // 對方擁有原子彈或核武時不動用
  const hasBomb = (w, X) => !!(X.atom && X.atom.done) || !!(WS.Future && WS.Future.isNuke(X, w));
  const atomEnemies = (w, c) => {
    const out = [];
    for (const war of w.wars) {
      if (war.ended) continue;
      const x = war.attackers.includes(c.id) ? war.defenders[0] : war.defenders.includes(c.id) ? war.attackers[0] : null;
      if (!x) continue;
      const X = w.countries[x];
      if (X && X.alive && !hasBomb(w, X)) out.push([x, war]);
    }
    return out;
  };
  const atomTargets = (w, c, en) => (en || atomEnemies(w, c)).filter(([x, war]) => war.months >= (w.params.events.atomUseWarMonths || 0) && w.countries[x].mil.power >= c.mil.power * (w.params.events.atomPeerRatio || 0));
  // 一顆原子彈的死亡（百萬人）：摧毀一座城市，依目標國城市化與使用國的核能技術（威力）而定；小國最多人口的 atomDeath
  Events.atomDeaths = function (w, c, T) {
    const p = w.params.events, u = U();
    const yieldMult = 1 + (p.atomYieldGrowth || 0) * u.adopt(c, 'nuclear');
    const city = (p.atomCityDeath != null ? p.atomCityDeath : Infinity) * (0.5 + T.demo.urban) * yieldMult;
    return Math.min(city, u.popTotal(T) * p.atomDeath);
  };
  Events.atomProgram = function (w, c, ctx) {
    const p = w.params.events, u = U();
    if (w.rules.nukes === false || w.rules.war === false || w.rules.states === false) return;
    if (c.atom && c.atom.done) return;
    const war = w.wars.find((x) => !x.ended && (x.attackers.includes(c.id) || x.defenders.includes(c.id)) && x.months >= p.atomMinWarMonths);
    if (!war || c.overlord || c.demo.edu < p.atomMinEdu || !p.atomPrereq.every((t) => u.adopt(c, t) >= 0.3)) return;
    const add = (c.research.points || 0) * p.atomResearchShare / 12;
    if (add <= 0) return;
    c.atom = c.atom || { progress: 0, started: w.year };
    c.atom.progress += add;
    u.cause(c, 'research', '原子彈計畫', add, `戰時另外撥出的研究：${war.name}`);
    if (c.atom.progress >= p.atomCost) {
      c.atom.done = true; c.atom.year = w.year; c.atom.tick = w.tick;
      // 世界上已經有擁核國（未來時代的核武）時，就不是「第一顆」
      const first = !w.atomFirst;
      if (first) w.atomFirst = { by: c.id, year: w.year };
      Events.log(w, ctx, {
        type: 'tech', techId: 'atom', first, crisis: first, title: first ? `${c.name}製造出世界上第一顆原子彈` : `${c.name}也製造出原子彈`, countries: [c.id], level: first ? 3 : 2, major: c.id === w.focus,
        text: '戰爭期間的原子彈計畫完成。之後是否動用，取決於戰局與敵國有沒有原子彈；你可以用神之手「化解核危機」讓這個國家較不願意動用。',
        causes: [`${war.name}已經打了 ${war.months} 個月`, `從 ${c.atom.started} 年開始投入戰時研究，累積 ${c.atom.progress.toFixed(0)}（需要 ${p.atomCost}）`, `教育 ${c.demo.edu.toFixed(0)}、已掌握電氣化與無線電`]
      });
    }
  };
  Events.defs.push({
    id: 'atomicbomb', type: 'conditional', name: '投下原子彈', cooldown: 60,
    check(w, c) {
      const en = atomEnemies(w, c);
      return cond([
        [w.rules.nukes !== false, '世界上可以製造核武'],
        [!!(c.atom && c.atom.done), '已經製造出原子彈'],
        [!(c.atom && c.atom.tick != null) || w.tick - c.atom.tick >= (w.params.events.atomUseDelay || 0), `原子彈造好至少 ${w.params.events.atomUseDelay || 0} 個月`],
        // 2026-12 第十一輪：只在和勢均力敵的對手打了很久的大戰裡才考慮動用（原本連塞爾維亞、丹麥也被投原子彈）
        [atomTargets(w, c, en).length > 0, `和勢均力敵的對手（軍力至少我方的 ${Math.round((w.params.events.atomPeerRatio || 0) * 100)}%）打了 ${w.params.events.atomUseWarMonths || 0} 個月以上`],
        [en.length > 0, en.length ? `敵方的交戰主角沒有原子彈（${en.map(([x]) => w.countries[x].name).slice(0, 3).join('、')}）` : '敵方的交戰主角沒有原子彈']
      ]);
    },
    // 神之手「化解核危機」會降低這個國家動用原子彈的機率
    // 2026-12 自己試玩：有的世界線一百年內投下 13 顆原子彈。第一次動用之後，世界看到後果，各國對動用原子彈更有顧忌（核禁忌，params.events.atomTaboo）
    prob: (w, c) => w.params.events.atomUseChance * (c.divine && c.divine.calm && c.divine.calm.until > w.tick ? c.divine.calm.mult : 1) * ((w.counters.atomUse || 0) > 0 ? (w.params.events.atomTaboo ?? 1) : 1),
    apply(w, c, ctx, ev) {
      const p = w.params.events, u = U();
      const firstUse = !(w.counters.atomUse > 0);
      w.counters.atomUse = (w.counters.atomUse || 0) + 1;
      const en = atomTargets(w, c).sort((a, b) => u.popTotal(w.countries[b[0]]) - u.popTotal(w.countries[a[0]]) || (a[0] < b[0] ? -1 : 1));
      const [tid, war] = en[0];
      const T = w.countries[tid];
      const dead = Events.atomDeaths(w, c, T);
      const k = T.pop.c1 + T.pop.c2 + T.pop.c0;
      for (const key of ['c0', 'c1', 'c2']) T.pop[key] = Math.max(0.001, T.pop[key] - dead * T.pop[key] / k);
      u.cause(T, 'population', '死亡', -dead, `原子彈轟炸：${c.name}`);
      war.casualties[tid] = (war.casualties[tid] || 0) + dead;
      const sign = war.attackers.includes(c.id) ? 1 : -1;
      war.score = u.clamp(war.score + sign * p.atomScore, -100, 100);
      T.pol.exhaustion = u.clamp(T.pol.exhaustion + p.atomExhaustion, 0, 100);
      u.cause(T, 'stability', '遭到原子彈轟炸', -8);
      T.pol.stability = u.clamp(T.pol.stability - 8, 0, 100);
      for (const x of u.ids(w)) if (x !== c.id && x !== tid) WS.Diplomacy.remember(w, x, c.id, p.atomRelation, `${c.name}投下原子彈`);
      WS.Diplomacy.remember(w, tid, c.id, p.atomRelation * 2, `${c.name}的原子彈轟炸`);
      ev.title = `${c.name}對${T.name}投下原子彈`;
      ev.countries = [c.id, tid];
      ev.crisis = true;
      ev.atomTarget = tid;
      const pc = dead / Math.max(1e-9, u.popTotal(T) + dead) * 100;
      return [`${T.name}約 ${u.fmtPop(dead)}人死亡（一座城市被摧毀，人口的 ${pc < 0.1 ? pc.toFixed(2) : pc.toFixed(1)}%；威力依${c.name}的核能技術而定）`, `${war.name}戰局往${c.name}一方移動 ${p.atomScore} 分`, `${T.name}戰爭疲憊 +${p.atomExhaustion}、穩定度 −8`, '其他國家對使用國的觀感變差']
        .concat(firstUse && p.atomTaboo != null && p.atomTaboo < 1 ? ['世界第一次看到原子彈的後果：之後各國動用原子彈會更有顧忌'] : []);
    }
  });

  const SUBJECT_SKIP = ['revolution', 'coup', 'warlordism', 'reunification', 'democratization', 'secession'];
  const PREFIX = /^(英屬|法屬|荷屬|美屬|比屬|德屬|葡屬|西屬|義屬|日屬)/;

  // 已經獨立的前殖民地數量（不含和平取得主權的自治領）
  const wave = (w) => U().ids(w).filter((id) => w.countries[id].formerOverlord && w.countries[id].formerKind !== 'dominion').length;

  // ---- 殖民地與自治領獨立（條件事件，不照史實年份強制發生）----
  Events.defs.push({
    id: 'independence', type: 'conditional', name: '獨立', cooldown: 24,
    check(w, c) {
      if (!c.overlord) return cond([[false, '不是殖民地或自治領']]);
      const O = w.countries[c.overlord];
      if (!O || !O.alive) return cond([[true, '宗主國已不存在']]);
      if (c.subjectType === 'dominion') return cond([[w.rules.states !== false, '存在國家'], [c.demo.edu > 70, `教育 ${nv(c.demo.edu, 70)} > 70，自治傳統成熟`], [c.pol.stability > 50, `穩定度 ${nv(c.pol.stability, 50)} > 50`]]);
      const weak = O.pol.exhaustion > 35 || O.pol.stability < 40, p = w.params.events;
      return cond([
        [w.rules.states !== false, '存在國家'],
        [c.pol.legitimacy < 40, `殖民政府合法性 ${nv(c.pol.legitimacy, 40)} < 40`],
        [c.demo.edu > p.independenceNationEdu || c.demo.urban > 0.2, `民族意識形成：教育 ${c.demo.edu.toFixed(0)} > ${p.independenceNationEdu} 或都市化 ${(c.demo.urban * 100).toFixed(0)}% > 20%`],
        [weak || c.demo.edu > p.independenceMovementEdu, `宗主國${O.name}力量衰退（戰爭耗竭 ${nv(O.pol.exhaustion, 35)} > 35 或穩定度 ${nv(O.pol.stability, 40)} < 40）或民族運動壯大（教育 > ${p.independenceMovementEdu}）`]
      ].concat(wave(w) ? [[true, `民族自決風潮：已有 ${wave(w)} 個前殖民地獨立`]] : []));
    },
    prob(w, c) {
      const O = w.countries[c.overlord], p = w.params.events;
      if (!O || !O.alive) return 1;
      if (c.subjectType === 'dominion') return p.independenceDominion;
      const waveMult = Math.min(p.independenceWaveMax, 1 + p.independenceWave * wave(w));
      return p.independenceBase * (1 + Math.max(0, c.demo.edu - p.independenceNationEdu) / p.independenceEduScale) * waveMult;
    },
    apply(w, c, ctx, ev) {
      const u = U(), oid = c.overlord, O = w.countries[oid];
      const kind = c.subjectType;
      const oldName = c.name;
      c.overlord = null; c.subjectType = null; c.formerOverlord = oid; c.formerKind = kind; c.independence = w.year;
      if (c.independentName) c.name = c.independentName;
      else c.name = c.name.replace(PREFIX, '');
      c.pol.legitimacy = u.clamp(c.pol.legitimacy + 25, 0, 100); u.cause(c, 'legitimacy', '獨立建國', 25);
      c.pol.support = u.clamp(c.pol.support + 10, 0, 100); u.cause(c, 'support', '獨立建國', 10);
      const r = u.relation(w, c.id, oid);
      const out = [`${oldName}脫離${O ? O.name : '宗主國'}獨立`, '合法性 +25', '民眾支持 +10', '獨立前就算一個政治實體，所以世界的國家總數不變'];
      if (kind === 'dominion') { r.base = 40; r.baseWhy = '和平取得完全主權的前母國'; out.push('與前母國維持友好'); }
      else {
        r.base = -10; r.baseWhy = '前殖民宗主國'; WS.Diplomacy.remember(w, c.id, oid, -20, '殖民統治結束');
        if (O && O.alive) { O.pol.legitimacy = u.clamp(O.pol.legitimacy - 3, 0, 100); u.cause(O, 'legitimacy', '失去殖民地', -3, c.name); out.push(`${O.name}合法性 −3`); }
      }
      Events.log(w, ctx, {
        type: 'newcountry', title: `新國家獨立：${c.name}`, countries: [c.id, oid], level: 3, parent: ev.id, major: c.id === w.focus || oid === w.focus,
        text: kind === 'dominion' ? `${oldName}和平取得完全主權，外交與國防自主。` : `${oldName}結束${O ? O.name : '宗主國'}的統治，成為獨立國家「${c.name}」。`,
        causes: ev.causes.slice(), effects: []
      });
      if (c.regime === 'colonial') {
        const to = c.demo.edu > 40 && c.pol.stability > 40 ? 'republic' : 'authoritarian';
        const e2 = Events.changeRegime(w, c, to, '殖民統治結束', ['獨立後建立本土政府'], ctx, ev.id);
        Events.changeLeader(w, c, '獨立運動領袖成為首任領導人', ctx, e2.id);
      } else c.regimeLabel = c.name + '（' + u.regime(w, c.regime).name + '）';
      return out;
    }
  });

  function shiftMil(c) { c.fiscal.budget.military += 0.1; U().normalize(c.fiscal.budget); }

  Events.step = function (w, ids, ctx) {
    const u = U();
    for (const id of ids) {
      const c = w.countries[id];
      if (!c.alive) continue;
      c.cool = c.cool || {};
      Events.atomProgram(w, c, ctx);
      // 到期的制度改革
      for (const p of c.pending.slice()) {
        if (p.due > w.tick) continue;
        c.pending.splice(c.pending.indexOf(p), 1);
        if (p.type === 'reform' && u.regime(w, p.to)) {
          // 「如果？」：這次改革沒有完成（只在平行世界；之後要不要再推動改革，仍由國家 AI 判斷）
          const ov = WS.WhatIf ? WS.WhatIf.take(w, (o) => o.kind === 'reform' && o.country === id) : null;
          if (ov) {
            const ev = WS.WhatIf.logDivergence(w, ctx, ov, [id], [`原世界線中：半年前推動的政治改革生效，改為${u.regime(w, p.to).name}`]);
            ev.effects = [`${c.name}維持${u.regime(w, c.regime).name}`, '之後是否再推動改革，仍由國家依自身情況決定'];
            continue;
          }
          const e = Events.changeRegime(w, c, p.to, '政治改革完成', ['半年前推動的政治改革生效'], ctx, undefined, { reformTo: p.to });
          if (u.regime(w, p.to).elections) Events.changeLeader(w, c, '改革後組成新政府', ctx, e.id);
        }
      }
      for (const def of Events.defs) {
        if (def.type === 'historical') {
          if (def.country !== id || ![].concat(def.scenario).includes(w.scenario) || w.year !== def.date[0] || w.month !== def.date[1]) continue;
          const chk = def.check(w, c);
          const ov = WS.WhatIf ? WS.WhatIf.take(w, (o) => o.kind === 'event' && o.defId === def.id && o.country === id) : null;
          if (ov && ov.action === 'block') {
            const ev = WS.WhatIf.logDivergence(w, ctx, ov, [id], ['原世界線中的條件：'].concat(chk.reasons));
            ev.effects = [`「${def.name}」在這條世界線沒有發生`];
            continue;
          }
          const forced = ov && ov.action === 'force';
          if (forced || (chk.ok && ctx.rng.chance(def.prob))) {
            if (forced) WS.WhatIf.logDivergence(w, ctx, ov, [id], ['原世界線中的條件：'].concat(chk.reasons));
            const ev = Events.log(w, ctx, { type: 'historical', defId: def.id, title: def.name, countries: [id], level: 3, major: id === w.focus || def.id === 'sarajevo', causes: chk.reasons.concat(forced ? ['平行世界設定：玩家強制讓這件事發生（之後的影響仍由引擎計算）'] : []), trigger: forced ? '玩家的「如果」設定強制發生' : '歷史時點到達且條件成立', parent: forced ? ov.eventId : undefined });
            ev.effects = def.apply(w, c, ctx, ev) || [];
          } else {
            // 「沒有發生」的原因只寫真正讓它沒發生的條件（✘）；成立的條件（✔）只是當時的背景，放在說明裡
            // （三測：原因欄列出一排 ✔，看起來像是因為條件成立才沒有發生，因果反了）
            const fail = chk.reasons.filter((x) => x.startsWith('✘'));
            const held = chk.reasons.filter((x) => !x.startsWith('✘'));
            Events.log(w, ctx, {
              type: 'historical-missed', defId: def.id, title: `歷史事件「${def.name}」沒有發生`, countries: [id], level: 2,
              causes: chk.ok ? [`條件都成立，但這個月沒有觸發（觸發機率 ${Math.round(def.prob * 100)}%）`] : fail,
              text: held.length ? (chk.ok ? '當時成立的條件：' : '其他已經成立的條件：') + held.map((x) => x.replace(/^✔ /, '')).join('；') : undefined,
              trigger: chk.ok ? '條件成立但機率未觸發' : '前置條件改變'
            });
          }
          continue;
        }
        // 殖民地、自治領、保護國的政權由宗主國掌握：政變、革命、割據等改由「獨立」事件處理
        if (c.overlord && SUBJECT_SKIP.includes(def.id)) continue;
        if ((c.cool[def.id] || -1e9) > w.tick) continue;
        const chk = def.check(w, c);
        if (!chk.ok) continue;
        const p = typeof def.prob === 'function' ? def.prob(w, c) : def.prob;
        // 後來加入的事件（國際危機、金融恐慌）用獨立的種子雜湊判定，不打亂原本亂數的順序（可重現，不用 Math.random）
        if (def.ownRng ? !(((WS.hashSeed(String(w.seed) + '|' + def.id + '|' + id + '|' + w.tick) >>> 0) / 4294967296) < p) : !ctx.rng.chance(p)) continue;
        c.cool[def.id] = w.tick + (def.cooldown || 12);
        const ov = WS.WhatIf ? WS.WhatIf.take(w, (o) => o.kind === 'event' && o.defId === def.id && o.country === id) : null;
        if (ov && ov.action === 'block') {
          const ev = WS.WhatIf.logDivergence(w, ctx, ov, [id], ['原世界線中的條件：'].concat(chk.reasons));
          ev.effects = [`${c.name}的${def.name}沒有發生`, `同類事件 ${def.cooldown || 12} 個月內不會再觸發，之後仍依條件判斷`];
          continue;
        }
        if (ov) WS.WhatIf.logDivergence(w, ctx, ov, [id], [`原世界線中的條件：本月觸發機率 ${(p * 100).toFixed(1)}%`]);
        const ev = Events.log(w, ctx, {
          type: 'conditional', defId: def.id, title: `${c.name}：${def.name}`, countries: [id], level: ['famine', 'protest', 'crisis'].includes(def.id) ? 2 : 3, // 第十輪：國際危機很常見，演變成戰爭才是大事
          major: id === w.focus, causes: chk.reasons, trigger: `條件成立，本月觸發機率 ${(p * 100).toFixed(1)}%`, parent: ov ? ov.eventId : undefined
        });
        ctx.forced = ov ? ov.action : null;
        ev.effects = (def.apply(w, c, ctx, ev) || []).concat(ev.effects || []);
        ctx.forced = null;
        for (const k of ['stability', 'legitimacy', 'support', 'conflict', 'corruption', 'localPower', 'admin', 'armyLoyalty']) c.pol[k] = u.clamp(c.pol[k], 0, 100);
      }

      // 選舉與政府輪替
      const R = u.regime(w, c.regime);
      if (R.elections && w.tick - (c.leader.termStart ?? c.leader.since) >= w.params.events.electionInterval) {
        const tenure = w.tick - c.leader.since;
        const lose = u.clamp(0.5 - (c.pol.support - 50) / 50, 0.15, 0.85);
        if (tenure >= w.params.events.electionInterval * 2) Events.changeLeader(w, c, `任期屆滿（已執政 ${Math.round(tenure / 12)} 年），政權交接`, ctx);
        else if (ctx.rng.chance(lose)) Events.changeLeader(w, c, `選舉落敗：民眾支持 ${c.pol.support.toFixed(0)}，落敗機率 ${(lose * 100).toFixed(0)}%`, ctx);
        else c.leader.termStart = w.tick;
      }
      // 領導人過世（依壽命）：君主由繼承人即位，其他制度依名單或產生新的領導人
      if (Events.leaderDies(w, c)) {
        const L = c.leader, age = L.died - L.born;
        const how = L.lifeSrc === 'real' ? '生卒年依史實' : L.lifeSrc === 'natural' ? '史實死於暗殺或處決；模擬裡沒有照史實被殺，改用一般壽命' : '虛構人物，壽命由模擬設定';
        const why = `${L.name}過世（享年 ${age} 歲；${how}）`;
        if (c.regime === 'monarchy') {
          c.pol.legitimacy = u.clamp(c.pol.legitimacy - 3, 0, 100);
          Events.changeLeader(w, c, why + '，由繼承人即位', ctx, null, { name: Events.fictionalName(w, c), fictional: true, comp: 0.3 + ctx.rng.next() * 0.4, aggr: 0.3 + ctx.rng.next() * 0.4, reform: 0.2 + ctx.rng.next() * 0.5 });
        } else Events.changeLeader(w, c, why, ctx);
      } else if (c.regime !== 'monarchy' && c.regime !== 'colonial' && Events.retires(w, c)) {
        // 年事已高的領導人退休（第九輪：徐世昌 82 歲仍在任）；君主在位到過世，殖民地總督依任期改派
        const L = c.leader;
        Events.changeLeader(w, c, `${L.name}年事已高（${w.year - L.born} 歲），退休交出權力`, ctx);
      } else if (c.regime === 'colonial' && c.overlord && w.tick - c.leader.since >= EP(w, 'governorTerm')) {
        // 殖民地總督任期屆滿，由宗主國改派
        Events.changeLeader(w, c, `總督任期屆滿（${Math.round((w.tick - c.leader.since) / 12)} 年），由${w.countries[c.overlord] ? w.countries[c.overlord].name : '宗主國'}改派`, ctx);
      }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
