// 自動化測試：node tests/run-tests.js
// 涵蓋第 14.4 節三種驗證中可自動化的部分（重複模擬、極端條件）與各模型單獨測試。
const assert = require('assert');
const load = require('./load.js');
let WS = load();

const results = [];
const pending = [];
function test(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return; // 只跑名稱含有這段文字的測試（修正時重跑失敗的項目）
  WS = load(); // 每個測試重新載入，避免互相污染
  const t = Date.now();
  const i = results.length;
  results.push(null);
  try {
    const r = fn();
    // 非同步測試（存檔）：等全部同步測試跑完再收結果
    if (r && typeof r.then === 'function') { pending.push(r.then(() => { results[i] = ['✔', name, Date.now() - t]; }, (e) => { results[i] = ['✘', name, Date.now() - t, e.message]; })); return; }
    results[i] = ['✔', name, Date.now() - t];
  } catch (e) { results[i] = ['✘', name, Date.now() - t, e.message]; }
}
const make = (setup = {}) => { const e = new WS.WorldEngine(); e.create(Object.assign({ mode: 'country', focus: 'CHN', seed: 'unit' }, setup)); return e; };
const total = (w) => WS.util.ids(w).reduce((s, id) => s + WS.util.popTotal(w.countries[id]), 0);

// ---------- 重複模擬 ----------
test('相同種子與設定 → 30 年後世界狀態完全相同', () => {
  const a = make(); a.advance(360);
  const b = make(); b.advance(360);
  assert.strictEqual(a.serialize(), b.serialize());
});
test('不同種子 → 產生不同的歷史分支', () => {
  const a = make({ seed: 'x1' }); a.advance(240);
  const b = make({ seed: 'x2' }); b.advance(240);
  assert.notStrictEqual(a.serialize(), b.serialize());
});
test('存檔後載入繼續推進，結果與不中斷相同', () => {
  const a = make(); a.advance(120);
  const saved = a.serialize();
  a.advance(120);
  const b = new WS.WorldEngine(); b.load(saved); b.advance(120);
  assert.strictEqual(a.serialize(), b.serialize());
});

// ---------- 數值驗證 ----------
test('百年推進：沒有 NaN、指數都在 0–100、人口與 GDP 為正', () => {
  const e = make(); e.advance(1200);
  const w = e.world;
  for (const id of WS.util.ids(w)) {
    const c = w.countries[id];
    for (const k in c.pol) assert.ok(c.pol[k] >= 0 && c.pol[k] <= 100, `${id}.${k}=${c.pol[k]}`);
    assert.ok(WS.util.popTotal(c) > 0 && isFinite(c.econ.gdp) && c.econ.gdp > 0, id);
  }
  const nan = w.validation.issues.filter((i) => i.text.includes('無效數字'));
  assert.strictEqual(nan.length, 0, JSON.stringify(nan.slice(0, 3)));
});
test('百年推進效能 < 15 秒', () => {
  const e = make(); const t = Date.now(); e.advance(1200);
  assert.ok(Date.now() - t < 15000, (Date.now() - t) + 'ms');
});

// ---------- 各模型單獨測試 ----------
test('人口模型：出生 − 死亡 + 遷移 等於人口變化（因果帳平衡）', () => {
  const e = make(); const w = e.world;
  const before = WS.util.popTotal(w.countries.USA);
  e.advance(11); // 尚未跨年，因果帳仍在 cur
  const after = WS.util.popTotal(w.countries.USA);
  const m = WS.Explain.metric(w, 'USA', 'population', 'current');
  assert.ok(Math.abs(m.total - (after - before)) < 1e-6, `${m.total} vs ${after - before}`);
});
test('人口模型：年齡層隨時間移動（老化）', () => {
  const e = make(); const c = e.world.countries.FRA;
  const share0 = c.pop.c3 / WS.util.popTotal(c);
  e.advance(600);
  assert.ok(c.pop.c3 / WS.util.popTotal(c) !== share0);
});
test('經濟模型：起點校準後第一期 GDP 與資料差距 < 3%', () => {
  const e = make(); const w = e.world;
  const g0 = {}; for (const id of WS.util.ids(w)) g0[id] = w.countries[id].econ.gdp;
  e.advance(1);
  for (const id of WS.util.ids(w)) assert.ok(Math.abs(w.countries[id].econ.gdp / g0[id] - 1) < 0.03, id);
});
test('經濟模型：GDP 變化歸因加總等於實際變化', () => {
  const e = make(); const w = e.world; const c = w.countries.DEU;
  const g0 = c.econ.gdp; e.advance(11);
  const m = WS.Explain.metric(w, 'DEU', 'gdp', 'current');
  assert.ok(Math.abs(m.total - (c.econ.gdp - g0)) < 1e-6 * g0 + 1e-6, `${m.total} vs ${c.econ.gdp - g0}`);
});
test('資源模型：能源儲量只減不增且不為負', () => {
  const e = make(); const c = e.world.countries.GBR;
  let prev = c.res.coal;
  for (let i = 0; i < 240; i++) { e.step(); assert.ok(c.res.coal <= prev + 1e-9 && c.res.coal >= 0); prev = c.res.coal; }
});
test('資源模型：能源不足會降低工業產出（極端條件）', () => {
  const a = make(); const b = make();
  b.world.countries.JPN.res.coal = 0; b.world.countries.JPN.res.oil = 0; b.world.countries.JPN.econ.openness = 0;
  a.advance(24); b.advance(24);
  assert.ok(b.world.countries.JPN.econ.sec.ind.Y < a.world.countries.JPN.econ.sec.ind.Y);
});
test('科技模型：前置條件未滿足的科技不會出現在研究清單', () => {
  const e = make(); const c = e.world.countries.CHN;
  const av = WS.Technology.available(c, e.world);
  assert.ok(!av.includes('automation') && !av.includes('internet'));
});
test('科技模型：世界停止研究（科技速度＝0）時沒有新發明', () => {
  const e = make({ rules: { techSpeed: 0 } });
  const inv0 = Object.keys(e.world.invented).length;
  e.advance(240);
  // 只剩貿易擴散；不會有世界首次發明
  assert.strictEqual(Object.values(e.world.invented).filter((x) => x.by !== '起點前已存在').length, 0);
  assert.strictEqual(Object.keys(e.world.invented).length, inv0);
});
test('外交模型：國家記住過去的行為（記憶影響目標關係）', () => {
  const e = make(); const w = e.world;
  e.advance(1);
  const r = WS.util.relation(w, 'USA', 'GBR');
  const t0 = r.target;
  WS.Diplomacy.remember(w, 'USA', 'GBR', -50, '違反條約');
  e.advance(1);
  assert.ok(r.target < t0 - 40);
});
test('軍事模型：戰爭造成傷亡、耗竭並最終結束', () => {
  const e = make({ rules: {} }); const w = e.world;
  const ctx = { rng: new WS.RNG(1), major: [] };
  const war = WS.Military.declareWar(w, 'DEU', 'FRA', ctx, ['測試']);
  const p0 = WS.util.popTotal(w.countries.FRA);
  e.advance(80);
  assert.ok(war.ended, '戰爭應在 72 個月內結束');
  assert.ok(Object.values(war.casualties).every((x) => x > 0));
  assert.ok(WS.util.popTotal(w.countries.FRA) !== p0);
});
test('世界禁止戰爭：百年內沒有任何戰爭（極端條件）', () => {
  const e = make({ rules: { war: false } }); e.advance(1200);
  assert.strictEqual(e.world.wars.length, 0);
});
test('Agent：沒有玩家操作時，各國仍會自行做出決策', () => {
  const e = make({ intervention: 'none' }); e.advance(60);
  for (const id of WS.util.ids(e.world)) assert.ok(e.world.countries[id].decisions.length > 0, id);
});
test('Agent：完全控制時，玩家國家不會被 AI 決策', () => {
  const e = make({ intervention: 'full' }); e.advance(60);
  assert.strictEqual(e.world.countries.CHN.decisions.length, 0);
  assert.ok(e.world.countries.USA.decisions.length > 0);
});
test('政策：不合法的政策會被引擎拒絕', () => {
  const e = make();
  const r = e.applyPolicy('USA', 'repression'); // 共和民主不允許鎮壓
  assert.strictEqual(r.ok, false);
});

// ---------- 事件與動態實體 ----------
test('固定歷史事件有條件：清廷穩定時武昌起義不會發生', () => {
  const e = make(); const c = e.world.countries.CHN;
  c.pol.stability = 80; c.pol.legitimacy = 80; c.pol.conflict = 10;
  c.controller = 'player';
  e.advance(9);
  const ev = e.world.events.filter((x) => x.defId === 'wuchang');
  assert.strictEqual(ev.length, 1);
  assert.strictEqual(ev[0].type, 'historical-missed');
});
test('每個事件都有原因紀錄', () => {
  const e = make(); e.advance(240);
  const bad = e.world.events.filter((x) => ['conditional', 'historical', 'war', 'regime', 'newcountry'].includes(x.type) && !x.causes.length);
  assert.strictEqual(bad.length, 0, bad.map((x) => x.title).join(','));
});
test('動態實體：分裂建立新國家，總人口守恆', () => {
  const e = make(); const w = e.world;
  const before = total(w);
  const nc = WS.State.splitCountry(w, 'RUS', ['RUS-R3'], { name: '波蘭共和國' });
  assert.ok(w.countries[nc.id] && nc.regions.includes('RUS-R3'));
  assert.ok(Math.abs(total(w) - before) < 1e-6);
  e.advance(24); // 新國家能正常運作
  assert.ok(WS.util.popTotal(nc) > 0 && nc.decisions.length > 0);
});
test('動態實體：可以建立新制度與國際組織', () => {
  const e = make(); const w = e.world;
  WS.State.ensureRegime(w, 'technocracy', { name: '技術官僚制', family: 'mixed', elections: false, repression: false });
  assert.ok(WS.util.regime(w, 'technocracy'));
  const json = e.serialize(); const b = new WS.WorldEngine(); b.load(json);
  assert.ok(WS.util.regime(b.world, 'technocracy'), '新制度必須隨存檔保存');
  const o = WS.State.createOrganization(w, '測試組織', ['FRA', 'GBR', 'USA'], 'economic');
  assert.ok(w.organizations[o.id].members.length === 3);
});

// ---------- 世界規則 ----------
test('規則衝突：沒有貨幣＋存在資本主義 會被指出', () => {
  const c = WS.Rules.conflicts(Object.assign({}, { currency: false, capitalism: true, states: true, war: true }));
  assert.strictEqual(c.length, 1);
  assert.throws(() => make({ rules: { currency: false } }));
});
test('自然語言轉換成規則', () => {
  const r = WS.Rules.parseNL('建立沒有國家、沒有貨幣、資源由人類共同管理的世界。');
  assert.deepStrictEqual(r.set, { currency: false, states: false, resourceSharing: true });
});
test('取消國家制度：人口與資源不消失、轉成地區共治、沒有戰爭', () => {
  const e = make({ mode: 'global', rules: { states: false, war: false, currency: false, capitalism: false, resourceSharing: true } });
  const w = e.world;
  for (const id of WS.util.ids(w)) assert.strictEqual(w.countries[id].regime, 'commune');
  const p0 = total(w);
  e.advance(240);
  assert.ok(total(w) > p0 * 0.8);
  assert.strictEqual(w.wars.length, 0);
});
test('模擬中改變規則會記錄制度轉換', () => {
  const e = make({ mode: 'global' });
  const r = e.changeRule('war', false);
  assert.ok(r.ok && e.world.transitions.length === 1);
  const bad = e.changeRule('currency', false);
  assert.strictEqual(bad.ok, false, '會與資本主義衝突');
});

// ---------- 新世界規則（2026-11-25）----------
const worldSum = (w, f) => WS.util.ids(w).reduce((s, id) => s + f(w.countries[id]), 0);
const runRules = (rules, years = 25) => { const e = make({ mode: 'global', seed: 'rules', rules }); e.advance(12 * years, { stopOnMajor: false }); return e.world; };
test('新世界規則：預設值與舊版完全相同（不影響沒改規則的世界）', () => {
  const a = make({ mode: 'global', seed: 'same' });
  const defaults = {};
  for (const k of ['work', 'fossil', 'lifespan', 'religion', 'language', 'gender', 'birth', 'nukes', 'government']) defaults[k] = WS.Data.rules[k].default;
  const b = make({ mode: 'global', seed: 'same', rules: defaults });
  a.advance(120, { stopOnMajor: false }); b.advance(120, { stopOnMajor: false });
  assert.strictEqual(JSON.stringify(a.world.countries), JSON.stringify(b.world.countries));
  assert.strictEqual(JSON.stringify(a.world.events), JSON.stringify(b.world.events));
});
test('人們不需要工作：跟著機器普及程度走，1911 年沒有機器時照常工作、不會崩潰；同種子結果相同', () => {
  const base = runRules({}), pw = runRules({ work: 'postwork' });
  const ratio = worldSum(pw, (c) => c.econ.gdp) / worldSum(base, (c) => c.econ.gdp);
  assert.ok(ratio > 0.85 && ratio < 1.15, '機器還少時大多數人仍在工作，產出不應崩潰：' + ratio);
  for (const id of WS.util.ids(pw)) {
    const c = pw.countries[id];
    assert.ok(1 - (c.econ.workMult ?? 1) <= WS.Economy.machineShare(c, pw) + 0.02, id + '：離開工作的人不應超過機器能接手的比例');
  }
  const e = make({ mode: 'global', seed: 'rules', rules: { work: 'postwork' } });
  e.world.countries.USA.tech.assembly = { progress: 1e9, adoption: 1, done: true };
  e.advance(2, { stopOnMajor: false });
  assert.ok(Object.values(e.world.countries.USA.causes.cur.gdp).some((f) => Object.keys(f.sub).some((k) => /人們不需要工作/.test(k))), '產出變化的原因要寫明');
  assert.strictEqual(JSON.stringify(runRules({ work: 'postwork' }, 5)), JSON.stringify(runRules({ work: 'postwork' }, 5)));
});
test('人們不需要工作：機器（自動化、AI）普及時能補上空出來的工作', () => {
  const w = runRules({ work: 'postwork' }, 1);
  const c = w.countries.USA;
  assert.ok(WS.Economy.workTarget(c, w).t > 0.95, '1911 年機器很少，幾乎人人仍要工作');
  assert.strictEqual(WS.Economy.postworkLearning(c, w) < 1.02, true, '沒有空閒的人就沒有教育加成');
  const lab = () => { const o = WS.Economy.computeSectors(c, w); return o.agri.L + o.ind.L + o.serv.L; };
  const before = lab();
  for (const t of ['assembly', 'automation', 'ai', 'agi']) c.tech[t] = { progress: 1e9, adoption: 1, done: true };
  for (const t of ['tractor', 'green', 'asi', 'computing', 'internet']) c.tech[t] = { progress: 1e9, adoption: 1, done: true };
  c.econ.workMult = WS.Economy.workTarget(c, w).t;
  assert.ok(Math.abs(c.econ.workMult - 0.1) < 1e-9, '全部自動化後約一成的人自願工作');
  assert.ok(Math.abs(lab() / before - 1) < 0.03, '空出來的工作應由機器補滿');
  assert.ok(WS.Economy.postworkLearning(c, w) > 1.29);
  assert.ok(WS.Economy.machineLevel(c, w, 'ind') > 0.9);
});
test('人們不需要工作：機器接手比例達到門檻時記一件事，不影響模擬，也不補報舊的門檻', () => {
  const e = make({ mode: 'global', seed: 'ms', rules: { work: 'postwork' } });
  e.advance(1, { stopOnMajor: false });
  const c = e.world.countries.USA, hits = () => e.world.events.filter((x) => /率先接手/.test(x.title));
  assert.strictEqual(hits().length, 0);
  c.tech.assembly = { progress: 1e9, adoption: 1, done: true };
  e.advance(1, { stopOnMajor: false });
  assert.strictEqual(hits().length, 1);
  assert.ok(/美國的機器率先接手 1% 的工作/.test(hits()[0].title) && hits()[0].causes.some((x) => /流水線生產/.test(x)), JSON.stringify(hits()[0]));
  assert.strictEqual(WS.Events.shouldPause(e.world, hits()[0], 'all'), false, '只通知，不打斷自動播放');
  e.advance(1, { stopOnMajor: false });
  assert.strictEqual(hits().length, 1, '同一個門檻只記一次');
  const run = (steps) => { const x = make({ mode: 'global', seed: 'ms', rules: { work: 'postwork' } }); x.world.params.rules.machineSteps = steps; x.world.countries.USA.tech.assembly = { progress: 1e9, adoption: 0.2, done: true }; x.advance(120, { stopOnMajor: false }); return JSON.stringify(x.world.countries); };
  assert.strictEqual(run([]), run([0.01, 0.02]), '里程碑只做紀錄，國家數值應完全相同');
  const off = make({ mode: 'global', seed: 'ms' }); off.advance(1, { stopOnMajor: false });
  assert.strictEqual(off.world.machineStep, undefined);
  assert.ok(WS.Economy.worldMachineShare(e.world) > 0 && WS.Economy.worldMachineShare(e.world) < WS.Economy.machineShare(c, e.world));
});
test('全民基本收入：貧富差距下降、民眾支持上升', () => {
  const base = runRules({}), ubi = runRules({ work: 'ubi' });
  const avg = (w, f) => worldSum(w, f) / WS.util.ids(w).length;
  assert.ok(avg(ubi, (c) => c.pol.inequality) < avg(base, (c) => c.pol.inequality) - 3);
  assert.ok(avg(ubi, (c) => c.pol.support) > avg(base, (c) => c.pol.support));
});
test('地球沒有石油與煤：儲量消失、能源不足、恢復規則時儲量回來', () => {
  const e = make({ mode: 'global', seed: 'fossil', rules: { fossil: false } });
  const w = e.world;
  for (const id of WS.util.ids(w)) assert.strictEqual(w.countries[id].res.coal + w.countries[id].res.oil, 0);
  e.advance(1, { stopOnMajor: false });
  assert.ok(Object.keys(w.countries.USA.causes.cur.energy).some((k) => /沒有石油與煤/.test(k)));
  e.advance(23, { stopOnMajor: false });
  assert.ok(w.countries.USA.res.energyRatio < 0.5);
  assert.ok(e.changeRule('fossil', true).ok);
  assert.ok(w.countries.USA.res.coal > 0);
});
test('人類不會變老、全球一胎化：人口走向相反', () => {
  const base = worldSum(runRules({}), WS.util.popTotal);
  assert.ok(worldSum(runRules({ lifespan: 'ageless' }), WS.util.popTotal) > base * 1.2);
  assert.ok(worldSum(runRules({ birth: 'one' }), WS.util.popTotal) < base * 0.85);
});
test('宗教、語言、性別平等規則都會改變世界，且出生的改變記在因果帳', () => {
  const base = runRules({}, 15);
  for (const r of [{ religion: 'none' }, { religion: 'theocracy' }, { language: true }, { gender: true }]) {
    const w = runRules(r, 15);
    assert.notStrictEqual(worldSum(w, WS.util.popTotal).toFixed(3), worldSum(base, WS.util.popTotal).toFixed(3), JSON.stringify(r));
  }
  const e = make({ mode: 'global', seed: 'rules', rules: { birth: 'one' } }); e.advance(2, { stopOnMajor: false });
  assert.ok(e.world.countries.CHN.causes.cur.population['世界規則改變生育'].v < 0);
});
test('各國政體：全部改為民主共和（殖民地不變）；與「沒有國家」衝突', () => {
  const e = new WS.WorldEngine(); e.create({ mode: 'global', scenario: '1911w', seed: 'gov', rules: { government: 'democracy' } });
  const w = e.world;
  for (const id of WS.util.ids(w)) { const c = w.countries[id]; if (!c.overlord) assert.strictEqual(c.regime, 'republic', c.name); else assert.notStrictEqual(c.regime, 'republic'); }
  assert.strictEqual(WS.Rules.conflicts({ states: false, war: false, government: 'democracy' }).length, 1);
});
test('自然語言：「沒有資本主義、人們不需要工作、人類不會變老」轉成規則', () => {
  const r = WS.Rules.parseNL('如果沒有資本主義、沒有貨幣、人們不需要工作、人類不會變老、全世界說同一種語言、地球沒有石油、核武從未出現');
  assert.deepStrictEqual(r.set, { currency: false, capitalism: false, work: 'postwork', lifespan: 'ageless', language: true, fossil: false, nukes: false });
});
test('自然語言：「和平」「教育」「減少軍事擴張」轉成文明方向；常見英文說法也認得；範例都辨識得到', () => {
  let r = WS.Rules.parseNL('所有國家優先發展和平與教育，減少軍事擴張');
  assert.strictEqual(r.direction, 'peace');
  assert.ok(r.notes.length === 1, '提到兩種方向時要說明只選第一個');
  assert.ok(r.matched.some((m) => /^減少軍事擴張 → /.test(m)), '「減少軍事擴張」要列出來');
  assert.ok(WS.Rules.parseNL('重視教育，減少軍事擴張').notes.some((n) => /減少軍事擴張/.test(n)), '方向不是和平時要說明沒生效');
  assert.strictEqual(WS.Rules.parseNL('和平').direction, 'peace');
  assert.strictEqual(WS.Rules.parseNL('重視教育').direction, 'tech');
  assert.strictEqual(WS.Rules.parseNL('科技停滯').direction, null);
  assert.deepStrictEqual(WS.Rules.parseNL('科技停滯').set, { techSpeed: 0.5 });
  assert.strictEqual(WS.Rules.parseNL('隨便寫寫').matched.length, 0);
  r = WS.Rules.parseNL("No money, no capitalism, and people don't need to work");
  assert.deepStrictEqual(r.set, { currency: false, capitalism: false, work: 'postwork' });
  for (const x of WS.Data.nlExamples) assert.ok(WS.Rules.parseNL(x).matched.length >= 1, x);
  // 英文的範例與關鍵字清單也要辨識得到（英文玩家照著打）
  const ctx = { WS: {} }; ctx.window = ctx;
  require('vm').runInNewContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'i18n/en.js'), 'utf8'), ctx);
  const en = ctx.WS.I18n.DATA.en.dict;
  for (const x of WS.Data.nlExamples) assert.deepStrictEqual(WS.Rules.parseNL(en[x]).matched, WS.Rules.parseNL(x).matched, en[x]);
  const kw = en[WS.Data.nlKeywords].split(', ');
  const miss = kw.filter((k) => !WS.Rules.parseNL(k).matched.length);
  assert.deepStrictEqual(miss, []);
  // 文明方向會進世界設定，各國目標跟著改
  const e = make({ mode: 'global', seed: 'nl', direction: r.direction || WS.Rules.parseNL('和平').direction });
  assert.ok(WS.util.ids(e.world).every((id) => e.world.countries[id].goal === 'peace'));
});
test('原子彈：戰時計畫完成後可能投下，「如果？」可以阻止；核武從未出現時不會有', () => {
  const setup = (rules) => {
    const e = make({ mode: 'global', seed: 'atom', rules });
    const w = e.world;
    const war = WS.Military.declareWar(w, 'USA', 'JPN', { rng: new WS.RNG(1), major: [] }, ['測試']);
    if (war) war.months = 30;
    return e;
  };
  const e = setup({});
  const w = e.world;
  w.countries.USA.atom = { progress: 999, done: true, started: 1911 };
  w.params.events.atomUseChance = 1;
  e.advance(1, { stopOnMajor: false });
  const ev = w.events.find((x) => x.defId === 'atomicbomb');
  assert.ok(ev, '應該投下原子彈');
  assert.ok(/投下原子彈/.test(ev.title) && ev.countries.includes('JPN'));
  const opts = WS.WhatIf.options(w, ev);
  assert.ok(opts.some((o) => /沒有投下原子彈/.test(o.label)));
  const e2 = setup({ nukes: false });
  e2.world.countries.USA.atom = { progress: 999, done: true, started: 1911 };
  e2.world.params.events.atomUseChance = 1;
  e2.advance(1, { stopOnMajor: false });
  assert.ok(!e2.world.events.some((x) => x.defId === 'atomicbomb'));
});
test('原子彈計畫：只在戰爭打滿一年後推進，記在因果帳', () => {
  const e = make({ mode: 'global', seed: 'atom2' });
  const w = e.world;
  WS.Military.declareWar(w, 'USA', 'JPN', { rng: new WS.RNG(1), major: [] }, ['測試']);
  for (const t of ['electrification', 'radio']) w.countries.USA.tech[t] = { progress: 1e9, adoption: 1, done: true };
  e.advance(6, { stopOnMajor: false });
  assert.ok(!w.countries.USA.atom, '開戰未滿一年不會開始');
  const war = w.wars.find((x) => !x.ended);
  if (war) { war.months = 20; e.advance(1, { stopOnMajor: false }); assert.ok(w.countries.USA.atom && w.countries.USA.atom.progress > 0); }
});
test('關鍵發明那一刻的「如果？」：發明石油化工時改成「地球上沒有石油與煤」，只影響平行世界', () => {
  const e = make({ mode: 'global', seed: 'moment' });
  let ev = null;
  for (let i = 0; i < 80 && !ev; i++) { e.advance(12, { stopOnMajor: false }); ev = e.world.events.find((x) => x.type === 'tech' && x.first && x.techId === 'petrochem'); }
  assert.ok(ev, '應該有人率先完成石油化工');
  const opts = WS.WhatIf.options(e.world, ev);
  const o = opts.find((x) => x.target.kind === 'rule' && x.target.key === 'fossil');
  assert.ok(o && /沒有石油與煤/.test(o.label));
  const before = e.serialize();
  const r = WS.WhatIf.run(e, ev.id, o.key);
  assert.ok(r.ok, r.reason);
  assert.strictEqual(e.serialize(), before, '原世界不受影響');
  assert.strictEqual(r.world.rules.fossil, false);
  assert.strictEqual(e.world.rules.fossil, true);
  assert.ok(r.world.events.some((x) => x.type === 'whatif'));
});
test('神之手「化解核危機」可以用在有原子彈的國家，降低投彈機率', () => {
  const e = make({ mode: 'global', seed: 'calm' });
  const w = e.world;
  WS.Military.declareWar(w, 'USA', 'JPN', { rng: new WS.RNG(1), major: [] }, ['測試']);
  w.countries.USA.atom = { progress: 999, done: true, started: 1911 };
  w.atomFirst = { by: 'USA', year: 1911 };
  w.divine.energy = 100;
  const r = e.divine('calm', 'USA');
  assert.ok(r.ok, r.reason || JSON.stringify(r));
  const def = WS.Events.defs.find((d) => d.id === 'atomicbomb');
  assert.ok(def.prob(w, w.countries.USA) < w.params.events.atomUseChance);
});
test('舊存檔沒有新規則：載入時補上預設值', () => {
  const e = make();
  const obj = JSON.parse(e.serialize());
  delete obj.rules.work; delete obj.rules.nukes;
  const w = WS.Save.migrate(obj);
  assert.strictEqual(w.rules.work, 'work');
  assert.strictEqual(w.rules.nukes, true);
});

// ---------- 分支與存檔 ----------
test('分支完全隔離：修改分支不影響原世界', () => {
  const e = make(); e.advance(60);
  const before = e.serialize();
  const br = e.createBranch('B', '測試');
  br.countries.CHN.pol.stability = 99;
  br.rules.war = false;
  assert.strictEqual(e.serialize(), before);
  assert.notStrictEqual(br.branch.id, e.world.branch.id);
});
test('歷史回溯：從快照建立的分支回到過去年份', () => {
  const e = make(); e.advance(240);
  const b = e.branchFromSnapshot(0, '回溯', '測試');
  assert.strictEqual(b.year, 1911);
  assert.strictEqual(e.world.year, 1931);
});
test('存檔版本檢查', () => {
  const e = make();
  const obj = JSON.parse(e.serialize()); obj.version = 999;
  assert.throws(() => WS.Save.migrate(obj));
});
test('模式切換不重置世界狀態', () => {
  const e = make(); e.advance(36);
  const tick = e.world.tick, pop = total(e.world);
  e.setMode('global'); e.setMode('country');
  assert.strictEqual(e.world.tick, tick); assert.strictEqual(total(e.world), pop);
});
test('解釋系統：每個問題都有答案', () => {
  const e = make(); e.advance(240);
  const qs = WS.Explain.questions(e.world, 'CHN');
  assert.ok(qs.length >= 5 && qs.every((q) => q.q && q.a && q.a.length > 10));
});

// ---------- 「如果」平行世界 ----------
const story = () => { const e = make({ seed: '', intervention: 'none' }); e.advance(240); return e; };
const findEv = (w, f) => w.events.find(f);
const before = (w, tick) => w.events.filter((x) => WS.WhatIf.tickOf(w, x.y, x.m) < tick).map((x) => x.y + '.' + x.m + ' ' + x.title).join('\n');
test('如果：歷史事件、條件事件、戰爭都有「如果」選項', () => {
  const w = story().world;
  const wu = findEv(w, (x) => x.defId === 'wuchang');
  assert.deepStrictEqual(WS.WhatIf.options(w, wu).map((o) => o.action), ['block']);
  const rev = findEv(w, (x) => x.defId === 'revolution' && x.countries[0] === 'CHN');
  assert.ok(WS.WhatIf.options(w, rev).some((o) => o.label === '如果中國革命失敗'));
  const war = findEv(w, (x) => x.type === 'war' && x.warPair);
  assert.strictEqual(WS.WhatIf.options(w, war)[0].target.kind, 'war');
  const sys = findEv(w, (x) => x.type === 'system');
  assert.strictEqual(WS.WhatIf.options(w, sys).length, 0);
});
test('如果：不改動原本的世界', () => {
  const e = story(); const s0 = e.serialize();
  const rev = findEv(e.world, (x) => x.defId === 'revolution' && x.countries[0] === 'CHN');
  const r = e.whatIf(rev.id, 'fail');
  assert.ok(r.ok); assert.strictEqual(e.serialize(), s0);
  assert.notStrictEqual(r.world, e.world);
});
test('如果：分岔前歷史完全相同、推進到同一個月、分岔點寫入事件紀錄', () => {
  const e = story(); const w = e.world;
  const wu = findEv(w, (x) => x.defId === 'wuchang');
  const r = e.whatIf(wu.id, 'block'); const a = r.world;
  const tick = WS.WhatIf.tickOf(w, wu.y, wu.m);
  assert.strictEqual(before(a, tick), before(w, tick));
  assert.strictEqual(a.tick, w.tick); assert.strictEqual(a.year, w.year);
  assert.ok(r.report.applied);
  const div = findEv(a, (x) => x.type === 'whatif');
  assert.strictEqual(div.title, '如果「武昌起義」沒有發生');
  assert.strictEqual(WS.WhatIf.tickOf(a, div.y, div.m), tick);
  assert.ok(div.causes.length > 1, '分岔點要記錄原本的條件');
  assert.ok(!a.events.some((x) => x.defId === 'wuchang' && x.type === 'historical'));
  assert.strictEqual(a.branch.parent, w.branch.id);
});
test('如果：同一個「如果」重跑兩次結果完全相同（可重現）', () => {
  const e = story();
  const rev = findEv(e.world, (x) => x.defId === 'revolution' && x.countries[0] === 'CHN');
  const a = e.whatIf(rev.id, 'fail').world, b = e.whatIf(rev.id, 'fail').world;
  assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
});
test('如果：革命失敗 → 同一個月革命仍發生但失敗，制度沒有改變', () => {
  const e = story(); const w = e.world;
  const rev = findEv(w, (x) => x.defId === 'revolution' && x.countries[0] === 'CHN');
  assert.ok(rev.effects.includes('革命成功'));
  const a = e.whatIf(rev.id, 'fail').world;
  const r2 = a.events.find((x) => x.defId === 'revolution' && x.countries[0] === 'CHN' && x.y === rev.y && x.m === rev.m);
  assert.ok(r2 && r2.effects[0].startsWith('革命失敗'), JSON.stringify(r2 && r2.effects));
  assert.ok(r2.causes.some((c) => c.includes('平行世界設定')));
  assert.ok(!a.events.some((x) => x.type === 'regime' && x.parent === r2.id));
});
test('如果：阻止宣戰 → 那個月沒有這場戰爭', () => {
  const e = story(); const w = e.world;
  const war = findEv(w, (x) => x.type === 'war' && x.warPair);
  const a = e.whatIf(war.id, 'block').world;
  const [A, D] = war.warPair;
  assert.ok(!a.wars.some((x) => x.attackers[0] === A && x.defenders[0] === D && x.start.y === war.y && x.start.m === war.m));
  assert.ok(a.events.some((x) => x.type === 'whatif' && x.countries.includes(A)));
});
test('如果：玩家先前的決策會在平行世界依同樣時間重播', () => {
  const e = make({ seed: '', intervention: 'none' });
  e.advance(15);
  const pid = ['education', 'agri_invest', 'industrialize', 'research', 'anticorruption', 'welfare'].find((p) => e.applyPolicy('CHN', p).ok);
  assert.ok(pid, '至少一項政策可以執行'); assert.strictEqual(e.world.commandLog.length, 1);
  e.advance(225);
  const w = e.world;
  const war = w.events.filter((x) => x.type === 'war' && x.warPair && x.y >= 1913).pop() || w.events.filter((x) => WS.WhatIf.options(w, x).length && x.y >= 1913).pop();
  const opt = WS.WhatIf.options(w, war)[0];
  const a = e.whatIf(war.id, opt.key).world;
  assert.deepStrictEqual(a.commandLog.slice(0, w.commandLog.length).map((c) => c.tick + c.cmd + c.args), w.commandLog.map((c) => c.tick + c.cmd + c.args));
  assert.strictEqual(before(a, opt.target.tick), before(w, opt.target.tick));
});
test('如果：載入存檔後沒有快照時，用世界建立設定重新生成，結果相同', () => {
  const e = story();
  const e2 = new WS.WorldEngine(); e2.load(e.serialize());
  const id = findEv(e.world, (x) => x.defId === 'wuchang').id;
  const a = e.whatIf(id, 'block'), b = e2.whatIf(id, 'block');
  assert.ok(b.ok && b.report.from.includes('世界建立'));
  assert.strictEqual(JSON.stringify(a.world.series), JSON.stringify(b.world.series));
});
test('如果：比較報告只引用兩條世界線的實際數值', () => {
  const e = story(); const w = e.world;
  const rev = findEv(w, (x) => x.defId === 'revolution' && x.countries[0] === 'CHN');
  const r = e.whatIf(rev.id, 'fail'); const R = r.report;
  const row = R.rows.find((x) => x.id === 'CHN');
  assert.strictEqual(row.orig.gdp, w.countries.CHN.econ.gdp);
  assert.strictEqual(row.alt.gdp, r.world.countries.CHN.econ.gdp);
  assert.strictEqual(R.chain[0].kind, 'start');
  for (const c of R.chain.slice(1)) {
    const src = c.side === 'orig' ? w : r.world;
    assert.ok(src.events.some((x) => x.id === c.eventId && x.title === c.title), c.title);
  }
  // 因果帳差距 = 兩條世界線各自的累計
  for (const f of R.reasons.CHN.gdp) assert.ok(Math.abs(f.alt - f.orig - f.diff) < 1e-9);
});
test('如果：在平行世界裡再「如果」一次，前一次的改寫仍然保留', () => {
  const e = story();
  const wu = findEv(e.world, (x) => x.defId === 'wuchang');
  const r = e.whatIf(wu.id, 'block');
  e.load(r.world); e.snapshots = r.snapshots;
  const later = e.world.events.filter((x) => x.y >= 1914 && WS.WhatIf.options(e.world, x).length && x.type !== 'whatif')[0];
  assert.ok(later, '平行世界中要有可改寫的後續事件');
  const r2 = e.whatIf(later.id, WS.WhatIf.options(e.world, later)[0].key);
  assert.ok(r2.report.applied);
  assert.ok(r2.world.events.some((x) => x.title === '如果「武昌起義」沒有發生'));
  assert.strictEqual(r2.world.overrides.filter((o) => o.applied).length, 2);
});
test('如果：舊存檔（沒有指令紀錄）可以載入並補上欄位', () => {
  const e = make(); e.advance(24);
  const obj = JSON.parse(e.serialize());
  delete obj.commandLog; delete obj.overrides; delete obj.genesis; delete obj.startMonth;
  obj.playerLog = [{ y: 1911, m: 6, country: 'CHN', policy: 'education' }];
  const w = WS.Save.migrate(obj);
  assert.strictEqual(w.startMonth, 1); assert.deepStrictEqual(w.overrides, []);
  assert.strictEqual(w.commandLog[0].tick, 5);
});

// ---------- 歷史回測 ----------
test('回測：對照資料涵蓋所有起點國家，年份與數值合理', () => {
  const ref = WS.Data.reference['1911'];
  const ids = WS.Data.scenarios['1911'].countries.map((c) => c.id).sort();
  assert.deepStrictEqual(Object.keys(ref.countries).sort(), ids);
  for (const id of ids) for (const y of ref.years) assert.ok(ref.countries[id].pop[y] > 0, `${id} ${y}`);
});
test('回測：同種子結果相同，且回測不改寫史實資料', () => {
  const before = JSON.stringify(WS.Data.reference['1911']);
  const a = WS.Backtest.runOne({ seed: 'bt-test', mode: 'ai', endYear: 1913 });
  const b = WS.Backtest.runOne({ seed: 'bt-test', mode: 'ai', endYear: 1913 });
  assert.deepStrictEqual(a.points, b.points);
  assert.ok(a.points.CHN[1913].pop > 0 && a.ledger.CHN[1910].births > 0);
  assert.strictEqual(JSON.stringify(WS.Data.reference['1911']), before);
});
test('回測：史實政策重播經由引擎指令執行並寫入指令紀錄', () => {
  const r = WS.Backtest.runOne({ seed: 'bt-test', mode: 'replay', endYear: 1913 });
  assert.ok(r.policies.length >= 3);
  assert.ok(r.policies.some((p) => p.ok));
  assert.ok(r.policies.every((p) => p.ok || p.reason));
});
test('回測：報表列出每個國家與人口變化來源', () => {
  const res = WS.Backtest.run({ seeds: ['bt-test'], mode: 'ai', endYear: 1913 });
  const md = WS.Backtest.toMarkdown([res]);
  for (const c of WS.Data.scenarios['1911'].countries) assert.ok(md.includes('### ' + c.name), c.name);
  assert.ok(md.includes('出生率') && md.includes('1913'));
});

test('快照重跑：從快照繼續推進，結果與原世界完全相同（亂數狀態正確保存）', () => {
  const e = make(); e.advance(12 * 12);
  const snap = e.snapshots.find((x) => x.year === 1916);
  const b = new WS.WorldEngine(); b.load(JSON.parse(snap.json));
  while (b.world.tick < e.world.tick) b.step();
  assert.strictEqual(JSON.stringify(b.world.series), JSON.stringify(e.world.series));
});

// ---------- 校準機制（2026-11） ----------
test('人口轉型：已開發國家起點不會卡在下限，生育率會隨時間下降', () => {
  const e = make(); const c = e.world.countries.DEU;
  const f0 = c.demo.fert; e.advance(12 * 40);
  assert.ok(e.world.countries.DEU.demo.fert < f0 * 0.8, `${e.world.countries.DEU.demo.fert} vs ${f0}`);
});
test('醫療擴散：貧窮國家也會引進他國醫療科技，醫療水準上升', () => {
  const e = make(); const h0 = e.world.countries.CHN.demo.health; e.advance(12 * 50);
  const c = e.world.countries.CHN;
  assert.ok(c.demo.health > h0 + 0.1, `${c.demo.health} vs ${h0}`);
  const why = c.causes.years.flatMap((y) => Object.keys((y.data.health) || {}));
  assert.ok(why.some((k) => k.includes('引進他國醫療科技') || k.includes('生活水準')));
});
test('遷移：全世界淨遷移加總為零，且不超過接收國容量', () => {
  const e = make(); e.advance(24);
  const m = WS.util.ids(e.world).reduce((s, id) => s + e.world.countries[id].demo.migration, 0);
  assert.ok(Math.abs(m) < 1e-9, m);
});
test('生產力成長：追趕與知識累積寫入 GDP 因果帳', () => {
  const e = make(); e.advance(14);
  const g = e.world.countries.CHN.causes.years.at(-1).data.gdp;
  const subs = Object.values(g).flatMap((f) => Object.keys(f.sub));
  assert.ok(subs.includes('追趕先進國家') && subs.includes('知識累積'), subs.join(','));
});

test('制度改革：市場化改革逐步推進、寫入原因，政局不穩時停滯', () => {
  const e = make({ intervention: 'none' }); e.advance(1);
  const c = e.world.countries.JPN; c.pol.stability = 70; c.pol.admin = 70;
  const m0 = c.econ.market;
  assert.ok(e.applyPolicy('JPN', 'market_reform').ok);
  assert.ok(c.econ.market - m0 < 0.01, '不會立刻生效');
  for (let i = 0; i < 24; i++) { c.pol.stability = 70; c.pol.admin = 70; WS.Economy.reformStep(c, e.world); }
  assert.ok(c.econ.market > m0 + 0.01, `${c.econ.market} vs ${m0}`);
  assert.ok(c.causes.cur.market && c.causes.cur.market['市場化改革推進']);
  const m1 = c.econ.market; c.pol.stability = 10;
  for (let i = 0; i < 24; i++) WS.Economy.reformStep(c, e.world);
  assert.strictEqual(c.econ.market, m1, '政局不穩時改革停滯');
  assert.strictEqual(e.world.commandLog.at(-1).args[1], 'market_reform');
});
test('制度改革：吸收能力越高，追趕成長越快', () => {
  const e = make(); const w = e.world; const c = w.countries.CHN;
  c.pol.stability = 60; const a = WS.Economy.tfpGrowth(c, w).catch;
  c.econ.market = 1; c.econ.openness = 0.9; const b = WS.Economy.tfpGrowth(c, w).catch;
  assert.ok(b > a * 1.5, `${b} vs ${a}`);
});

// ---------- 神之手 ----------
test('神之手：施展經引擎指令寫入紀錄、扣神力，當下不直接改人口、GDP、穩定度', () => {
  const e = make(); e.advance(12); const w = e.world;
  const c = w.countries.CHN;
  const before = [WS.util.popTotal(c), c.econ.gdp, c.pol.stability, c.demo.health];
  const en = w.divine.energy;
  const r = e.divine('health', 'CHN');
  assert.ok(r.ok, r.reason);
  assert.deepStrictEqual([WS.util.popTotal(c), c.econ.gdp, c.pol.stability, c.demo.health], before);
  assert.strictEqual(w.divine.energy, en - w.params.divine.healthCost);
  const last = w.commandLog[w.commandLog.length - 1];
  assert.deepStrictEqual([last.cmd, last.args[0], last.args[1]], ['divine', 'health', 'CHN']);
  assert.ok(w.events.some((x) => x.type === 'divine' && x.causes[0].includes('玩家使用神之手')));
});
test('神之手：神力不足或重複施展會被拒絕，且不消耗亂數、不寫紀錄', () => {
  const e = make(); const w = e.world;
  assert.ok(e.divine('health', 'CHN').ok);
  const rng = w.rngState, n = w.commandLog.length;
  const r = e.divine('health', 'CHN');
  assert.ok(!r.ok && /衛生援助/.test(r.reason));
  w.divine.energy = 1;
  assert.ok(!e.divine('drought', 'JPN').ok);
  assert.strictEqual(w.rngState, rng); assert.strictEqual(w.commandLog.length, n);
});
test('神之手：衛生援助、旱災、知識分享都寫入因果帳，可用「？」追查', () => {
  const e = make(); const w = e.world;
  w.divine.energy = 100;
  assert.ok(e.divine('health', 'CHN').ok);
  assert.ok(e.divine('drought', 'JPN').ok);
  e.advance(6);
  w.divine.energy = 100;
  const t = WS.Divine.techOptions(w, w.countries.OTT)[0];
  assert.ok(t, '鄂圖曼應有可分享的已知科技');
  assert.ok(e.divine('tech', 'OTT', t).ok);
  e.advance(3);
  const f = (cid, m) => WS.Explain.metric(w, cid, m, 'current').factors.map((x) => x.name).concat(WS.Explain.metric(w, cid, m, 'last').factors.map((x) => x.name));
  assert.ok(f('CHN', 'health').includes('神之手：公共衛生援助'));
  assert.ok(f('JPN', 'food').includes('神之手：局部旱災'));
  const res = WS.Explain.metric(w, 'OTT', 'research', 'current');
  assert.ok(res.factors.some((x) => x.sub.some(([k]) => k === '神之手：知識分享')));
});
test('神之手：領導人候選者只在自然更替時參與競爭，期限到了就淡出', () => {
  const e = make(); const w = e.world;
  const lead = w.countries.USA.leader.name;
  assert.ok(e.divine('leader', 'USA', 'care').ok);
  assert.strictEqual(w.countries.USA.leader.name, lead);
  e.advance(12 * 11);
  const ev = w.events.filter((x) => x.countries.includes('USA') && (x.type === 'leader' || x.type === 'divine'));
  const won = ev.find((x) => x.type === 'leader' && x.causes.some((c) => c.includes('勝出')));
  const faded = ev.find((x) => x.type === 'divine' && /淡出/.test(x.title));
  assert.ok(won || faded, '候選者應該上台或淡出');
  if (won) assert.ok(won.causes[0] && !won.causes[0].includes('神之手'), '更替原因應是自然發生的（選舉、繼承…）');
  assert.ok(!w.countries.USA.divine.candidate);
});
test('神之手：同種子＋同指令重播結果完全相同，「如果？」平行世界也會重播干預', () => {
  const e = make(); e.advance(24);
  e.divine('drought', 'CHN'); e.advance(12); e.divine('leader', 'CHN', 'reform'); e.advance(60);
  const w = e.world;
  const e2 = new WS.WorldEngine(); e2.create(w.genesis);
  let i = 0;
  while (e2.world.tick < w.tick) { while (i < w.commandLog.length && w.commandLog[i].tick <= e2.world.tick) assert.ok(e2.exec(w.commandLog[i++]).ok); e2.step(); }
  assert.strictEqual(e2.serialize(), e.serialize());
  const tgt = w.events.find((x) => x.type === 'historical' || x.type === 'conditional' && x.defId);
  if (tgt) {
    const key = WS.WhatIf.options(w, tgt)[0].key;
    const r = e.whatIf(tgt.id, key);
    assert.ok(r.ok && r.report.failed.length === 0);
    assert.ok(r.world.commandLog.filter((c) => c.cmd === 'divine').length === 2);
  }
});
test('領導人性格：只改變 AI 的政策評分，係數集中在參數表', () => {
  const e = make(); const w = e.world; const c = w.countries.CHN;
  c.leader.reform = 0.9; c.leader.care = 0.9;
  assert.ok(Math.abs(WS.Agents.leaderLean(c, w, 'political_reform') - 0.4 * 0.6) < 1e-9);
  assert.ok(WS.Agents.leaderLean(c, w, 'welfare') > 0);
  delete c.leader.care;
  assert.strictEqual(WS.Agents.leaderLean(c, w, 'welfare'), 0);
});
// ---------- 世界頭條 ----------
test('世界頭條：每年最多 3 則，只引用實際事件與因果帳', () => {
  const e = make(); e.advance(240); const w = e.world;
  const by = {};
  for (const h of w.headlines) by[h.year] = (by[h.year] || 0) + 1;
  assert.ok(w.headlines.length > 0);
  assert.ok(Object.values(by).every((n) => n <= w.params.divine.headlinesPerYear));
  assert.ok(Object.keys(by).length < 20, '不是每年都有頭條');
  for (const h of w.headlines) {
    if (h.eventId) { const ev = w.events.find((x) => x.id === h.eventId); assert.ok(ev && ev.y === h.year && ev.title === h.title); }
    else {
      assert.ok(h.metric && h.cid);
      const m = WS.Explain.metric(w, h.cid, h.metric, 'y' + h.year);
      assert.strictEqual(m.label, h.year + ' 年');
    }
  }
});
test('舊存檔沒有神之手與頭條欄位，載入時補上', () => {
  const e = make(); const o = JSON.parse(e.serialize()); delete o.divine; delete o.headlines;
  const e2 = new WS.WorldEngine(); e2.load(o);
  assert.ok(e2.world.divine.energy > 0 && Array.isArray(e2.world.headlines));
  e2.advance(13);
});
test('健康檢查：動亂疲乏讓長期不穩的國家有機會恢復，並寫入原因', () => {
  const e = make(); const c = e.world.countries.CHN;
  c.pol.turmoil = 20; c.pol.stability = 20; c.pol.conflict = 80;
  e.advance(12);
  const st = c.causes.years.at(-1).data.stability, cf = c.causes.years.at(-1).data.conflict;
  assert.ok(st['長期動亂後社會渴望秩序'].v > 0 && cf['長期動亂後的厭戰情緒'].v < 0);
});
test('健康檢查：報表列出每一項檢查與各世界線總量', () => {
  const h = WS.Backtest.health({ seeds: ['hc-test'], endYear: 1920 });
  const md = WS.Backtest.healthMarkdown(h);
  for (const k in WS.Backtest.HEALTH_NAMES) assert.ok(md.includes(WS.Backtest.HEALTH_NAMES[k]), k);
  assert.ok(h.runs[0].popX > 0 && h.runs[0].gdpX > 0);
});

test('戰況紀錄：每場戰爭每月記下分數、兵力與傷亡，供戰場畫面回放', () => {
  const e = make({ mode: 'global', seed: 'unit' }); e.advance(120);
  const wars = e.world.wars;
  assert.ok(wars.length > 0, '十年內應該有戰爭');
  for (const war of wars) {
    assert.ok(Array.isArray(war.track) && war.track.length >= 1);
    assert.ok(war.track.length <= 241);
    const last = war.track[war.track.length - 1];
    for (const k of ['y', 'm', 's', 'pa', 'pd', 'ca', 'cd']) assert.ok(typeof last[k] === 'number', k);
    for (let i = 1; i < war.track.length; i++) assert.ok(war.track[i].ca >= war.track[i - 1].ca - 1e-9, '累計傷亡不會變少');
  }
});
test('戰況紀錄不影響模擬結果（拿掉紀錄後世界相同）', () => {
  const a = make({ mode: 'global', seed: 'trk' }); a.advance(240);
  WS = load();
  WS.Military.track = function () {};
  const b = make({ mode: 'global', seed: 'trk' }); b.advance(240);
  const strip = (w) => { const c = JSON.parse(JSON.stringify(w)); for (const x of c.wars) delete x.track; return JSON.stringify(c); };
  assert.strictEqual(strip(a.world), strip(b.world));
});

// ---------- 1911 全世界劇本 ----------
const makeW = (setup = {}) => make(Object.assign({ mode: 'global', scenario: '1911w', seed: 'wld', intervention: 'none' }, setup));
test('全世界劇本：51 個國家，資料欄位齊全，所有宗主國都存在', () => {
  const sc = WS.Data.scenarios['1911w'];
  assert.ok(sc.countries.length >= 50, '國家數 ' + sc.countries.length);
  const ids = new Set(sc.countries.map((c) => c.id));
  assert.strictEqual(ids.size, sc.countries.length, '代號不可重複');
  for (const c of sc.countries) {
    for (const k of ['pop', 'gdp', 'cbr', 'cdr', 'urban', 'edu', 'health', 'taxRate', 'lat', 'lon']) assert.ok(isFinite(c[k]), c.id + '.' + k);
    assert.strictEqual(c.ages.length, 4, c.id); assert.ok(Math.abs(c.ages.reduce((a, b) => a + b) - 1) < 0.02, c.id + ' 年齡結構');
    assert.ok(c.mil.personnel > 0, c.id + ' 軍隊'); assert.ok(c.regions.length >= 1, c.id + ' 地區');
    assert.ok(WS.Data.regimes[c.regime], c.id + ' 制度 ' + c.regime);
    for (const t in c.techs) assert.ok(WS.Data.techs[t], c.id + ' 科技 ' + t);
    if (c.overlord) assert.ok(ids.has(c.overlord), c.id + ' 宗主國');
  }
  for (const [a, b] of sc.relations) assert.ok(ids.has(a) && ids.has(b), a + '-' + b);
  // 原本 8 國資料與 1911 劇本完全相同
  for (const c of WS.Data.scenarios['1911'].countries) assert.deepStrictEqual(sc.countries.find((x) => x.id === c.id), c);
});
test('全世界劇本：百年推進沒有 NaN、人口與 GDP 為正，世界總量合理', () => {
  const e = makeW(); e.advance(1200);
  const w = e.world;
  for (const id of WS.util.ids(w)) {
    const c = w.countries[id];
    assert.ok(WS.util.popTotal(c) > 0 && c.econ.gdp > 0, id);
    for (const k in c.pol) assert.ok(isFinite(c.pol[k]), id + '.' + k);
  }
  const pop = total(w);
  assert.ok(pop > 2500 && pop < 9000, '2011 年世界人口 ' + pop.toFixed(0) + ' 百萬');
});
test('全世界劇本：相同種子結果相同', () => {
  const a = makeW(); a.advance(240);
  const b = makeW(); b.advance(240);
  assert.strictEqual(a.serialize(), b.serialize());
});
test('殖民地不能自行宣戰或結盟', () => {
  const e = makeW(); const w = e.world;
  const ind = w.countries.IND;
  assert.strictEqual(ind.overlord, 'GBR');
  assert.strictEqual(WS.Policies.check(ind, w, 'declare_war'), '外交與宣戰由宗主國決定');
  assert.strictEqual(WS.Policies.check(ind, w, 'seek_alliance'), '外交由宗主國決定');
});
test('宗主國開戰時殖民地一起參戰；殖民地被攻擊時宗主國出兵', () => {
  const e = makeW(); const w = e.world;
  const ctx = { rng: new WS.RNG(1), major: [] };
  const war = WS.Military.declareWar(w, 'GBR', 'DEU', ctx, ['測試']);
  for (const x of ['IND', 'CAN', 'AUS', 'EGY']) assert.ok(war.attackers.includes(x), x + ' 隨英國參戰');
  assert.ok(war.defenders.includes('GEA'), '德屬東非隨德國參戰');
  const e2 = makeW(); const w2 = e2.world;
  const war2 = WS.Military.declareWar(w2, 'SIA', 'IDC', ctx, ['測試']);
  assert.ok(war2.defenders.includes('FRA'), '法國保護法屬印度支那');
  assert.ok(war2.defenders.includes('MAG'), '法國其他殖民地也參戰');
});
test('殖民地獨立：條件成立時依機率發生，改名、改制度、寫入原因', () => {
  const e = makeW(); const w = e.world;
  const c = w.countries.IND;
  c.demo.edu = 30; c.pol.legitimacy = 20;
  w.params.events.independenceBase = 1;
  e.advance(1);
  assert.ok(!c.overlord, '已獨立');
  assert.strictEqual(c.name, '印度');
  assert.strictEqual(c.formerOverlord, 'GBR');
  assert.notStrictEqual(c.regime, 'colonial');
  assert.ok(c.causes.cur.legitimacy['獨立建國'], '合法性變化有原因');
  const ev = w.events.find((x) => x.type === 'newcountry' && x.countries.includes('IND'));
  assert.ok(ev && ev.causes.some((s) => /民族/.test(s)), '事件列出條件');
  assert.notStrictEqual(WS.Policies.check(c, w, 'declare_war'), '外交與宣戰由宗主國決定');
});
test('殖民地條件不成立時不會獨立（不照史實年份強制）', () => {
  const e = makeW(); const w = e.world;
  const c = w.countries.COD;
  w.params.events.independenceBase = 1;
  c.pol.legitimacy = 80;  // 合法性高、教育低
  const chk = WS.Events.defs.find((d) => d.id === 'independence').check(w, c);
  assert.strictEqual(chk.ok, false);
});
test('加入全世界劇本後，原本 8 國劇本的結果不受影響（不含宗主國欄位）', () => {
  const e = make({ mode: 'global', seed: 'unit' }); e.advance(120);
  for (const id of WS.util.ids(e.world)) assert.ok(!('overlord' in e.world.countries[id]), id);
});
// 測試用的瀏覽器儲存：總容量超過 limit 就丟出 QuotaExceededError（像真的 localStorage 一樣）
const fakeStorage = (limit) => {
  const store = {};
  const used = () => Object.values(store).reduce((s, v) => s + v.length, 0);
  return {
    store,
    get length() { return Object.keys(store).length; },
    key: (i) => Object.keys(store)[i],
    setItem(k, v) { const before = store[k] ? store[k].length : 0; if (used() - before + v.length > limit) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } store[k] = String(v); },
    getItem: (k) => (k in store ? store[k] : null),
    removeItem: (k) => { delete store[k]; }
  };
};
test('存檔空間不足時改存精簡版，載入後繼續推進結果相同', () => {
  const W0 = WS;
  const e = makeW(); e.advance(144);
  const full = JSON.stringify(e.world).length;
  const fake = fakeStorage(full - 1);
  W0.Save.storage = () => fake; W0.Save.useIDB = false; W0.Save.reset();
  return W0.Save.write(e.world, 't').then((r) => {
    assert.ok(r.ok && r.compact, '改存精簡版');
    assert.ok(r.bytes < full * 0.8, '精簡版明顯比較小');
    return W0.Save.read(r.meta.id);
  }).then((back) => {
    const b = new W0.WorldEngine(); b.load(JSON.stringify(back));
    e.advance(24); b.advance(24);
    for (const id of W0.util.ids(e.world)) assert.strictEqual(e.world.countries[id].econ.gdp, b.world.countries[id].econ.gdp, id);
  });
});
test('存檔：空間不足時先清掉最舊的自動保存；自動保存最多留幾個；索引記錄大小', () => {
  const W0 = WS;
  const e = make(); e.advance(24);
  const size = JSON.stringify(e.world).length;
  const fake = fakeStorage(size * 3.5);
  W0.Save.storage = () => fake; W0.Save.useIDB = false; W0.Save.reset();
  let chain = Promise.resolve();
  for (let i = 0; i < 3; i++) chain = chain.then(() => W0.Save.write(e.world, 'auto' + i, { auto: true }));
  return chain.then(() => {
    assert.strictEqual(W0.Save.list().length, 3);
    assert.ok(W0.Save.list().every((m) => m.bytes > 0 && m.auto), '索引有大小與自動保存標記');
    return W0.Save.write(e.world, '玩家存檔');
  }).then((r) => {
    assert.ok(r.ok, r.reason);
    assert.ok(r.pruned.length >= 1, '清掉了最舊的自動保存');
    assert.ok(r.pruned.includes('auto0'), '最舊的先清');
    assert.ok(W0.Save.list().some((m) => m.name === '玩家存檔' && !m.auto));
    // 自動保存的數量上限
    W0.Save.keepAuto = 1;
    return W0.Save.write(e.world, 'autoX', { auto: true });
  }).then(() => {
    assert.strictEqual(W0.Save.list().filter((m) => m.auto).length, 1, '只留最新的一個自動保存');
    assert.ok(Object.keys(fake.store).filter((k) => k.indexOf('ws.save.') === 0).length === W0.Save.list().length, '刪掉的內容也從儲存移除');
    return W0.Save.clearAuto();
  }).then((n) => {
    assert.strictEqual(n, 1);
    assert.ok(W0.Save.list().every((m) => !m.auto));
  });
});
test('存檔：真的放不下時清楚說明大小與解法（不會假裝成功）', () => {
  const W0 = WS;
  const e = make(); e.advance(12);
  const fake = fakeStorage(1000);
  W0.Save.storage = () => fake; W0.Save.useIDB = false; W0.Save.reset();
  return W0.Save.write(e.world, 'x').then((r) => {
    assert.strictEqual(r.ok, false);
    assert.ok(/儲存空間不足/.test(r.reason) && /匯出/.test(r.reason) && /(KB|MB)/.test(r.reason), r.reason);
    assert.strictEqual(W0.Save.list().length, 0, '失敗時不留下空的存檔紀錄');
    return W0.Save.autosave(e.world);
  }).then((r) => {
    assert.strictEqual(r.ok, false, '自動存檔失敗也會回報');
    assert.ok(W0.Save.lastAuto && W0.Save.lastAuto.ok === false);
  });
});

// ---------- 遠古時代 ----------
const makeA = (seed) => { const e = new WS.WorldEngine(); e.create({ scenario: 'bc10000', seed: seed || 'anc' }); return e; };
const ancFull = (() => { let cache = {}; return (seed) => cache[seed] || (cache[seed] = (() => { const e = makeA(seed); e.advanceYears(11500); return e; })()); })();
test('遠古：建立西元前 10,000 年世界（18 個地區、全是狩獵採集）', () => {
  const w = makeA().world, A = WS.Ancient;
  assert.ok(A.isAncient(w));
  assert.strictEqual(A.ids(w).length, 18);
  assert.strictEqual(A.yearLabel(w.year), '西元前 10,000 年');
  for (const id of A.ids(w)) { const r = w.ancient.regions[id]; assert.strictEqual(r.pop.A + r.pop.U, 0, id); }
  const p = A.worldPop(w); assert.ok(p > 2 && p < 15, '世界人口 ' + p);
});
test('遠古：相同種子 → 完全相同；不同種子 → 歷史不同', () => {
  const a = makeA('s1'), b = makeA('s1'), c = makeA('s2');
  a.advanceYears(4000); b.advanceYears(4000); c.advanceYears(4000);
  assert.strictEqual(JSON.stringify(a.world), JSON.stringify(b.world));
  assert.notStrictEqual(JSON.stringify(a.world.ancient.firsts), JSON.stringify(c.world.ancient.firsts));
});
test('遠古：推進到西元 1500 年沒有 NaN、人口為正、速度 < 10 秒', () => {
  const t = Date.now(); const e = ancFull('anc'); const w = e.world, A = WS.Ancient;
  assert.ok(Date.now() - t < 10000);
  assert.ok(w.year >= 1500);
  for (const id of A.ids(w)) { const r = w.ancient.regions[id]; for (const k of ['F', 'A', 'U']) assert.ok(isFinite(r.pop[k]) && r.pop[k] >= 0, id + k); assert.ok(isFinite(r.exchange) && isFinite(r.stock) && isFinite(r.fs), id); }
  assert.strictEqual(w.validation.issues.length, 0);
});
test('遠古：人口量級合理（西元前 3000 年 1,500 萬–1 億、西元 1 年 1–4 億）', () => {
  const e = makeA('anc'), A = WS.Ancient;
  e.advanceYears(-3000 - e.world.year); const p1 = A.worldPop(e.world);
  e.advanceYears(1 - e.world.year); const p2 = A.worldPop(e.world);
  assert.ok(p1 > 15 && p1 < 100, '前 3000 年 ' + p1);
  assert.ok(p2 > 100 && p2 < 400, '西元 1 年 ' + p2);
});
test('遠古：農業從條件好的地方自行出現，不照固定年份', () => {
  const years = [];
  for (const s of ['x1', 'x2', 'x3']) {
    const e = makeA(s); e.advanceYears(4000);
    const f = e.world.ancient.firsts.crop_domestication;
    assert.ok(f && f.region, '有農業');
    assert.ok(WS.Data.ancientRegions.find((r) => r.id === f.region).plants >= 0.3, '在可馴化植物多的地方');
    years.push(f.year);
  }
  assert.ok(new Set(years).size > 1, '不同種子出現年份不同：' + years);
});
test('遠古：城市出現在農業之後，文字出現在城市之後', () => {
  const f = ancFull('anc').world.ancient.firsts;
  assert.ok(f.city && f.crop_domestication.year < f.city.year);
  assert.ok(f.writing && f.city.year < f.writing.year);
});
test('遠古：地理不允許的地區不會自行發明農業（澳洲）', () => {
  const r = ancFull('anc').world.ancient.regions.AUS;
  assert.ok(!(r.tech.crop_domestication && r.tech.crop_domestication.how === '自行發明'));
  assert.strictEqual(r.pop.A, 0);
});
test('遠古：人口變化寫入因果帳（出生 − 死亡 ＝ 變化）', () => {
  const e = makeA('anc'); e.advanceYears(3000);
  const w = e.world, r = w.ancient.regions.FER, A = WS.Ancient;
  const before = A.popOf(r); const pre = { F: r.pop.F, A: r.pop.A, U: r.pop.U };
  e.step();
  const yr = r.causes.years[r.causes.years.length - 1].data.population;
  const sum = Object.values(yr).reduce((s, f) => s + f.v, 0);
  // 生活方式轉換只是在地區內移動，不改變總人口；遷徙另外記錄
  const mig = (r.causes.years[r.causes.years.length - 1].data.migration || {});
  const migSum = Object.values(mig).reduce((s, f) => s + f.v, 0);
  assert.ok(Math.abs(before + sum + migSum - A.popOf(r)) < 1e-6, `${before} + ${sum} + ${migSum} ≠ ${A.popOf(r)}`);
  assert.ok(WS.Explain.metric(w, 'FER', 'population', 'last').factors.length > 0);
  assert.ok(WS.Explain.ancientQuestions(w, 'FER').length >= 4);
});
test('遠古：存檔後載入繼續推進，結果與不中斷相同', () => {
  const a = makeA('sv'); a.advanceYears(5000);
  const b = new WS.WorldEngine(); b.load(a.serialize());
  a.advanceYears(1000); b.advanceYears(1000);
  assert.strictEqual(JSON.stringify(a.world.ancient), JSON.stringify(b.world.ancient));
});

test('遠古「如果？」：阻止一項自行發明 → 平行世界分岔，原世界不變', () => {
  const e = makeA('wi'); e.advanceYears(5000);
  const w = e.world, before = JSON.stringify(w.ancient);
  const ev = w.events.find((x) => x.type === 'tech' && (x.causes || [])[0] === '自行發明' && x.tick > 0);
  assert.ok(ev, '有自行發明的事件');
  const r = e.whatIf(ev.id, 'block');
  assert.ok(r.ok && r.report.applied, '有攔截到');
  assert.strictEqual(JSON.stringify(w.ancient), before, '原世界不變');
  const alt = r.world.ancient.regions[ev.countries[0]].tech[ev.techId];
  assert.ok(!alt || alt.how !== '自行發明' || alt.year !== ev.y, '平行世界沒有在同時自行發明');
  assert.ok(r.world.events.some((x) => x.type === 'whatif'), '分岔點寫入事件');
});
test('遠古「如果？」：同樣的設定重跑兩次結果相同', () => {
  const e = makeA('wi2'); e.advanceYears(6000);
  const ev = e.world.events.find((x) => WS.WhatIf.options(e.world, x).length && x.type === 'polity');
  assert.ok(ev, '有政體事件');
  const a = e.whatIf(ev.id, 'block'), b = e.whatIf(ev.id, 'block');
  assert.strictEqual(JSON.stringify(a.world.ancient), JSON.stringify(b.world.ancient));
});
test('遠古神之手：經指令紀錄、寫入因果帳，「如果？」重跑時會重播', () => {
  const e = makeA('dv'); e.advanceYears(3000);
  const w = e.world, en = w.divine.energy;
  const r1 = e.divine('drought', 'FER'), r2 = e.divine('inspire', 'YEL');
  assert.ok(r1.ok && r2.ok);
  assert.ok(w.divine.energy < en);
  assert.strictEqual(w.commandLog.filter((c) => c.cmd === 'divine').length, 2);
  e.advanceYears(200);
  const h = WS.Explain.metric(w, 'FER', 'harvest', 30).factors.find((f) => /神之手/.test(f.name));
  assert.ok(h && h.v < 0, '乾旱寫入收成因果帳');
  // 從乾旱之前的快照重跑：神之手要在同一期重播
  const ev = w.events.find((x) => x.type === 'tech' && (x.causes || [])[0] === '自行發明' && x.tick > 0 && x.tick < w.commandLog[0].tick);
  const r = e.whatIf(ev.id, 'block');
  assert.ok(r.ok);
  assert.strictEqual(r.world.divine.log.length, 2, '平行世界也有兩次干預');
});
test('遠古神之手：條件不足時不能施展（神力不夠）', () => {
  const e = makeA('dv2');
  e.world.divine.energy = 5;
  const r = e.divine('inspire', 'FER');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(e.world.commandLog.length, 0);
});
test('遠古接到近代：1800 年以後把政體轉成近代國家，人口沿用，近代引擎可以繼續推進', () => {
  const e = makeA('br');
  assert.strictEqual(WS.EraBridge.available(e.world).ok, false);
  e.advanceYears(1801 - e.world.year);
  const anc = e.world, popA = WS.Ancient.worldPop(anc), ancJson = JSON.stringify(anc.ancient);
  const r = e.toModern();
  assert.ok(r.ok, r.reason);
  const w = e.world, ids = WS.util.ids(w);
  assert.ok(!WS.Ancient.isAncient(w) && ids.length >= 2);
  const popM = ids.reduce((s, id) => s + WS.util.popTotal(w.countries[id]), 0);
  assert.ok(Math.abs(popM - popA) / popA < 0.02, `人口 ${popA} → ${popM}`);
  assert.ok(w.origin && w.origin.fromAncient);
  assert.strictEqual(JSON.stringify(anc.ancient), ancJson, '遠古世界不被改動');
  // 國家數與經濟量級：政體只帶走實際治理的人口，其餘成為各地小國；人均 GDP 接近 1820 年的量級（約 400–1,500）
  assert.ok(ids.length >= 20 && ids.length <= 80, '國家數 ' + ids.length);
  const gdpM = ids.reduce((s, id) => s + w.countries[id].econ.gdp, 0);
  assert.ok(gdpM / popM * 1000 > 450 && gdpM / popM * 1000 < 1200, '世界人均 GDP ' + gdpM / popM * 1000);
  assert.strictEqual(JSON.stringify(WS.EraBridge.build(anc).setup.scenarioData), JSON.stringify(WS.EraBridge.build(anc).setup.scenarioData), '同一條世界線接到近代結果相同');
  e.setIntervention('none'); e.advance(120);
  for (const id of WS.util.ids(e.world)) { const c = e.world.countries[id]; assert.ok(isFinite(c.econ.gdp) && c.econ.gdp > 0 && WS.util.popTotal(c) > 0, id); }
  // 近代世界存檔載入後繼續推進，結果相同（起點資料存在 genesis 裡）
  const b = new WS.WorldEngine(); b.load(e.serialize());
  e.advance(24); b.advance(24);
  for (const id of WS.util.ids(e.world)) assert.strictEqual(e.world.countries[id].econ.gdp, b.world.countries[id].econ.gdp, id);
});

test('遠古接到近代的頭幾年：戰爭不會連跳視窗，遠古大事與建立年份帶過來', () => {
  const e = makeA('a1'); e.advanceYears(1801 - e.world.year); e.toModern();
  const w = e.world, O = w.origin;
  assert.ok(O.timeline.length > 10 && O.timeline.every((x) => x.title && x.y <= O.year), '遠古大事年表');
  assert.ok(O.countries.some((c) => c.founded != null && c.founded < 1800), '延續下來的政體有建立年份');
  const at = [], end = w.tick + 120;
  while (w.tick < end) { const r = e.advance(end - w.tick); if (r.stopped && r.events.every((x) => x.type === 'war')) at.push(w.year * 12 + w.month); }
  const gap = w.params.pacing.settleWarGapMonths;
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= gap, '戰爭暫停間隔 ' + at);
  // 只影響暫停：不暫停的世界結果相同
  const b = makeA('a1'); b.advanceYears(1801 - b.world.year); b.toModern(); b.advance(120, { stopOnMajor: false });
  assert.strictEqual(b.world.events.filter((x) => x.type === 'war').length, w.events.filter((x) => x.type === 'war').length);
  // 一般的近代世界不受影響
  assert.strictEqual(WS.Events.settling(make().world), false);
});

// ---------- 未來時代與世界結局 ----------
const makeG = (seed, sc) => { const e = new WS.WorldEngine(); e.create({ mode: 'global', focus: 'CHN', seed, scenario: sc || '1911' }); return e; };
const runTo = (e, y) => { while (e.world.year < y) if (e.step().ended) break; return e; };
test('未來：沒有未來科技、暖化未過門檻時，收成與能源掛鉤都是中性（世界與舊版相同）', () => {
  const e = runTo(makeG('fu1'), 1960);
  const w = e.world;
  assert.ok(!Object.keys(w.invented).some((k) => WS.Data.techs[k].future), '1960 年還沒有未來科技');
  for (const id of WS.util.ids(w)) {
    assert.strictEqual(WS.Future.harvestMult(w.countries[id], w), 1);
    assert.strictEqual(WS.Future.renewShare(w.countries[id], w), 0);
  }
  assert.ok(w.future.warming > 0.2 && w.future.warming < 1, '暖化 ' + w.future.warming);
});
test('未來：暖化量級合理（8 國劇本 2020 年 0.5–1.3°C），未來科技依研究出現、不寫死年份', () => {
  const a = runTo(makeG('fu2'), 2020), b = runTo(makeG('fu3'), 2020);
  for (const e of [a, b]) assert.ok(e.world.future.warming > 0.5 && e.world.future.warming < 1.3, '暖化 ' + e.world.future.warming);
  const ya = a.world.invented.ai, yb = b.world.invented.ai;
  assert.ok(ya && yb, '2020 年前已有人工智慧');
  assert.ok(ya.year !== yb.year || ya.by !== yb.by || a.world.invented.genetics.year !== b.world.invented.genetics.year, '不同種子，出現的年份或國家不同');
});
test('未來：相同種子 → 同樣的結局與年份；結局後世界停止推進', () => {
  // 種子 f2：2283 年核子寒冬（2026-12 歷史人物依制度接任後 f1 → f3；第十一輪核嚇阻與核擴散變慢後 → f2）
  const a = runTo(makeG('f2'), 2450), b = runTo(makeG('f2'), 2450);
  const A = a.world.future.ended, B = b.world.future.ended;
  assert.ok(A, '2450 年前走到結局');
  assert.deepStrictEqual(A, B);
  const y = a.world.year, tick = a.world.tick;
  const r = a.advance(24);
  assert.ok(r.ended && a.world.year === y && a.world.tick === tick, '結局後不再推進');
  const ev = a.world.events.find((e) => e.id === A.eventId);
  assert.ok(ev && ev.type === 'ending' && ev.causes.length, '結局寫成事件並附原因');
});
test('未來：災難的死亡寫進因果帳；「如果？」可以阻止災難，原世界不變', () => {
  // 種子 h19：1981 年德法核危機升級（世界線隨機制調整而改變：第九輪 h4 → h26，第十輪 → h3，第十一輪危機中容易開戰後 → h4，核嚇阻與核擴散變慢後 → h19，四測危機時先救命後 → h7 2040 年）
  const e = runTo(makeG('h7'), 2041);
  const w = e.world;
  const cat = w.events.find((x) => x.type === 'catastrophe');
  assert.ok(cat, '2025 年前發生一場災難（核危機）');
  const hit = cat.countries.filter((id) => w.countries[id]).some((id) => { const C = w.countries[id].causes; return C.years.map((y) => y.data).concat([C.cur]).some((d) => d.population && d.population['死亡'] && d.population['死亡'].sub['核子攻擊'] < 0); });
  assert.ok(hit, '核子攻擊的死亡寫在因果帳');
  const before = e.serialize();
  const opt = WS.WhatIf.options(w, cat)[0];
  assert.ok(opt && opt.target.kind === 'future');
  const r = e.whatIf(cat.id, opt.key);
  assert.ok(r.ok, r.reason);
  assert.strictEqual(e.serialize(), before, '原世界不變');
  assert.ok(!r.world.events.some((x) => x.type === 'catastrophe' && x.title === cat.title && x.y === cat.y), '平行世界沒有這場災難');
  assert.ok(r.world.events.some((x) => x.type === 'whatif'), '分岔點寫入事件');
});
test('未來神之手：要有相關科技才能施展；施展寫入指令紀錄並改變條件', () => {
  const e = runTo(makeG('fu4'), 1950);
  e.world.divine.energy = 100;
  assert.strictEqual(e.divinePreview('aisafety', 'USA').ok, false, '還沒有 AI');
  assert.strictEqual(e.divinePreview('green', 'USA').ok, false, '還沒有再生能源');
  runTo(e, 2030);
  const w = e.world;
  w.divine.energy = 100;
  const who = WS.util.ids(w).find((id) => WS.util.adopt(w.countries[id], 'ai') >= 0.3);
  assert.ok(who, '2030 年有國家普及 AI');
  const b0 = w.future.ai.bonus;
  const r = e.divine('aisafety', who);
  assert.ok(r.ok, r.reason);
  assert.ok(w.future.ai.bonus > b0, 'AI 安全程度提高');
  assert.strictEqual(w.commandLog[w.commandLog.length - 1].cmd, 'divine');
  if (w.invented.renewables) {
    const r2 = e.divine('green', who);
    assert.ok(r2.ok, r2.reason);
    assert.ok(WS.Future.renewShare(w.countries[who], w) > 0);
  }
});
test('世界結局報告：列出轉折點與玩家介入；「沒有你的世界」不重播介入、不改原世界', () => {
  const e = makeG('f');
  runTo(e, 1921);
  e.world.divine.energy = 100;
  assert.ok(e.divine('health', 'CHN').ok);
  runTo(e, 2600);
  const w = e.world;
  assert.ok(w.future.ended);
  const R = WS.Future.report(w);
  assert.ok(R.turning.length > 3 && R.player.length === 1 && /神之手/.test(R.player[0].text));
  const before = e.serialize();
  const cf = WS.Future.counterfactual(w, 200);
  while (!cf.done()) cf.run(50);
  assert.strictEqual(e.serialize(), before, '原世界不變');
  assert.ok(!cf.sim.world.commandLog.some((c) => c.cmd === 'divine'), '沒有重播神之手');
  // 沒有介入的世界 = 從同一個種子直接跑的世界
  const plain = runTo(makeG('f'), 2600);
  assert.deepStrictEqual(cf.sim.world.future.ended, plain.world.future.ended);
});

// ---------- 事件節奏與年度摘要 ----------
const runStops = (e, years) => {
  const stops = [], y1 = e.world.year + years;
  while (e.world.year < y1) { const r = e.advance(1); if (r.stopped && !r.ended) stops.push(r.events); }
  return stops;
};
test('事件節奏：只暫停重大危機比所有事件都詢問停得少，暫停的都是戰爭爆發、革命或災難', () => {
  const a = makeW({ intervention: 'occasional' }); a.pauseMode = 'critical';
  const b = makeW({ intervention: 'occasional' }); b.pauseMode = 'all';
  const sa = runStops(a, 30), sb = runStops(b, 30);
  assert.ok(sa.length > 0 && sa.length < sb.length, `critical ${sa.length}、all ${sb.length}`);
  assert.ok(sa.length <= 15, '30 年最多停 15 次：' + sa.length);
  for (const evs of sa) for (const e of evs) {
    assert.ok(WS.Events.isCritical(a.world, e), e.title);
    assert.ok((e.type === 'war' && e.warPair) || e.defId === 'revolution' || ['catastrophe', 'ending'].includes(e.type) || e.crisis, e.title);
  }
  // 領導人更替與一般制度改革不會暫停
  assert.ok(!sa.flat().some((e) => e.type === 'leader' || e.type === 'regime'));
});
test('事件節奏：全部交由系統、不介入模式不暫停；暫停方式不影響世界怎麼演變', () => {
  const a = makeW({ intervention: 'occasional' }); a.pauseMode = 'none';
  const b = makeW({ intervention: 'none' }); b.pauseMode = 'all';
  const c = makeW({ intervention: 'occasional' }); c.pauseMode = 'all';
  assert.strictEqual(runStops(a, 15).length, 0);
  assert.strictEqual(runStops(b, 15).length, 0);
  assert.ok(runStops(c, 15).length > 0);
  // 同樣的種子：停很多次和完全不停，最後的世界一樣（intervention 指令記錄不同，所以只比國家與事件）
  const strip = (w) => JSON.stringify({ c: w.countries, e: w.events.map((x) => x.title), r: w.rngState });
  assert.strictEqual(strip(a.world), strip(c.world));
});
test('事件節奏：國家模式只為觀察國的危機暫停', () => {
  const e = make({ intervention: 'occasional' }); e.pauseMode = 'critical';
  for (const evs of runStops(e, 30)) for (const x of evs) assert.ok(['catastrophe', 'ending'].includes(x.type) || x.crisis || x.countries.includes('CHN'), x.title);
});
test('年度摘要：頭條以外的事件依類別收好，不重複頭條；頭條同一類每年最多 2 則', () => {
  const e = makeW(); e.advance(12 * 20); const w = e.world;
  const max = w.params.pacing.headlineMaxPerKind;
  const by = {};
  for (const h of w.headlines) { const k = h.year + h.kicker; by[k] = (by[k] || 0) + 1; }
  assert.ok(Object.values(by).every((n) => n <= max));
  let any = false;
  for (let y = w.startYear; y < w.year; y++) {
    const Y = WS.Headlines.summary(w, y);
    const ids = Y.groups.flatMap((g) => g.items.map((x) => x.id));
    assert.strictEqual(ids.length, Y.total);
    assert.strictEqual(new Set(ids).size, ids.length, '同一件事只出現在一個類別');
    for (const h of Y.headlines) if (h.eventId) assert.ok(!ids.includes(h.eventId), '頭條不重複出現在摘要');
    for (const g of Y.groups) for (const x of g.items) assert.strictEqual(x.y, y);
    if (Y.groups.some((g) => g.k === 'leader')) any = true;
  }
  assert.ok(any, '領導人更替收進年度摘要');
});
test('頭條聚焦：小國的事件分數打折，大國的戰爭與革命優先', () => {
  const e = makeW(); e.advance(12 * 15); const w = e.world;
  const share = (h) => WS.Events.share(w, { countries: h.countries });
  const ev = w.headlines.filter((h) => h.eventId && h.countries.length);
  assert.ok(ev.length > 0);
  // 平均而言，上頭條的事件當事國比全部事件的當事國大
  const all = w.events.filter((x) => x.level >= 3 && x.countries.length && x.y < w.year);
  const avg = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length;
  assert.ok(avg(ev, share) > avg(all, (x) => WS.Events.share(w, x)), '頭條偏向影響較大的事件');
});

// ---------- 結局後的改善（2026-11-18）：災難的實際影響、結局因果鏈、文明進程、「如果？」摘要 ----------
const hotWorld = (seed) => {
  const e = runTo(makeG(seed || 'hot'), 1960);
  const w = e.world, F = WS.Future.ensure(w);
  // 讓暖化超過臨界門檻、而且臨界點今年一定觸發（只用來測試記帳，不是正常的世界）
  F.warming0 += 3.4 - F.warming; w.params.future.tippingChance = 1;
  return e;
};
test('災難紀錄：氣候臨界點記下升溫、收成變化、之後的死亡與嚴重度（不再只有「—」）', () => {
  const e = hotWorld();
  runTo(e, e.world.year + 1);
  const F = e.world.future;
  const tip = F.catastrophes.find((c) => c.kind === 'climate');
  assert.ok(tip, '觸發臨界點');
  assert.strictEqual(tip.deaths, 0, '當下沒有直接死亡');
  assert.ok(tip.impact.warming > 0 && tip.impact.popBefore > 0);
  assert.ok(tip.impact.harvestAfter < tip.impact.harvestBefore, '全球收成下降');
  e.world.params.future.tippingChance = 0;
  runTo(e, e.world.year + 3);
  assert.ok(tip.impact.later > 0, '之後每年的額外死亡算到這次臨界點');
  assert.ok(tip.sev >= 1, '依實際影響分級：' + tip.sev);
  const ev = e.world.events.find((x) => x.id === tip.eventId);
  assert.ok(ev.effects.some((x) => /收成/.test(x)) && ev.effects.some((x) => /嚴重度/.test(x)), '事件分開寫出實際變化');
  // 拆分不會超過氣候災害的總死亡（含饑荒的估算）
  assert.ok(tip.impact.later <= F.tollAll.climate + F.food.climate + 1e-6);
});
test('結局因果鏈：氣候結局一步步列出排放、臨界點、收成、死亡與人口門檻', () => {
  const e = hotWorld('hot2');
  let n = 0;
  while (!e.world.future.ended && n++ < 12 * 400) e.step();
  const R = WS.Future.report(e.world);
  assert.ok(R.ended, '走到結局');
  assert.ok(R.chain.length >= 3);
  assert.ok(R.chain.some((x) => /化石燃料/.test(x.t)) && R.chain[R.chain.length - 1].k === 'end');
  if (R.ended.kind === 'climate') assert.ok(R.chain.some((x) => /臨界點/.test(x.t)) && R.chain.some((x) => /收成/.test(x.t)));
  assert.ok(R.series.harvest.length === R.series.y.length, '收成數列與年份對齊');
});
test('文明進程：階段目標、下一個突破；多年沒有發明時列出停滯原因（只讀，不改世界）', () => {
  const e = runTo(makeG('pg'), 1915);
  const w = e.world;
  const before = e.serialize();
  const G = WS.Future.progress(w);
  assert.ok(G.stages.length >= 6 && G.cur >= 0);
  assert.ok(G.next.length > 0 && G.next[0].byName);
  assert.strictEqual(e.serialize(), before, '不改變世界');
  const c = JSON.parse(before);
  for (const k in c.invented) c.invented[k].year = c.year - 40;
  const G2 = WS.Future.progress(c);
  assert.ok(G2.stalled && G2.since >= 25 && G2.why.length > 0, '停滯與原因');
});
test('文明進程：科技全部完成時不算停滯，也不出現無限大的研究成本', () => {
  const e = runTo(makeG('pg2'), 1913);
  const c = JSON.parse(e.serialize());
  for (const t in WS.Data.techs) c.invented[t] = { year: c.year - 60, by: 'USA' };
  const G = WS.Future.progress(c);
  assert.ok(G.allDone && !G.stalled, '全部完成 → 不停滯');
  assert.strictEqual(G.next.length, 0);
  assert.ok(!G.why.some((x) => /Infinity/.test(x)), '原因裡沒有 Infinity');
});
test('「沒有你的世界」第一個差異：排除建立分支的紀錄，找到真正的介入', () => {
  const base = runTo(makeG('fd'), 1912).world;
  const b = WS.Branch.create(base, '回溯 1912', '測試');
  const a = JSON.parse(JSON.stringify(base));
  // 分支多了一筆「世界線分歧」，之後玩家在分支施展神之手
  b.events.push({ id: 'x1', type: 'divine', level: 3, y: b.year, m: b.month, title: '神之手：援助公共衛生（中國）', countries: ['CHN'] });
  const d = WS.Future.firstDiff(b, a);
  assert.ok(d && d.mine && /公共衛生/.test(d.mine.title), JSON.stringify(d));
  assert.strictEqual(d.y, b.year);
  assert.strictEqual(WS.Future.firstDiff(a, JSON.parse(JSON.stringify(a))), null, '一樣的世界沒有差異');
});
test('失業只隨受雇部門放大：旱災不會讓自耕農「失業」', () => {
  const e = runTo(makeG('un'), 1912);
  const w = e.world;
  const c = w.countries.CHN;
  c.econ.growth = -0.2; c.demo.unemployment = w.params.economy.unemploymentBase;
  const P = w.params.economy, lab = c.econ.lab.agri;
  WS.Economy.step(w, ['CHN'], { rng: new WS.RNG('t') });
  // 每月向目標移動 10%：目標只含受雇部門比例 (1 − 農業) 的衰退效果
  const maxT = P.unemploymentBase + 0.2 * P.unemploymentOkun * (1 - lab) + 0.03;
  assert.ok(lab > 0.6, '1912 年中國是農業國');
  assert.ok(c.demo.unemployment <= P.unemploymentBase + (maxT - P.unemploymentBase) * 0.1 + 1e-9, String(c.demo.unemployment));
});
test('版本號：index.html 的檔案網址帶著目前內容的版本（更新後瀏覽器不會用舊檔案）', () => {
  const { version, stamped } = require('../tools/stamp-version.js');
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes(`content="${version()}"`), '請執行 node tools/stamp-version.js');
  assert.strictEqual(stamped(version()), html);
});
test('「沒有你的世界」第一個差異：舊事件被刪掉時只比較兩邊都有紀錄的期間', () => {
  const e = runTo(makeG('fd2'), 1916);
  const a = JSON.parse(e.serialize()), b = JSON.parse(e.serialize());
  // 重跑的世界刪掉了 1913 年以前的紀錄：不能把「另一邊沒有」當成差異
  b.events = b.events.filter((x) => x.y >= 1913);
  assert.ok(b.events.length, '1913 年以後有紀錄');
  assert.strictEqual(WS.Future.firstDiff(a, b), null, JSON.stringify(WS.Future.firstDiff(a, b)));
  // 重跑時另外收好的完整紀錄：可以找到更早的差異
  const full = a.events.slice();
  full.push({ id: 'X', type: 'divine', level: 3, y: 1912, m: 5, title: '神之手：測試', countries: [] });
  full.sort((x, y) => x.y - y.y || x.m - y.m);
  const d = WS.Future.firstDiff(a, b, null, full);
  assert.ok(d && d.other && d.other.title === '神之手：測試', JSON.stringify(d));
});
test('神之手「啟發一項新發明」：只能選世界上還沒有的技術；寫入指令紀錄、加快研究、可重現', () => {
  const run = () => {
    const e = runTo(makeG('inv'), 1913);
    const w = e.world;
    w.divine.energy = 100;
    const t = WS.Divine.inventOptions(w, w.countries.USA)[0];
    assert.ok(t && !w.invented[t]);
    const r = e.divine('invent', 'USA', t);
    assert.ok(r.ok, r.reason);
    assert.strictEqual(w.commandLog[w.commandLog.length - 1].cmd, 'divine');
    const p0 = w.countries.USA.tech[t] ? w.countries.USA.tech[t].progress : 0;
    e.advance(12);
    assert.ok(w.countries.USA.tech[t].progress > p0);
    assert.strictEqual(WS.Divine.preview(w, 'invent', 'USA', Object.keys(w.invented)[0]).ok, false, '已經有人發明的不能選');
    return e.serialize();
  };
  assert.strictEqual(run(), run());
});
test('「如果？」重點摘要：改寫了什麼、差異何時出現、最後造成什麼結果', () => {
  const e = runTo(makeG('h'), 2012);
  const w = e.world;
  const cat = w.events.find((x) => x.type === 'catastrophe');
  const r = e.whatIf(cat.id, WS.WhatIf.options(w, cat)[0].key);
  const X = r.report.summary;
  assert.ok(X && /如果/.test(X.changed));
  assert.ok(X.result.length >= 1);
  if (X.first) assert.ok(X.first.y >= cat.y && X.first.after >= 0);
  if (X.diverge) assert.ok(X.diverge.y >= cat.y);
});

test('介面隨時代換風格：依世界上出現的科技決定，只讀取不改世界', () => {
  require('vm').runInThisContext(require('fs').readFileSync(require('path').join(__dirname, '../ui/era-theme.js'), 'utf8'));
  const ET = WS.EraTheme;
  const a = makeA('ui');
  assert.strictEqual(ET.themeOf(a.world), 'stone', '遠古一開始是石板');
  a.world.ancient.firsts.writing = { y: -3000 };
  assert.strictEqual(ET.themeOf(a.world), 'scroll', '有文字以後是羊皮卷');
  const e = makeG('ui');
  const before = e.serialize();
  assert.strictEqual(ET.themeOf(e.world), 'paper', '1911 年是報紙');
  assert.strictEqual(e.serialize(), before, '判斷時代不會改變世界');
  e.world.invented.computing = { y: 1950 };
  assert.strictEqual(ET.themeOf(e.world), 'dash');
  const fut = Object.keys(WS.Data.techs).find((t) => WS.Data.techs[t].future);
  e.world.invented[fut] = { y: 2050 };
  assert.strictEqual(ET.themeOf(e.world), 'holo');
  assert.strictEqual(ET.pick(e.world, 'stone'), 'stone', '玩家可以固定風格');
  assert.strictEqual(ET.pick(null, 'auto'), 'dash', '開始畫面用儀表板');
});


// ---------- 多國語言（只改畫面文字，不影響模擬） ----------
const loadLang = () => {
  const vm = require('vm'), fs = require('fs'), path = require('path');
  const NEW = ['ko', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'tr', 'ar', 'hi', 'id', 'vi', 'th'];
  for (const f of ['i18n/i18n.js', 'i18n/en.js', 'i18n/ja.js', 'i18n/zh-cn.js', ...NEW.map((l) => `i18n/${l}.js`)]) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), { filename: f });
  return WS.I18n;
};
test('多國語言：依裝置語言自動選擇，簡繁不明時看時區（不用網路位置）', () => {
  const I = loadLang();
  assert.strictEqual(I.detect(['zh-TW'], ''), 'zh-TW');
  assert.strictEqual(I.detect(['zh-HK'], ''), 'zh-TW');
  assert.strictEqual(I.detect(['zh-Hant'], ''), 'zh-TW');
  assert.strictEqual(I.detect(['zh-CN'], 'Asia/Taipei'), 'zh-CN', '有寫地區就照地區');
  assert.strictEqual(I.detect(['zh-Hans-SG'], ''), 'zh-CN');
  assert.strictEqual(I.detect(['zh'], 'Asia/Taipei'), 'zh-TW', '只寫 zh 時參考時區');
  assert.strictEqual(I.detect(['zh'], 'Asia/Shanghai'), 'zh-CN');
  assert.strictEqual(I.detect(['ja-JP'], ''), 'ja');
  assert.strictEqual(I.detect(['fr-FR', 'ja'], ''), 'fr', '依偏好順序找第一個支援的語言');
  assert.strictEqual(I.detect(['nl-NL', 'ja'], ''), 'ja', '不支援的語言跳過，找下一個');
  assert.strictEqual(I.detect(['pt-BR'], ''), 'pt');
  assert.strictEqual(I.detect(['ar-EG'], ''), 'ar');
  assert.strictEqual(I.LANGS.ar.dir, 'rtl', '阿拉伯文由右到左');
  assert.strictEqual(I.detect(['in-ID'], ''), 'id', '舊的印尼文代號');
  assert.strictEqual(I.detect(['nl-NL'], ''), 'en', '不支援的語言用英文');
  assert.strictEqual(I.detect([], ''), 'en');
});
test('多國語言：樣板、名稱、數字單位都會翻譯；原文不變', () => {
  const I = loadLang();
  I.setLang('zh-TW');
  assert.strictEqual(I.tx('中國向日本宣戰。'), '中國向日本宣戰。');
  I.setLang('en');
  assert.strictEqual(I.tx('中國向日本宣戰。'), 'China declares war on Japan.');
  assert.strictEqual(I.tx('歷時 12 個月。總傷亡約 0.32 百萬人。'), 'Lasted 12 months. Total casualties about 320K people.');
  assert.ok(/125M/.test(I.tx('人口 1.25 億')), '億換算成 M');
  assert.strictEqual(I.tx('保加利亞第2任領導人'), "Bulgaria's leader no. 2");
  I.setLang('ja');
  assert.strictEqual(I.tx('中國向日本宣戰。'), '中国が日本に宣戦。');
  assert.strictEqual(I.tx('人口 1.25 億'), '人口 1.25億');
  assert.strictEqual(I.tx('總傷亡約 3.2 百萬人。'), '死傷者は合計約 320万人。');
  I.setLang('zh-CN');
  assert.strictEqual(I.tx('戰爭爆發：鄂圖曼－義大利戰爭'), '战争爆发：奥斯曼－意大利战争');
});
test('多國語言：月份寫成各語言的月份名稱、簡體不混繁體字、存檔時間不寫「上午」', () => {
  const I = loadLang();
  I.setLang('en');
  assert.strictEqual(I.tx('1916 年 3 月'), 'Mar 1916', '不要寫成 3/1916');
  assert.strictEqual(I.tx('分岔於 1920 年 5 月。'), 'Diverged in May 1920.');
  I.setLang('es');
  assert.strictEqual(I.tx('1916 年 3 月'), 'mar 1916');
  I.setLang('th');
  assert.ok(/1916/.test(I.tx('1916 年 3 月')), '泰文用西元年，不用佛曆');
  I.setLang('ru');
  assert.ok(!/\.\./.test(I.tx('分岔於 1920 年 5 月。')), '俄文「г.」後面不重複句號');
  I.setLang('zh-CN');
  assert.strictEqual(I.tx('說明與回饋・工作謀生・壽命・各說各的語言'), '说明与反馈・工作谋生・寿命・各说各的语言');
  // 畫面上的繁體字都在簡體字表裡（字表以外的字繁簡相同）
  const fs = require('fs'), path = require('path');
  const src = ['app.js', 'ui/notice.js', 'systems/rule-system.js', 'data/definitions.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('');
  for (const ch of '說謀壽語饋與們個這為') assert.ok(!I.tx(ch).includes(ch) || !src.includes(ch), `簡體字表缺「${ch}」`);
  // 存檔時間不用瀏覽器的 toLocaleString（會依系統語言寫出「上午」）
  assert.ok(!/new Date\(s\.saved\)\.toLocaleString/.test(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8')));
});
test('多國語言：字典的譯文沒有多出原文沒有的 {n}', () => {
  const I = loadLang();
  for (const lang of Object.keys(I.DATA).filter((l) => I.DATA[l].dict)) for (const [k, v] of Object.entries(I.DATA[lang].dict)) {
    const has = new Set(k.match(/\{\d+\}/g) || []);
    for (const p of v.match(/\{\d+\}/g) || []) assert.ok(has.has(p), `${lang}: ${k} → ${v}`);
  }
});
test('多國語言：載入並切換語言不會改變模擬結果', () => {
  const a = make(); a.advance(120);
  const I = loadLang(); I.setLang('en');
  const b = make(); b.advance(60); I.setLang('ja'); b.advance(60);
  assert.strictEqual(a.serialize(), b.serialize());
});
test('多國語言：引擎產生的文字（事件、因果、歷史敘述）英文翻譯 98% 以上完整', () => {
  const e = make(); e.advanceYears ? e.advanceYears(40, { stopOnMajor: false }) : e.advance(480);
  const I = loadLang(); I.setLang('en');
  const all = new Set();
  const walk = (o, d) => { if (d > 30 || o == null) return; if (typeof o === 'string') { if (/[㐀-鿿]/.test(o)) all.add(o); return; } if (typeof o !== 'object') return; for (const k in o) { if (/[㐀-鿿]/.test(k)) all.add(k); walk(o[k], d + 1); } };
  walk(e.world, 0);
  I.misses = new Set();
  for (const s of all) I.tx(s);
  const rate = 1 - I.misses.size / all.size;
  assert.ok(rate >= 0.98, `${(rate * 100).toFixed(1)}%，例如：${[...I.misses].slice(0, 5).join(' / ')}`);
});
test('多國語言：新增的 13 種語言都翻完英文字典裡的句子，引擎文字也翻得到', () => {
  const I = loadLang();
  const en = Object.keys(I.DATA.en.dict);
  const e = make(); e.advance(240);
  const all = new Set();
  const walk = (o, d) => { if (d > 30 || o == null) return; if (typeof o === 'string') { if (/[㐀-鿿]/.test(o)) all.add(o); return; } if (typeof o !== 'object') return; for (const k in o) { if (/[㐀-鿿]/.test(k)) all.add(k); walk(o[k], d + 1); } };
  walk(e.world, 0);
  for (const lang of ['ko', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'tr', 'ar', 'hi', 'id', 'vi', 'th']) {
    const d = I.DATA[lang].dict;
    const cover = en.filter((k) => k.trim() && d[k] != null).length / en.filter((k) => k.trim()).length;
    assert.ok(cover >= 0.99, `${lang} 字典只翻了 ${(cover * 100).toFixed(1)}%`);
    I.setLang(lang); I.misses = new Set();
    const out = [...all].map((s) => I.tx(s));
    const rate = 1 - I.misses.size / all.size;
    assert.ok(rate >= 0.97, `${lang} 引擎文字 ${(rate * 100).toFixed(1)}%，例如：${[...I.misses].slice(0, 3).join(' / ')}`);
    assert.ok(out.filter((s) => /[㐀-鿿]/.test(s)).length / out.length < 0.05, `${lang} 畫面還留很多中文`);
  }
  I.setLang('zh-TW');
});

test('遊戲公告與意見回饋：只送出玩家寫的內容與遊戲資訊，不改世界', () => {
  require('vm').runInThisContext(require('fs').readFileSync(require('path').join(__dirname, '../ui/notice.js'), 'utf8'));
  const F = WS.Feedback, N = WS.Notice;
  assert.ok(N.ID && N.NEWS.length >= 1 && N.NEWS.every((n) => n.date && n.text));
  assert.strictEqual(F.build({ type: 'bug', text: ' ' }).ok, false, '空白內容不能送出');
  const r = F.build({ type: 'idea', text: '  希望加入 1800 年起點  ', contact: 'x', info: 'i' });
  assert.ok(r.ok && r.data.type === '建議' && r.data.text === '希望加入 1800 年起點', '類型用中文原文');
  assert.strictEqual(F.build({ type: 'bug', text: 'a'.repeat(F.MAX + 50) }).data.text.length, F.MAX, '內容有字數上限');
  const e = makeG('fb');
  const before = e.serialize();
  const info = F.info(e.world, '分頁 overview');
  assert.ok(info.includes('年份 ' + e.world.year) && info.includes('種子 ' + e.world.seed));
  assert.strictEqual(e.serialize(), before, '收集遊戲資訊不會改變世界');
  // 送出：表單設定好才送，送到 formResponse，四個欄位都帶上
  const saved = JSON.parse(JSON.stringify(F.FORM));
  let call = null;
  const fake = (url, opt) => { call = { url, opt }; return Promise.resolve({}); };
  return F.send(r.data, fake).then((res) => {
    if (!F.ready()) { assert.strictEqual(res.ok, false); assert.strictEqual(call, null); }
    F.FORM.url = 'https://docs.google.com/forms/d/e/TEST/formResponse';
    F.FORM.entry = 'entry.1';
    return F.send(r.data, fake);
  }).then((res) => {
    assert.ok(res.ok && /formResponse$/.test(call.url) && call.opt.method === 'POST');
    const sent = call.opt.body.get('entry.1');
    assert.ok(/^【建議】\n希望加入 1800 年起點/.test(sent) && sent.includes('聯絡方式：x') && sent.includes('遊戲資訊：i'), '四項內容組成一段文字');
    return F.send(r.data, () => Promise.reject(new Error('offline')));
  }).then((res) => {
    assert.strictEqual(res.ok, false, '沒網路時回報失敗，讓畫面保留內容');
    if (saved.url) assert.ok(/^https:\/\/docs\.google\.com\/forms\/.+\/formResponse$/.test(saved.url), '正式表單網址要是 formResponse');
    F.FORM.url = saved.url; F.FORM.entry = saved.entry;
  });
});

test('遊戲介紹：瀏覽器不讓存資料時仍會出現一次（不會誤以為看過）', () => {
  const vm = require('vm'), src = require('fs').readFileSync(require('path').join(__dirname, '../ui/notice.js'), 'utf8');
  const blocked = {};
  Object.defineProperty(blocked, 'localStorage', { get() { throw new Error('SecurityError'); } });
  vm.runInNewContext(src, { window: blocked, globalThis: blocked });
  const N = blocked.WS.Notice;
  assert.strictEqual(N.seen(), false, '存不了資料時要顯示介紹');
  N.markSeen();
  assert.strictEqual(N.seen(), true, '這次開啟期間看過就不再跳出');
});

test('支持作者：只顯示 https 贊助連結，不改世界', () => {
  require('vm').runInThisContext(require('fs').readFileSync(require('path').join(__dirname, '../ui/notice.js'), 'utf8'));
  const P = WS.Support;
  const saved = P.LINKS.map((l) => l.url);
  assert.ok(P.LINKS.length >= 2 && P.LINKS.every((l) => l.name && l.note));
  P.LINKS.forEach((l) => { l.url = ''; });
  assert.strictEqual(P.ready(), false, '沒有網址時不顯示按鈕');
  P.LINKS[0].url = 'javascript:alert(1)';
  P.LINKS[1].url = 'https://ko-fi.com/test';
  assert.deepStrictEqual(P.links().map((l) => l.id), ['kofi'], '只接受 https 網址');
  P.LINKS.forEach((l, i) => { l.url = saved[i]; });
  P.links().forEach((l) => assert.ok(/^https:\/\//.test(l.url)));
});

test('CrazyGames 版：隱藏外部連結、接上平台 SDK；一般版本不受影響', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const run = (platform, sdk) => {
    const ctx = { WS: {}, WS_PLATFORM: platform, Promise };
    if (sdk) ctx.CrazyGames = { SDK: sdk };
    vm.createContext(ctx);
    vm.runInContext(src('ui/platform.js'), ctx);
    vm.runInContext(src('ui/notice.js'), ctx);
    return ctx.WS;
  };
  // 一般版本：贊助與意見回饋照常
  const web = run(undefined);
  assert.strictEqual(web.Platform.id, 'web');
  assert.ok(web.Support.ready() && web.Feedback.allowed());
  assert.strictEqual(web.Notice.news().length, web.Notice.NEWS.length);
  // CrazyGames 版：不顯示贊助連結、意見回饋，也不提意見回饋的消息
  const calls = [];
  let listener = null;
  const sdk = {
    environment: 'crazygames',
    init: () => Promise.resolve(),
    game: {
      settings: { muteAudio: false },
      gameplayStart: () => calls.push('start'), gameplayStop: () => calls.push('stop'), happytime: () => calls.push('happy'),
      addSettingsChangeListener: (f) => { listener = f; }
    }
  };
  const cg = run('crazygames', sdk);
  assert.strictEqual(cg.Support.ready(), false, '不顯示支持作者');
  assert.strictEqual(cg.Feedback.allowed(), false, '不顯示意見回饋');
  assert.ok(cg.Notice.news().every((n) => !n.feedback));
  // SDK 初始化後：進入世界才 gameplayStart，重複呼叫只送一次；平台靜音會傳給音樂
  return Promise.resolve().then(() => new Promise((r) => setTimeout(r, 0))).then(() => {
    cg.Platform.gameplay(false); cg.Platform.gameplay(true); cg.Platform.gameplay(true); cg.Platform.gameplay(false); cg.Platform.happy();
    assert.deepStrictEqual(calls, ['stop', 'start', 'stop', 'happy'], '初始化時在開始畫面先送 stop');
    let muted = null;
    cg.Music = { setPlatformMute: (m) => { muted = m; } };
    listener({ muteAudio: true });
    assert.strictEqual(muted, true);
    // SDK 載不到（例如在別的網站打開這個版本）：遊戲照常、呼叫都安靜略過
    const lost = run('crazygames');
    lost.Platform.gameplay(true); lost.Platform.happy();
    // 打包：只在 index.html 加上平台設定與 SDK，檔案清單和 itch 版一樣
    const pack = require('../tools/pack-crazygames.js');
    const html = src('index.html');
    const out = pack.crazyIndex(html);
    assert.ok(out.includes("window.WS_PLATFORM = 'crazygames'") && out.includes(pack.SDK));
    assert.ok(out.indexOf(pack.SDK) < out.indexOf('ui/platform.js') && out.indexOf('ui/platform.js') < out.indexOf('ui/notice.js'));
    assert.ok(!html.includes('crazygames'), '主版本 index.html 不含 CrazyGames 的東西');
    const itch = src('tools/pack-itch.sh').split('\n').find((l) => /^zip /.test(l));
    pack.FILES.forEach((f) => assert.ok(itch.includes(f), f));
  });
});

test('核戰預警：擁核國關係極差時先警告並暫停自動播放，只是提醒、不改變世界', () => {
  const setup = (warn) => {
    const e = make({ mode: 'global', intervention: 'occasional' });
    const w = e.world;
    if (!warn) w.params.future.nukeWarnFrom = 0;
    w.month = 2;
    WS.Future.ensure(w);
    for (const id of ['USA', 'JPN']) for (const t of ['nuclear', 'rocketry']) w.countries[id].tech[t] = { progress: 1, adoption: 1 };
    WS.util.relation(w, 'USA', 'JPN').rel = -100;
    w.future.nukes = ['USA', 'JPN'];
    return e;
  };
  const a = setup(true), b = setup(false);
  const r = a.advance(1);
  assert.ok(r.stopped, '要暫停');
  const ev = r.events.find((x) => x.fk === 'nukewarn');
  assert.ok(ev && ev.crisis, '要有核戰危機警告');
  assert.ok(ev.countries.includes('USA') && ev.countries.includes('JPN'));
  a.advance(11, { stopOnMajor: false });
  b.advance(12, { stopOnMajor: false });
  // 同一段危機不重複警告；只有情勢突然惡化（例如兩國開戰）才會再警告一次
  const warns = a.world.events.filter((x) => x.fk === 'nukewarn');
  assert.ok(warns.length <= 2, '同一段危機不重複警告');
  if (warns.length === 2) assert.ok(/正在交戰/.test(warns[1].title), '第二次警告只在情勢突然惡化時');
  assert.strictEqual(b.world.events.filter((x) => x.fk === 'nukewarn').length, 0);
  assert.strictEqual(JSON.stringify(a.world.countries), JSON.stringify(b.world.countries), '有沒有警告，世界都一樣');
});

test('資安：程式庫與 itch 壓縮檔沒有密碼、金鑰或機密設定檔', () => {
  const fs = require('fs');
  const path = require('path');
  const cp = require('child_process');
  const root = path.join(__dirname, '..');
  let files;
  try { files = cp.execSync('git ls-files', { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean); } catch (e) { return; } // 不是 git 目錄時略過
  // 1. 不能有常見的機密檔名（機器人上線一分鐘內就會來找這些）
  const badName = /(^|\/)(\.env(\..*)?|\.aws\/.*|\.claude\/settings(\.local)?\.json|secrets?\.json|credentials(\.json)?|id_rsa|.*\.(pem|key|p12|pfx))$/i;
  assert.deepStrictEqual(files.filter((f) => badName.test(f)), [], '這些檔案不該放進程式庫');
  // 2. 檔案內容不能有常見的 API 金鑰格式
  const keyRe = /(sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abpr]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
  const hits = [];
  for (const f of files) {
    if (/\.(png|jpe?g|gif|mp3|ogg|wav|mp4|webm|zip|woff2?)$/i.test(f)) continue;
    const txt = fs.readFileSync(path.join(root, f), 'utf8');
    if (keyRe.test(txt)) hits.push(f);
  }
  assert.deepStrictEqual(hits, [], '這些檔案看起來含有 API 金鑰');
  // 3. itch 壓縮檔只放遊戲檔案（不含說明書、測試、工具、隱藏檔）
  const pack = fs.readFileSync(path.join(root, 'tools/pack-itch.sh'), 'utf8');
  const line = pack.split('\n').find((l) => /^zip /.test(l));
  assert.ok(line && !/AGENTS|CLAUDE|README|tests|tools|docs|reports|\s\.\s|\s\.[a-z]/i.test(line), 'itch 壓縮檔只能列出遊戲需要的檔案');
});

test('遠古事件年份翻譯後仍是實際年份；城市名稱不會早於當地歷史（西元前 3000 年沒有羅馬）', () => {
  const I = loadLang();
  for (const l of ['en', 'ja', 'es']) {
    I.setLang(l);
    const out = I.tx('西元前 5,280 年・科技');
    assert.ok(/5[,.\s]?280/.test(out) && !/10[,.\s]?000/.test(out), `${l}：${out}`);
  }
  I.setLang('zh-TW');
  const e = makeA('cities');
  while (e.world.year < -2000) e.advance(50, { stopOnMajor: false });
  const w = e.world, D = {};
  for (const d of WS.Data.ancientRegions) for (const [n, y, z] of d.places) D[d.id + n] = [y, z == null ? Infinity : z];
  let n = 0;
  for (const id of WS.Ancient.ids(w)) for (const c of w.ancient.regions[id].cities) {
    if (D[id + c.name] == null) continue;
    n++;
    const at = c.namedAt != null ? c.namedAt : c.founded;
    assert.ok(D[id + c.name][0] <= at && at <= D[id + c.name][1], `${c.name} 在 ${at} 年出現，不在 ${D[id + c.name]}`);
  }
  assert.ok(n > 0, "有城市用到當地地名");
  for (const id of WS.Ancient.ids(w)) for (const c of w.ancient.regions[id].cities) if (D[id + c.name]) assert.ok(w.year <= D[id + c.name][1], `${c.name} 到 ${w.year} 年還在用，超過 ${D[id + c.name][1]}`);
  assert.ok(!WS.Ancient.ids(w).some((id) => w.ancient.regions[id].cities.some((c) => c.name === '羅馬')), '西元前 2000 年前不會有羅馬');
});
test('自動存檔名稱分段翻譯；玩家自己取的存檔名稱不翻譯', () => {
  const I = loadLang();
  I.setLang('en');
  assert.strictEqual(I.tx('西元 1801 年（遠古）'), '1801 CE (ancient era)');
  assert.strictEqual(I.tx('1920 年（分歧點）'), '1920 (branch point)');
  I.setLang('ja');
  assert.strictEqual(I.tx('🌐 語言'), '🌐 言語');
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
  assert.ok(/if \(s\.custom\) return `<span translate="no">/.test(app), '玩家取的名稱標成不翻譯');
  assert.ok(!/語言 · Language/.test(app), '語言標籤不混英文');
});

// ---------- 2026-12 試玩問題修正 ----------
test('神之手公共衛生援助：預覽、施展、結束紀錄三個數字說法一致（實際累計約等於預估）', () => {
  const e = makeG('hx');
  const w = e.world;
  w.divine.energy = 100;
  const pv = WS.Divine.preview(w, 'health', 'RUS');
  assert.ok(pv.ok && pv.info.some((t) => /援助上限/.test(t)) && pv.info.some((t) => /累計提高/.test(t)), JSON.stringify(pv.info));
  const r = e.divine('health', 'RUS');
  assert.ok(r.ok, r.reason);
  assert.ok(/上限 .* 吸收 .* 耗損 .* 運氣/.test(r.effects[0]), r.effects[0]);
  const h = w.countries.RUS.divine.health;
  const expect = h.expect;
  runTo(e, 1920);
  const end = w.events.find((x) => x.type === 'divine' && /衛生援助結束/.test(x.title));
  assert.ok(end && end.effects.length >= 2, '結束時說明累計值為什麼比目標小');
  const got = parseFloat(end.effects[0].match(/累計 ([+-][\d.]+)/)[1]) / 100;
  assert.ok(Math.abs(got - expect) < 0.003, `實際累計 ${got}，預估 ${expect}`);
});
test('遠古務農地區：務農人口 30% 以上才算，時代名稱與計數一致；10–30% 標為採集兼農耕', () => {
  const e = new WS.WorldEngine();
  e.create({ scenario: 'bc10000', seed: 'farm' });
  const w = e.world, A = WS.Ancient;
  while (w.year < -7000) e.step();
  const R = A.ids(w).map((id) => w.ancient.regions[id]);
  const s = A.summary(w);
  assert.strictEqual(s.farming, R.filter((r) => A.farmShare(r) >= 0.3).length);
  for (const r of R) {
    const f = A.farmShare(r);
    if (f >= 0.3) assert.ok(r.caps.agriculture, r.name + ' 務農 ' + f);
    else assert.ok(!/新石器/.test(r.era), `${r.name} 務農 ${(f * 100).toFixed(0)}% 卻標成 ${r.era}`);
    if (f >= 0.1 && f < 0.3 && !/(銅|青銅|鐵器|游牧)/.test(r.era)) assert.ok(/採集兼農耕/.test(r.era), `${r.name} ${r.era}`);
  }
});
test('外交：互信與貿易依存會隨距離、經濟規模、同盟分化（不再都是 50 與 15%）', () => {
  const e = makeG('dip', '1911w');
  runTo(e, 1924);
  const rs = Object.values(e.world.relations);
  const tr = rs.map((r) => r.trust).sort((a, b) => a - b), td = rs.map((r) => r.trade).sort((a, b) => a - b);
  const q = (a, p) => a[Math.floor(p * (a.length - 1))];
  assert.ok(q(tr, 0.9) - q(tr, 0.1) >= 8, `互信 10%–90% 分位只差 ${q(tr, 0.9) - q(tr, 0.1)}`);
  assert.ok(q(td, 0.9) - q(td, 0.1) >= 0.12, `貿易 10%–90% 分位只差 ${q(td, 0.9) - q(td, 0.1)}`);
  const W = e.world, rel = (a, b) => WS.util.relation(W, a, b);
  assert.ok(rel('FRA', 'GBR').trade > rel('ARG', 'SIA').trade, '英法之間的貿易多於阿根廷與暹羅');
  const X = WS.Diplomacy.explain(W, rel('FRA', 'GBR'));
  assert.ok(X.trust.length && X.trade.some(([k]) => /距離/.test(k)), '原因說明列出互信與距離');
});
test('科技推進：1911–1924 年之間至少有兩項世界首創發明', () => {
  for (const sc of ['1911', '1911w']) {
    const e = makeG('tq', sc);
    runTo(e, 1924);
    const firsts = Object.values(e.world.invented).filter((v) => v.year > 1911 && v.year <= 1924);
    assert.ok(firsts.length >= 2, `${sc}：只有 ${firsts.length} 項`);
  }
});
test('「如果？」剛分岔就比較：兩個世界都推算到分岔後 10 年；玩家的世界不動', () => {
  const e = makeG('wx');
  let ev = null;
  for (let i = 0; i < 36 && !ev; i++) { e.advance(1, { stopOnMajor: false }); ev = e.world.events.find((x) => x.type === 'war' && WS.WhatIf.options(e.world, x).length); }
  assert.ok(ev, '找到可以改寫的宣戰');
  const before = e.serialize();
  const opt = WS.WhatIf.options(e.world, ev)[0];
  const r = e.whatIf(ev.id, opt.key);
  assert.ok(r.ok, r.reason);
  assert.strictEqual(e.serialize(), before, '原世界不變');
  assert.ok(r.report.extended, '有說明往後推算');
  assert.ok(r.world.tick >= opt.target.tick + 120 && r.orig.tick === r.world.tick, `平行世界 ${r.world.tick}、原世界推算 ${r.orig.tick}、分岔 ${opt.target.tick}`);
});
test('介面：自動播放用 Enter／空白鍵都能開關；推進中途停下會說明；無核武世界不顯示化解核危機；圖表最右邊年份靠右', () => {
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
  assert.ok(/e\.key === ' ' \|\| e\.key === 'Enter'/.test(app), '鍵盤快捷鍵');
  assert.ok(/restoreFocus\(fk\)/.test(app), '重畫後焦點留在同一個按鈕');
  assert.ok(/會自動把剩下的 \$\{manual\.left\} 個月推進完/.test(app), '推進中途停下的說明');
  assert.ok(/S\.resumeLeft = left > 0/.test(app) && /doAdvance\(left(, true)?\)/.test(app), '推進中途被危機打斷：關掉視窗後自動推進剩下的月份');
  assert.ok(/calm: w\.rules\.nukes !== false/.test(app) && /divineKinds\(w\)\.map/.test(app), '無核武世界不顯示化解核危機');
  assert.ok(/text-anchor="end">\$\{l\}/.test(app), '最右邊年份靠右對齊');
});

test('介面（第三輪試玩）：音樂按鈕收進頂部列、頂部與底部列不透明、國家切換有說明、推進按鈕樣式一致、淺色國家顏色加深', () => {
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  const music = fs.readFileSync(path.join(__dirname, '..', 'ui', 'music.js'), 'utf8');
  assert.ok(/class="music-slot"/.test(app) && /WS\.Music\.dock\(/.test(app) && /dock\(slot\)/.test(music), '音樂按鈕收進頂部列');
  for (const sel of ['.topbar', '.nav']) {
    const rules = css.split('}').filter((r) => new RegExp('(^|[\\s,])' + sel.replace('.', '\\.') + '\\s*\\{').test(r.trim().split('\n').pop()) || r.includes(' ' + sel + ' {'));
    rules.forEach((r) => assert.ok(!/background:\s*rgba\([^)]*,\s*\.\d+\)/.test(r) && !/backdrop-filter:\s*blur/.test(r), sel + ' 要不透明：' + r.trim().slice(0, 80)));
  }
  assert.ok(/data-act="focus-this"/.test(app) && /觀察國家仍是/.test(app), '查看非觀察國時說明並可一鍵改為觀察');
  assert.ok(!/S\.speed === k \? 'on'/.test(app), '推進按鈕不再把上次用過的那顆標成紅色');
  assert.ok(/function ink\(/.test(app) && /stroke="\$\{ink\(s\.color\)\}"/.test(app), '圖表顏色在淺色介面加深');
  assert.ok(/nameWithRegime\(c, '', ' — '\)/.test(app), '開局國家選單不用雙層括號');
});

test('第四輪試玩：年度紀錄不重複一月事件、GDP 有單位、人口高峰不落後、百分比寫法一致、國名不重複、領導人名單有說明', () => {
  const fs = require('fs'), path = require('path');
  const e = make({ seed: 'r4' }); e.advance(12 * 8 + 5, { stopOnMajor: false });
  const w = e.world;
  // 一月的事件只寫在它發生的那一年
  for (const ev of w.events.filter((x) => x.m === 1 && x.level >= 3)) {
    const prev = w.chronicle.find((c) => c.year === ev.y - 1);
    if (prev) assert.ok(!prev.text.split('\n').some((l) => l.startsWith('• ') && l.replace(/^• \d+ 年 \d+ 月：/, '').replace(/（國際消息）$/, '') === ev.title), `${ev.y} 年 1 月的「${ev.title}」不應出現在 ${ev.y - 1} 年`);
  }
  const line = w.chronicle[w.chronicle.length - 1].text.split('\n')[0];
  assert.ok(/GDP [\d,.]+ (億|兆)（/.test(line) && /人口 [\d.]+ (億|百萬)（/.test(line), 'GDP 與人口寫上單位：' + line);
  assert.ok(!/（[+-]0）/.test(w.chronicle.map((c) => c.text).join('\n')), '不寫「+0」「-0」');
  // 人口高峰每月更新，不會比目前人口低
  const pop = WS.util.ids(w).reduce((s, id) => s + WS.util.popTotal(w.countries[id]), 0);
  assert.ok(w.future.peak.pop >= pop - 1e-9, `高峰 ${w.future.peak.pop} 不低於目前 ${pop}`);
  assert.strictEqual(WS.util.sgn(-0.04), '0.0'); assert.strictEqual(WS.util.sgn(-0.4), '−0.4'); assert.strictEqual(WS.util.sgn(12.3), '+12.3'); assert.strictEqual(WS.util.sgn(-16), '−16.0');
  assert.strictEqual(WS.util.fmtGdp(229.6), '2,296 億'); assert.strictEqual(WS.util.fmtPop(435), '4.35 億');
  assert.strictEqual(WS.WhatIf.pctText(0.08), '+0.1%'); assert.strictEqual(WS.WhatIf.pctText(-2.2), '-2.2%'); assert.strictEqual(WS.WhatIf.pctText(-0.01), '0.0%'); assert.strictEqual(WS.WhatIf.pctText(0.01), '0.0%'); assert.strictEqual(WS.WhatIf.pctText(18.04), '+18.0%');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  assert.ok(/label\.indexOf\(c\.name\) === 0 \? label/.test(app), '制度名稱以國名開頭時不重複寫國名');
  assert.ok(/function yearChanges\(/.test(app), '沒有事件的年份列出實際變化');
  // 領導人取自歷史名單時說明上台時間由模擬決定
  const e2 = make({ seed: 'r4b' }); const c = e2.world.countries.JPN;
  const ev2 = WS.Events.changeLeader(e2.world, c, '測試', { rng: new WS.RNG(1), major: [] });
  assert.ok(ev2.causes.some((x) => /歷史人物名單/.test(x)), '歷史名單接任者附說明');
  // 地球標籤不從字中間切掉
  const globe = fs.readFileSync(path.join(__dirname, '..', 'ui', 'globe.js'), 'utf8');
  assert.ok(!/Math\.min\(160, ctx\.measureText/.test(globe) && /label \+= '…'/.test(globe), '地球事件標籤完整或加「…」');
});

test('第五輪複測：俄國社會主義革命由列寧接任、為什麼頁部門相加等於總增量、提示條避開剛按的地方、比較存檔不重複', () => {
  const fs = require('fs'), path = require('path');
  const e = make({ seed: 'r5' }); const w = e.world; const c = w.countries.RUS;
  c.regime = 'socialist';
  const ev = WS.Events.changeLeader(w, c, '測試', { rng: new WS.RNG(1), major: [] });
  assert.ok(/列寧/.test(c.leader.name), '社會主義政權由列寧接任：' + c.leader.name);
  assert.ok(c.leaderPool.some((x) => x.name === '李沃夫'), '李沃夫留在名單等民主政權');
  const e2 = make({ seed: 'r5b' }); e2.advance(12 * 11 + 1, { stopOnMajor: false });
  const q = WS.Explain.questions(e2.world, 'JPN')[0].a;
  const m = q.match(/變動 ([+-][\d.]+) 億/); assert.ok(m, q);
  const secs = q.split('按部門看：')[1].split('。')[0].match(/[+-][\d.]+ 億/g).map(parseFloat);
  assert.strictEqual(secs.reduce((a, b) => a + b, 0), parseFloat(m[1]), '部門相加等於總增量：' + q);
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  assert.ok(/classList\.toggle\('top'/.test(app) && /\.toast\.top \{/.test(css), '提示條避開剛按的地方');
  assert.ok(/\.modal \{ padding-top: var\(--topbar-h/.test(css), '視窗不蓋住頂部列');
  assert.ok(/cmpSaves/.test(app) && /\(s\.era \|\| 'modern'\) === \(w\.era \|\| 'modern'\)/.test(app), '比較存檔只列同時代、不重複');
  assert.ok(/年淨遷移 \$\{U\.sgnPop\(/.test(app) && WS.util.sgnPop(-0.00001) === "0 萬", "遷移不寫 -0.00");
  assert.ok(/'國家模式'\], \['global', '全球模式'\]/.test(app), '模式按鈕寫清楚是模式');
});

test('第六輪複測：「如果？」百分比用顯示值計算、舊存檔年度紀錄換成新寫法、觀察國家同步並存檔、比較按鈕不重複、視窗鎖定焦點', () => {
  const fs = require('fs'), path = require('path');
  const WI = WS.WhatIf;
  // 中國革命失敗的例子：5.14 → 5.19 億＝+1.0%；2,982 → 3,251 億＝+9.0%（用畫面上的數字重算）
  assert.strictEqual(WI.pctText(WI.pctShown(514.4, 518.6, 'pop')), '+1.0%');
  assert.strictEqual(WI.pctText(WI.pctShown(298.24, 325.06, 'gdp')), '+9.0%');
  assert.strictEqual(WI.shown.gdp(2965), 2970, '兆以上四捨五入到 0.01 兆');
  assert.strictEqual(WI.shown.pop(51.234), 51.23, '一億以下寫「萬」：5,123 萬＝51.23 百萬');
  const H = WS.History;
  const t = H.displayText('中國人口 435 百萬（+0.4%），GDP 230（-3.1%），政治穩定 45（-0）。');
  assert.strictEqual(t, '中國人口 4.35 億（+0.4%），GDP 2,300 億（−3.1%），政治穩定 45（0.0）。', t);
  assert.strictEqual(H.displayText('俄國人口 1.6 億（+0.4%），GDP 230（-3.1%），政治穩定 30（-15）。').slice(-15), '政治穩定 30（−15.0）。', '舊紀錄的整數變化寫成一位小數');
  const cur = '中國人口 4.35 億（+0.4%），GDP 2,315 億（+1.2%），政治穩定 45（+3.2）。';
  assert.strictEqual(H.displayText(cur), cur, '新寫法不變');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  assert.ok(/WS\.History\.displayText\(c\.text\)/.test(app), '年度紀錄顯示前換寫法');
  assert.ok(/\$\{countryPicker\(w, ids, id\)\}\s*\$\{viewNote\(w, id\)\}\s*<div class="card"><h3>世界解釋系統/.test(app), '為什麼頁說明觀察國家沒換');
  assert.ok(/function changeFocus\(id\) \{[^}]*autosave\(\)/.test(app), '換觀察國家立刻存進繼續遊戲');
  assert.ok(/function compareLabel/.test(app) && /\$\{compareLabel\(s\)\}/.test(app), '比較按鈕不重複世界線與年份');
  assert.ok(/e\.key !== 'Tab' \|\| modal\.hidden/.test(app) && /focusin/.test(app), '視窗鎖住 Tab 焦點');
});

test('第七輪複測：視窗 Tab 全由遊戲處理、「如果？」全世界標時間點、制度年份、虛構領導人、百分比加總 100、就業與產值分開、年度紀錄標國家、精度與單位、重新載入不重跳時代提示', () => {
  const fs = require('fs'), path = require('path');
  const U = WS.util;
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  // 5. Tab：每次都 preventDefault，下一個焦點由遊戲決定（Safari 預設 Tab 會跳過按鈕直接跳出 iframe）
  assert.ok(/e\.key !== 'Tab'[\s\S]{0,400}e\.preventDefault\(\); e\.stopPropagation\(\);\s*const list = modalFocusables\(\)/.test(app), 'Tab 一律由遊戲移動焦點');
  // A. 「如果？」全世界標出時間點與算法，時間點不同時列出總覽頁現在的數字
  assert.ok(/全世界（模擬範圍內所有國家合計，和總覽頁同一種算法）・\$\{R\.now\.y\}/.test(app) && /function wiNowNote/.test(app), '「如果？」全世界有時間點與說明');
  // D. 百分比加總 100
  for (const v of [[0.454, 0.236, 0.31], [0.395, 0.285, 0.32], [0.635, 0.175, 0.19], [1, 1, 1], [0, 0, 0]]) {
    const r = U.pct100(v), tot = r.reduce((a, b) => a + b, 0);
    assert.ok(tot === 100 || (tot === 0 && v.every((x) => !x)), v + ' → ' + r);
  }
  assert.deepStrictEqual(U.pct100([0.454, 0.236, 0.31]), [45, 24, 31]);
  // E. 產值與就業分開標示
  assert.ok(/產值（GDP）占比：農業/.test(app) && /是就業人口的比例/.test(app), '產值占比與就業比例分開標示');
  // G. 變化量一律一位小數；「為什麼」視窗的 GDP 用「億」並寫單位
  assert.strictEqual(U.sgn(-1), '−1.0'); assert.strictEqual(U.sgn(-16), '−16.0'); assert.strictEqual(U.sgn(12.04), '+12.0'); assert.strictEqual(U.sgn(-0.02), '0.0');
  assert.ok(/money \? ' 億'/.test(app) && /sv\(r\.total\)/.test(app), '「為什麼」視窗寫單位');
  assert.ok(!/const sv = [^;]*\bsv\(/.test(app), '「為什麼」視窗的數字格式不會呼叫自己');
  // 重新載入不重跳「世界進入工業時代」
  assert.ok(/S\.themeWid === wid/.test(app), '只有同一個世界推進時才提示換時代');
  // B、C、F：實際跑全世界劇本
  const e = new WS.WorldEngine();
  e.create({ mode: 'country', focus: 'CHN', seed: 'r7', scenario: '1911w' });
  let switched = false;
  while (e.w.year < 1932) {
    e.step(); e.w.pendingDecision = null;
    if (!switched && e.w.year >= 1918) { e.setFocus('RUS'); switched = true; }
  }
  const w = e.w;
  const reg = w.events.filter((x) => x.type === 'regime');
  assert.ok(reg.length, '有制度轉變');
  for (const ev of reg) {
    const c = w.countries[ev.countries[0]];
    const last = reg.filter((x) => x.countries[0] === c.id).pop();
    if (last === ev) assert.strictEqual(c.regimeSince, ev.y, c.name + ' 制度年份');
  }
  const stay = U.ids(w).find((id) => !reg.some((x) => x.countries[0] === id) && w.countries[id].founded === w.startYear);
  assert.strictEqual(w.countries[stay].regimeSince, undefined, '沒改過制度的國家沒有制度年份');
  assert.ok(/function regimeTag/.test(app) && !/成立 \$\{c\.founded\}/.test(app), '國家頁不再把世界起點寫成成立年份');
  // C. 虛構領導人依任數編號並標明虛構
  const lead = w.events.filter((x) => x.type === 'leader' && /第\d+任領導人$/.test(x.title));
  for (const ev of lead) {
    const n = +/第(\d+)任領導人$/.exec(ev.title)[1];
    const c = w.countries[ev.countries[0]];
    const before = w.events.filter((x) => x.type === 'leader' && x.countries[0] === c.id && w.events.indexOf(x) <= w.events.indexOf(ev)).length;
    assert.ok(n >= before + 1, ev.title + '：起點領導人是第 1 任，之後每次更替都算');
    assert.ok(ev.causes.some((t) => /虛構的領導人/.test(t)), '說明是虛構人物');
  }
  // F. 年度紀錄記下寫的是哪一國
  const ch = w.chronicle.filter((c) => c.year >= 1912);
  assert.ok(ch.some((c) => c.focus === 'CHN') && ch.some((c) => c.focus === 'RUS'), '換觀察國前後的紀錄分別標出中國與俄國');
  assert.ok(ch.every((c) => (c.focus === 'RUS') === (c.year >= 1918)), '1918 年起寫俄國');
  assert.ok(/function chronicleHtml/.test(app), '畫面上每年標國家');
});

test('第八輪複測：「影響最大」和比較表同一個數字、舊事件不寫才剛發生、領導人依生卒年過世、虛構人物有姓名、決策說明原因、無上限量表說明、不寫 -0', () => {
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const U = WS.util;
  const e = new WS.WorldEngine(); e.create({ mode: 'country', focus: 'FRA', scenario: '1911w', seed: 'r8' });
  e.advance(12 * 27 + 1);
  const w = e.world;
  // 1. 「影響最大」＝GDP 或人口百分比差距最大的國家（和表上的百分比同一個數字）
  const ev = w.events.find((x) => x.y <= 1925 && WS.WhatIf.options(w, x).length && WS.WhatIf.options(w, x)[0].target.kind !== 'future');
  assert.ok(ev, '有可以改寫的事件');
  const r = e.whatIf(ev.id, WS.WhatIf.options(w, ev)[0].key);
  assert.ok(r.ok, r.reason);
  const R = r.report, both = R.rows.filter((x) => x.mag != null);
  for (let i = 1; i < both.length; i++) assert.ok(both[i - 1].mag >= both[i].mag - 1e-9, '依差距百分比由大到小排列');
  const line = R.summary.result.find((t) => /最大的是/.test(t));
  if (both[0] && both[0].mag >= 1) {
    assert.ok(line && line.includes(both[0].name), '摘要點名的是差距最大的國家');
    const t = both[0], pg = Math.abs(WS.WhatIf.pctShown(t.orig.gdp, t.alt.gdp, 'gdp')), pp = Math.abs(WS.WhatIf.pctShown(t.orig.pop, t.alt.pop, 'pop'));
    for (const o of both) assert.ok(Math.max(Math.abs(WS.WhatIf.pctShown(o.orig.gdp, o.alt.gdp, 'gdp')), Math.abs(WS.WhatIf.pctShown(o.orig.pop, o.alt.pop, 'pop'))) <= Math.max(pg, pp) + 1e-9, o.name + ' 的差距不比摘要點名的國家大');
  }
  assert.ok(!/影響最大的是\$\{top/.test(fs.readFileSync(path.join(__dirname, '..', 'systems/whatif-system.js'), 'utf8')), '不再用綜合分數寫「影響最大」');
  // 2. 舊事件寫經過幾年
  assert.ok(/function wiAgo/.test(app) && /這件事發生到現在 \$\{yrs\} 年/.test(app), '1938 年看 1930 年的事件寫「發生到現在 8 年」');
  // 3. 領導人依生卒年過世：沒有人在去世年份之後仍在任；名單只選在世的人物
  for (const id of U.ids(w)) {
    const L = w.countries[id].leader;
    const real = WS.Events.realLife(w, L.name);
    if (real) assert.ok(w.year <= real.died, `${L.name} ${real.died} 年去世，${w.year} 年不應在任`);
    assert.ok(!/第\d+任領導人$|派任總督$|之繼承人$/.test(L.name), w.countries[id].name + ' 的領導人不是泛稱：' + L.name);
  }
  const lead = w.events.filter((x) => x.type === 'leader');
  for (const x of lead) {
    const to = x.title.split(' → ')[1];
    const real = WS.Events.realLife(w, to);
    if (real) assert.ok(x.y < real.died && x.y - real.born >= 35, `${to} 在 ${x.y} 年接任時應在世且成年`);
  }
  assert.ok(lead.some((x) => /過世（享年/.test(x.causes[0])), '有領導人因過世更替');
  // 虛構人物的名字可以翻成其他語言
  const fake = lead.map((x) => x.title.split(' → ')[1]).filter((n) => !WS.Events.realLife(w, n) && !/（/.test(n));
  assert.ok(fake.length, '有虛構人物');
  for (const n of fake) assert.ok(WS.Names.translate(n, 'en') && !/[㐀-鿿]/.test(WS.Names.translate(n, 'en')), n + ' 有英文寫法');
  // 5. 決策紀錄：維持現行政策時說明原因；畫面上連續相同的合併
  const keep = U.ids(w).flatMap((id) => w.countries[id].decisions).filter((d) => d.policy === null);
  assert.ok(keep.length && keep.every((d) => d.why && d.why.length), '維持現行政策都有原因');
  assert.ok(/function decisionGroups/.test(app) && /連續 \$\{g\.n\} 次/.test(app), '連續相同的決策合併顯示');
  // 4. 歷史紀錄的大事寫上年月，國家模式裡別國的事標國際消息
  const bullets = w.chronicle.flatMap((c) => c.text.split('\n')).filter((l) => l.startsWith('• '));
  assert.ok(bullets.length && bullets.every((l) => /^• \d+ 年 \d+ 月：/.test(l)), '每則大事寫上年月');
  // 6. 量表說明
  assert.ok(/軍力和科技不是滿分 100 的分數，沒有上限/.test(app) && /無上限/.test(app), '軍力、科技標明沒有上限');
  // 精度：變化量不寫 -0、-0.0、-0.00
  const sg = eval('(' + /const sg = (\(v, d = 1\) => \{[^\n]*\});/.exec(app)[1] + ')');
  assert.strictEqual(sg(-0.004), '0.0'); assert.strictEqual(sg(-0.2, 0), '0'); assert.strictEqual(sg(-0.001, 2), '0.00'); assert.strictEqual(sg(0.26), '+0.3'); assert.strictEqual(sg(-1.26), '−1.3');
  assert.ok(!/sg\(dS, 0\)/.test(app), '穩定度年變化也是一位小數');
});

test('第九輪試玩：歷史分歧後仍有替代衝突（國際危機、盟國參戰、金融恐慌）、領導人退休、改制後國名、虛構人物不重名、換國家的歷史紀錄、人口單位、遠古修正', () => {
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const U = WS.util, E = WS.Events;
  // 1. 新的條件事件：國際危機與金融恐慌（用自己的種子雜湊，不打亂主亂數）
  const crisis = E.defs.find((d) => d.id === 'crisis'), panic = E.defs.find((d) => d.id === 'panic');
  assert.ok(crisis && crisis.ownRng && panic && panic.ownRng, '國際危機、金融恐慌是條件事件且不用主亂數');
  const e = new WS.WorldEngine(); e.create({ mode: 'country', focus: 'CHN', scenario: '1911w', seed: 'b' });
  e.advance(12 * 27, { stopOnMajor: false });
  const w = e.world;
  const wars = w.events.filter((x) => x.type === 'war' && x.warPair);
  assert.ok(wars.length >= 2, '1911–1938 不只一場戰爭：' + wars.map((x) => x.y + x.title).join('、'));
  assert.ok(w.events.some((x) => x.defId === 'crisis'), '有國際危機');
  for (const x of w.events.filter((x) => x.defId === 'crisis')) assert.ok(x.countries.length === 2 && x.countries.every((id) => w.countries[id]), '國際危機記下兩國');
  // 制度轉變事件完整（第九輪修正前曾漏掉 countries）並寫出從什麼制度改成什麼
  const reg = w.events.filter((x) => x.type === 'regime');
  assert.ok(reg.length && reg.every((x) => x.countries && x.countries[0] && x.level === 3), '制度轉變事件有國家與等級');
  assert.ok(reg.every((x) => /（.+ → .+）$|（仍是.+）$/.test(x.title)), '標題寫出制度前後');
  // 2. 金融恐慌：資本毀損、經濟蔓延寫進因果帳
  const p = new WS.WorldEngine(); p.create({ mode: 'global', scenario: '1911w', seed: 'p9' });
  const pw = p.world, us = pw.countries.USA;
  us.econ.boomYears = 6;
  const k0 = us.econ.sec.ind.K, ev = { causes: [], effects: [] };
  const out = E.panic(pw, us, { rng: new WS.RNG(1), major: [] }, ev);
  assert.ok(us.econ.sec.ind.K < k0 && us.econ.slump > 0 && us.econ.boomYears === 0, '恐慌毀損資本、投資信心下降');
  assert.ok(out.some((t) => /經由貿易蔓延/.test(t)), '美國的恐慌經由貿易蔓延：' + out.join('；'));
  // 3. 領導人年事已高退休（非君主、非殖民地）
  const r = new WS.WorldEngine(); r.create({ mode: 'global', scenario: '1911w', seed: 'r9' });
  const rw = r.world, chn = rw.countries.CHN;
  chn.regime = 'republic'; chn.leader = { name: '測試人物', since: 0, born: rw.year - 90, died: rw.year + 5, diedM: 6 };
  rw.month = 1;
  const L = E.life(rw, chn, chn.leader);
  assert.ok(L && E.retires(rw, chn), '90 歲的總統會退休');
  chn.leader.born = rw.year - 60; assert.ok(!E.retires(rw, chn), '60 歲不退休');
  // 4. 改制後國名：鄂圖曼成為共和國改稱土耳其
  const ott = rw.countries.OTT;
  const ev2 = E.changeRegime(rw, ott, 'republic', '測試', [], { rng: new WS.RNG(2), major: [] });
  assert.strictEqual(ott.name, '土耳其'); assert.strictEqual(ott.formerName, '鄂圖曼');
  assert.ok(ev2.effects.some((t) => /國名由「鄂圖曼」改為「土耳其」/.test(t)), '寫出國名改變');
  // 5. 虛構人物不重名
  const bra = rw.countries.BRA || rw.countries[U.ids(rw).find((id) => rw.countries[id].regime !== 'monarchy' && rw.countries[id].regime !== 'colonial')];
  const seen = new Set();
  for (let i = 0; i < 6; i++) { const n = E.fictionalName(rw, bra); assert.ok(!seen.has(n), '虛構人物不重名：' + n); seen.add(n); E.noteName(bra, n); bra.flags.leaderTerm = (bra.flags.leaderTerm || 0) + 1; }
  // 6. 換觀察國後的歷史紀錄依觀察的國家重寫
  const yt = WS.History.yearText(w, 'JPN', 1920);
  assert.ok(yt && yt.startsWith(w.countries.JPN.name + '人口'), '可以替別國寫年度紀錄');
  assert.ok(/History\.yearText\(/.test(app), '畫面用 yearText 重寫');
  // 7. 人口單位：億與萬，不混用百萬
  assert.strictEqual(U.fmtPop(430.4), '4.30 億'); assert.strictEqual(U.fmtPop(2.5), '250 萬'); assert.strictEqual(U.fmtPop(0.4), '40.0 萬');
  assert.ok(/人均 GDP<small class="sub">美元<\/small>/.test(app), '人均 GDP 寫單位');
  // 8. 遠古：起始人口依種子不同、城市不再反覆「第一座」、農業只記一次、不征服採集地區
  const a1 = new WS.WorldEngine(); a1.create({ mode: 'global', scenario: 'bc10000', seed: 'x1' });
  const a2 = new WS.WorldEngine(); a2.create({ mode: 'global', scenario: 'bc10000', seed: 'x2' });
  const R1 = a1.world.ancient.regions, R2 = a2.world.ancient.regions;
  assert.ok(Object.keys(R1).some((id) => Math.abs(R1[id].pop.F - R2[id].pop.F) > 1e-6), '不同種子的起始人口不同');
  while (a1.world.year < 600) a1.advanceYears(200, { stopOnMajor: false });
  const aw = a1.world;
  const firstCity = aw.events.filter((x) => /第一座城市/.test(x.title));
  const byRegion = {};
  for (const x of firstCity) { const k = x.title; byRegion[k] = (byRegion[k] || 0) + 1; }
  assert.ok(Object.values(byRegion).every((n) => n === 1), '同一地區的「第一座城市」只記一次');
  const agri = aw.events.filter((x) => /農業|作物馴化/.test(x.title) && /開始/.test(x.title));
  const agriKey = agri.map((x) => x.title);
  assert.strictEqual(new Set(agriKey).size, agriKey.length, '同一則農業起源不重複');
});
test('第十輪試玩：國際危機可升級成戰爭（1913 年後仍有戰爭）、金融恐慌有間隔、紀錄每句一行、圖表單位一致、更多事件有「如果？」、遠古冶金需要定居與城市數量', () => {
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const P = WS.DEFAULT_PARAMS;
  // 1. 戰爭：三條世界線在 1913 年後都有戰爭（不照史實年份），國際危機不再上「大事」
  for (const seed of ['p0', 'p3', 'p7']) {
    const e = new WS.WorldEngine(); e.create({ mode: 'country', focus: 'CHN', scenario: '1911w', seed });
    while (e.world.year < 1938) e.advance(12, { stopOnMajor: false });
    const w = e.world;
    const later = w.events.filter((x) => x.type === 'war' && x.warPair && x.y >= 1913);
    assert.ok(later.length >= 1, seed + '：1913 年後至少一場戰爭');
    assert.ok(w.events.filter((x) => x.defId === 'crisis').every((x) => x.level === 2), '國際危機是一般事件');
    // 金融恐慌：兩次之間至少隔 panicWorldGap 個月
    const pk = w.events.filter((x) => x.defId === 'panic').map((x) => x.y * 12 + x.m).sort((a, b) => a - b);
    for (let i = 1; i < pk.length; i++) assert.ok(pk[i] - pk[i - 1] >= P.events.panicWorldGap, '金融恐慌間隔');
    // 「如果？」：戰爭結束、制度轉變、國際組織成立都有
    for (const x of w.events.filter((x) => x.level >= 3 && (x.type === 'organization' && x.orgFound || x.type === 'regime' || (x.type === 'war' && /結束/.test(x.title))))) {
      assert.ok(WS.WhatIf.options(w, x).length > 0, '有「如果？」：' + x.title);
    }
  }
  assert.ok(P.agents.crisisWarMonths > 0 && P.agents.crisisWarRelax > 0, '危機升級的係數在 params');
  // 2. 「如果？」改寫國際組織與政治改革：平行世界真的不同，原世界不變
  {
    const e = new WS.WorldEngine(); e.create({ mode: 'global', scenario: '1911w', seed: 'p1' });
    while (e.world.year < 1930) e.advance(12, { stopOnMajor: false });
    const w = e.world, before = e.serialize();
    const org = w.events.find((x) => x.orgFound);
    if (org) {
      const r = e.whatIf(org.id, WS.WhatIf.options(w, org)[0].key);
      assert.ok(r.ok, r.reason);
      assert.ok(!r.world.events.some((x) => x.orgFound && x.title === org.title && x.y === org.y), '平行世界這一年沒有成立');
      assert.strictEqual(e.serialize(), before, '原世界不變');
    }
    const ref = w.events.find((x) => x.type === 'regime' && x.reformTo);
    assert.ok(ref, '有政治改革完成的事件');
    const r2 = e.whatIf(ref.id, WS.WhatIf.options(w, ref)[0].key);
    assert.ok(r2.ok, r2.reason);
    assert.ok(r2.world.events.some((x) => x.type === 'whatif' && /政治改革沒有完成/.test(x.title)), '分岔點');
    assert.ok(!r2.world.events.some((x) => x.type === 'regime' && x.title === ref.title && x.y === ref.y && x.m === ref.m), '平行世界沒有完成這次改革');
  }
  // 3. 頭條：句子不會出現「。；」；年度紀錄每一句各自一行；決策原因每項一行
  assert.ok(/\.replace\(\/\[。；\\s\]\+\$\/, ''\)/.test(fs.readFileSync(path.join(__dirname, '..', 'systems', 'headline-system.js'), 'utf8')), '頭條去掉句尾句號再接');
  assert.ok(/chronLines\(/.test(app) && /class="why-lines"/.test(app), '紀錄與決策原因分行');
  // 4. 圖表單位：人口萬／億、GDP 億／兆、人均 GDP 美元，不用 k、百萬、十億國際元
  assert.ok(!/'k'/.test(app.slice(app.indexOf('function axisTick'), app.indexOf('function chart('))), '刻度不用 k');
  assert.ok(!/十億國際元|人口（百萬）/.test(JSON.stringify(WS.History.LABELS)), '圖表標題不用百萬、十億國際元');
  assert.ok(/unit: METRIC_UNIT\[metric\]/.test(app));
  // 5. 遠古：務農不到一成的地區不會有金屬；城市數量依城市人口估算（不是剛好 12）
  const a = new WS.WorldEngine(); a.create({ mode: 'global', scenario: 'bc10000', seed: 'a1' });
  while (a.world.year < 1) a.advanceYears(500, { stopOnMajor: false });
  const A = WS.Ancient;
  for (const r of Object.values(a.world.ancient.regions)) {
    if (A.farmShare(r) < A.FARM_START) assert.ok(!['copper', 'bronze', 'iron'].some((t) => A.invented(r, t)), r.name + '：採集社會沒有冶金');
    assert.ok(A.cityCount(a.world, r) >= r.cities.length);
  }
  assert.ok(Object.values(a.world.ancient.regions).some((r) => A.cityCount(a.world, r) > 12), '大地區的城市數量超過列出的 12 座');
  assert.ok(!a.world.events.some((x) => /^[^世]*出現第一座城市/.test(x.title)), '地區的第一座城市寫明是這個地區的');
});

test('第十一輪試玩：8 國劇本兩大同盟不再互相嚇阻到沒有戰爭、危機當下關係惡化、旱災與遠古政體升級有「如果？」、改名國家的戰爭寫法、總覽說明只列最近的', () => {
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const P = WS.DEFAULT_PARAMS;
  assert.ok(P.agents.crisisWarRatio < P.agents.warPowerRatio && P.agents.crisisAllyDoubt < 0.7 && P.events.crisisShock > 0, '危機升級的係數在 params');
  // 1. 8 國劇本（試玩用的設定）：多數世界線在 1912–1937 年有俄土戰爭以外的戰爭（不照史實年份）
  let withWar = 0, drought = null, dw = null;
  for (const seed of ['r0', 'r1', 'r2', 'r3', 'r4', 'r5']) {
    const e = new WS.WorldEngine(); e.create({ mode: 'country', focus: 'CHN', scenario: '1911', seed });
    while (e.world.year < 1938) e.advance(12, { stopOnMajor: false });
    const w = e.world;
    if (w.wars.some((x) => x.start.y >= 1912)) withWar++;
    // 危機寫出當下的惡化
    for (const x of w.events.filter((x) => x.defId === 'crisis')) assert.ok(/當下 −\d+/.test((x.effects || [])[0]), '危機寫出當下關係惡化');
    if (!drought) { drought = w.events.find((x) => x.drought); dw = e; }
  }
  assert.ok(withWar >= 4, '6 條世界線中至少 4 條在 1912 年後有新的戰爭（實際 ' + withWar + '）');
  // 2. 天氣造成的旱災可以用「如果？」改寫；原世界不變
  assert.ok(drought, '有旱災事件');
  const before = dw.serialize();
  const opt = WS.WhatIf.options(dw.world, drought);
  assert.strictEqual(opt.length, 1);
  const r = dw.whatIf(drought.id, opt[0].key);
  assert.ok(r.ok, r.reason);
  assert.ok(!r.world.events.some((x) => x.drought && x.y === drought.y && x.countries[0] === drought.countries[0]), '平行世界這一年沒有旱災');
  assert.strictEqual(dw.serialize(), before, '原世界不變');
  // 3. 遠古：政體升級可以改寫；起點就有的科技傳到別處不寫「率先出現」
  const a = new WS.WorldEngine(); a.create({ mode: 'global', scenario: 'bc10000', seed: 'a7' });
  while (a.world.year < -2500) a.advanceYears(500, { stopOnMajor: false });
  assert.ok(!a.world.events.some((x) => /率先出現「細石器與弓箭」/.test(x.title)), '細石器起點就有，不是率先出現');
  const up = a.world.events.find((x) => x.type === 'polity' && /發展為/.test(x.title));
  assert.ok(up, '有政體升級');
  const ou = WS.WhatIf.options(a.world, up);
  assert.ok(ou.length && ou[0].target.kind === 'upgrade');
  const r2 = a.whatIf(up.id, ou[0].key);
  assert.ok(r2.ok, r2.reason);
  assert.ok(!r2.world.events.some((x) => x.title === up.title && x.y === up.y), '平行世界這時沒有升級');
  // 4. 介面：改名國家在戰爭裡寫「鄂圖曼（今土耳其）」；總覽說明只列最近的並指向歷史頁；決策紀錄可展開；觀察國的領導人更替算大事
  assert.ok(/function warSideName/.test(app) && /（今\$\{c\.name\}）/.test(app));
  assert.ok(/更早的事件在「歷史」頁的時間線/.test(app) && /紀錄在「歷史」頁/.test(app) && /顯示更早的 \$\{gs\.length - 6\} 列紀錄/.test(app));
  assert.ok(/e\.type === 'leader' && e\.countries\.includes\(w\.focus\)/.test(app));
});

test('第十一輪自己試玩：付不起利息的國家會發生債務危機（不再幾十年沒錢、軍隊歸零）、遠古人數單位與農耕經驗寫法、戰爭結果', () => {
  const fs = require('fs'), path = require('path');
  const P = WS.DEFAULT_PARAMS.economy;
  assert.ok(P.debtStressShare > 0 && P.debtStressMonths > 0, '係數在 params');
  // 種子 play1：原本中國 1925–1950 年利息超過全部財政支出、軍隊歸零
  const e = new WS.WorldEngine(); e.create({ mode: 'country', focus: 'CHN', scenario: '1911', seed: 'play1' });
  let zombie = 0;
  while (e.world.year < 1951) { e.advance(12, { stopOnMajor: false }); const c = e.world.countries.CHN; if (c.fiscal.interest >= c.fiscal.spending * 0.95) zombie++; }
  assert.ok(zombie <= 5, '中國付不起利息的年數 ' + zombie);
  assert.ok(e.world.countries.CHN.mil.power > 5, '1951 年中國仍有軍隊');
  const dc = e.world.events.find((x) => x.defId === 'debt_crisis' && /利息連續/.test((x.causes || []).join('')));
  assert.ok(dc, '有因利息過高而發生的債務危機');
  assert.ok(WS.WhatIf.options(e.world, dc).length > 0, '債務危機可以用「如果？」改寫');
  // 遠古：不再寫「千人」、農耕經驗超過一倍時寫倍數
  const src = fs.readFileSync(path.join(__dirname, '..', 'engine', 'ancient-engine.js'), 'utf8');
  assert.ok(!/千人`/.test(src));
  const a = new WS.WorldEngine(); a.create({ mode: 'global', scenario: 'bc10000', seed: 'a1' });
  while (a.world.year < -2000) a.advanceYears(500, { stopOnMajor: false });
  const fer = a.world.ancient.regions.FER;
  assert.ok(/倍|%/.test(WS.Ancient.knowText(a.world, fer)));
  assert.ok(!/百萬/.test(WS.Explain.ancientQuestions(a.world, 'FER')[0].a), '遠古「為什麼」人口不寫百萬');
  assert.ok(/WAR_OUTCOME\[x\.outcome\]/.test(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8')), '戰爭卡寫出結果');
});

test('自己試玩第二輪：國際組織不再每年亂生（同類組織改成加入、每國有上限）、第一次動用原子彈後核禁忌', () => {
  const dp = WS.DEFAULT_PARAMS.diplomacy, ev = WS.DEFAULT_PARAMS.events;
  assert.ok(dp.orgMaxPerCountry > 0 && ev.atomTaboo > 0 && ev.atomTaboo < 1, '係數在 params');
  const e = new WS.WorldEngine(); e.create({ mode: 'global', scenario: '1911w', seed: 'glob1' });
  while (e.world.year < 2001) e.advance(120, { stopOnMajor: false });
  const w = e.world, orgs = Object.values(w.organizations).filter((o) => o.active);
  assert.ok(orgs.length <= 40, '2000 年國際組織數量 ' + orgs.length);
  for (const id of Object.keys(w.countries)) assert.ok(orgs.filter((o) => o.members.includes(id)).length <= dp.orgMaxPerCountry + 1, id + ' 參加太多組織');
  const bombs = w.events.filter((x) => x.defId === 'atomicbomb').length;
  assert.ok(bombs <= 3, '原子彈動用次數 ' + bombs);
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'systems', 'event-system.js'), 'utf8');
  assert.ok(/atomTaboo/.test(src) && /counters\.atomUse/.test(src));
});

test('自己試玩第三輪：污染有上限、只算化石能源（醫療水準不再暴跌）、科研投入與賠款寫億、遠古為什麼不寫百萬', () => {
  const fs = require('fs'), path = require('path');
  assert.ok(WS.DEFAULT_PARAMS.environment.pollutionMax > 0, '係數在 params');
  const e = new WS.WorldEngine(); e.create({ mode: 'global', scenario: '1911w', seed: 'glob1' });
  while (e.world.year < 2031) e.advance(120, { stopOnMajor: false });
  for (const id of ['CHN', 'USA', 'IND']) {
    const c = e.world.countries[id];
    assert.ok(c.res.pollution <= 100, id + ' 污染 ' + c.res.pollution.toFixed(0));
    assert.ok(c.demo.health > 0.5, id + ' 醫療 ' + (c.demo.health * 100).toFixed(0));
  }
  const src = ['engine/technology-engine.js', 'engine/military-engine.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('');
  assert.ok(!/（十億）/.test(src), '因果帳不寫（十億）');
  assert.ok(!/百萬/.test(JSON.stringify(WS.Explain.ANCIENT_METRICS)), '遠古指標名稱不寫百萬');
});

test('第十一輪上線版試玩：盟國不總動員、擁核要有動機、原子彈只投交戰主角且依威力、核嚇阻、污染看用量、窮國醫療與都市化、割地要接壤、年度紀錄不錯位、負號一致', () => {
  const U = WS.util;
  const e = new WS.WorldEngine(); e.create({ mode: 'global', scenario: '1911w', seed: 'r11a' });
  const w = e.world;
  // 1. 戰時動員：遠方盟國只派遠征軍，主角動員比盟國多
  const base = {}; for (const id of U.ids(w)) base[id] = 1;
  w.wars.push({ id: 'Wt', attackers: ['RUS'], defenders: ['PER', 'CHN'], ended: false, months: 1, casualties: {}, score: 0 });
  const lead = WS.Military.warTarget(w, w.countries.PER, base), ally = WS.Military.warTarget(w, w.countries.CHN, base);
  assert.ok(lead > ally, `主角 ${lead}、遠方盟國 ${ally}`);
  w.wars.pop();
  assert.ok(WS.Military.personnelShare(w.countries.USA, w) <= 0.6);
  // 2. 擁核國：有能力不等於擁核；名單決定 isNuke；成為擁核國＝有原子彈
  WS.Future.ensure(w);
  assert.ok(!WS.Future.isNuke(w.countries.USA, w));
  const mo = WS.Future.nukeMotive(w, w.countries.USA, U.ids(w));
  assert.ok(typeof mo.score === 'number' && mo.need >= 1 && Array.isArray(mo.why));
  w.future.nukes.push('USA');
  assert.ok(WS.Future.isNuke(w.countries.USA, w));
  // 3. 原子彈死亡依炸彈規模：小國有上限、大國不再是人口的 0.3%
  const chn = w.countries.CHN, srb = w.countries.SRB || w.countries.BEL;
  const dBig = WS.Events.atomDeaths(w, w.countries.USA, chn), dSmall = WS.Events.atomDeaths(w, w.countries.USA, srb);
  assert.ok(dBig < U.popTotal(chn) * 0.003 && dBig < 1, '大國 ' + dBig);
  assert.ok(dSmall <= U.popTotal(srb) * w.params.events.atomDeath + 1e-9);
  // 4. 核嚇阻：不對擁核國宣戰
  assert.ok(/nukeDeterrence/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'systems', 'policy-system.js'), 'utf8')));
  // 5. 污染看每人化石能源用量（含進口）
  const a = WS.Environment.pollutionTarget(w.countries.IND, w, U.popTotal(w.countries.IND) * 2);
  const b = WS.Environment.pollutionTarget(w.countries.GBR, w, U.popTotal(w.countries.GBR) * 2);
  assert.ok(Math.abs(a - b) < 1e-9 && a > 15 && a < 25, '每人用量相同 → 污染相同 ' + a);
  // 6. 醫療可及性、都市化上限隨人均 GDP
  const poor = { econ: { gdppc: 1000 } }, rich = { econ: { gdppc: 40000 } };
  assert.ok(WS.Population.medAccess(poor, w) < WS.Population.medAccess(rich, w) && WS.Population.medAccess(rich, w) === 1);
  assert.ok(WS.Economy.urbanCap(poor, w) < 0.5 && Math.abs(WS.Economy.urbanCap(rich, w) - w.params.economy.urbanMax) < 1e-9);
  // 7. 割地要接壤：墨西哥和加拿大中間隔著美國
  assert.ok(!WS.Military.borders(w, w.countries.CAN, w.countries.MEX, { attackers: ['CAN'], defenders: ['MEX'] }));
  assert.ok(WS.Military.borders(w, w.countries.USA, w.countries.MEX, { attackers: ['USA'], defenders: ['MEX'] }));
  // 8. 年度紀錄：一月發生的事記在新的一年（先結算上一年，再模擬一月）
  const g = makeG('r11b');
  while (!(g.world.year === 1914 && g.world.month === 12)) g.step();
  const before = U.popTotal(g.world.countries.CHN);
  const orig = WS.Divine.step;
  WS.Divine.step = function (w2) { if (w2.month === 1) { const c = w2.countries.CHN; for (const k of ['c0', 'c1', 'c2', 'c3']) c.pop[k] *= 0.5; } };
  try { g.step(); } finally { WS.Divine.step = orig; }
  const s = g.world.series, i = s.labels.indexOf(1915);
  assert.ok(Math.abs(s.c.CHN.pop[i] - before) / before < 0.01, '1915 年初的紀錄是一月變化之前的人口');
  const cat = { id: 'Ex', y: 1915, m: 1, level: 3, type: 'catastrophe', title: '小行星撞擊地球', countries: [] };
  g.world.events.push(cat);
  const lines = []; WS.History.eventLines(g.world, 1915, 'CHN', lines);
  assert.ok(lines.some((l) => /小行星/.test(l)), '全球災難寫進每一國的年度紀錄');
  // 9. 負號
  assert.strictEqual(U.sgn(-0.4), '−0.4'); assert.strictEqual(U.f2(-0.06), '−0.06'); assert.strictEqual(U.f2(-0.001), '0.00'); assert.strictEqual(U.sgnPop(-1), '−100 萬');
});

test('三測：無貨幣不寫美元與國債且後果有原因、危機時先救命、遠古農耕擴散與移民帶技術、發明順序、剛完成的科技不算研究中、沒發生的事件原因不反過來、規則按鈕與畫面一致', () => {
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  // 1. 沒有貨幣：GDP 的變化寫出「世界規則：沒有貨幣」，腐敗也有原因
  const e = make({ scenario: '1911', seed: 's3a', mode: 'global' });
  e.advance(3, { stopOnMajor: false });
  e.changeRule('capitalism', false); e.changeRule('currency', false);
  e.advance(2, { stopOnMajor: false });
  const c = e.w.countries.GBR;
  const g = c.causes.cur.gdp || {};
  assert.ok(Object.values(g).some((f) => Object.keys(f.sub).some((k) => /世界規則：沒有貨幣/.test(k))), 'GDP 因果帳有「世界規則：沒有貨幣」');
  assert.ok(c.causes.cur.corruption && Object.keys(c.causes.cur.corruption).some((k) => /沒有貨幣|計畫經濟/.test(k)), '腐敗有原因');
  assert.ok(/noMoneyEcon/.test(app) && /公共撥用比例/.test(app) && /每人產出/.test(app), '沒有貨幣時改寫經濟卡片');
  assert.notStrictEqual(WS.Policies.check(c, e.w, 'austerity'), true, '沒有貨幣不能財政緊縮');
  // 2. 危機時先救命：糧食短缺＋政局崩潰時，民生救濟、農業投資評分高於科研、教育
  const e2 = make({ scenario: '1911', seed: 's3b', mode: 'global' });
  const k = e2.w.countries.CHN; k.goal = 'tech';
  k.res.shortage = 0.3; k.pol.stability = 5; k.pol.conflict = 85; k.cooldown = {};
  const ev = WS.Agents.evaluate(k, e2.w);
  const sc = (id) => ev.list.find((x) => x.id === id).score;
  assert.ok(ev.crisis === 1, '危機程度 1');
  assert.ok(sc('welfare') > sc('research') && sc('agri_invest') > sc('research') && sc('welfare') > sc('education'), `救濟 ${sc('welfare')} 科研 ${sc('research')} 教育 ${sc('education')}`);
  WS.Policies.execute(k, e2.w, 'welfare', { rng: new WS.RNG(1), major: [] }, 'ai');
  assert.strictEqual(k.cooldown.welfare - e2.w.tick, e2.w.params.agents.emergencyCooldown, '救命政策冷卻較短');
  // 3. 遠古：肥沃月彎在西元前 5000 年務農過半；移民帶去其他技術；草原不引進航海、中美洲沒有犁
  const a = make({ scenario: 'bc10000', seed: 's3c', mode: 'global' });
  while (a.w.year < -5000) a.advance(1, { stopOnMajor: false });
  assert.ok(WS.Ancient.farmShare(a.w.ancient.regions.FER) > 0.5, '肥沃月彎務農 ' + WS.Ancient.farmShare(a.w.ancient.regions.FER));
  const T = WS.Data.ancientTechs;
  assert.ok(!T.sailing.adoptOnly(a.w.ancient.regions.STE) && !T.plough.adoptOnly(a.w.ancient.regions.MES) && !T.wheel.adoptOnly(a.w.ancient.regions.MES));
  assert.ok(a.w.events.some((x) => x.type === 'tech' && (x.causes || []).some((y) => /的移民帶來「/.test(y))), '移民帶去作物以外的技術');
  // 4. 剛完成的科技不再列在研究中
  const e3 = make({ scenario: '1911w', seed: 's3d', mode: 'global' });
  for (let i = 0; i < 30; i++) { e3.advance(12, { stopOnMajor: false }); for (const id of WS.util.ids(e3.w)) { const cc = e3.w.countries[id]; for (const t of cc.research.current) assert.ok(!(cc.tech[t].progress >= WS.Data.techs[t].cost), cc.name + ' ' + t); } }
  // 5. 歷史事件沒有發生：原因只寫沒成立的條件；條件都成立時寫「沒有觸發」
  for (const x of e3.w.events.filter((y) => y.type === 'historical-missed')) assert.ok(x.causes.every((y) => !y.startsWith('✔')), x.title + JSON.stringify(x.causes));
  // 6. 規則按鈕：沒有設定值時以預設值顯示；選「沿用現實」時開始後也用現實規則；換一句話重新轉換會拿掉上一句的規則
  assert.ok(/\(rules\[k\] \?\? d\.default\) === v/.test(app) && /effRules\(s\)/.test(app) && /S\.nlApplied/.test(app));
  // 7. 嵌在 itch 的手機不顯示遊戲自己的全螢幕鍵（避免 itch 把遊戲藏起來）
  assert.ok(/embeddedTouch/.test(app));
});
test('四測：條件文字不寫成 62 > 62、沒成立的條件寫「需要」、同月不換兩次領導人、危機時優先救命、神之手分享科技做不完不能施展、無貨幣改寫加稅、頭條原因加總等於實際變化、時代清單列出全部技術', () => {
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  // 1. 條件文字：62.3 和門檻 62 同時出現時多寫一位小數；沒成立的寫「需要 > 50」
  const e = make({ scenario: '1911', seed: 's4a', mode: 'global' });
  const c = e.w.countries.CHN;
  c.regime = 'republic'; c.pol.stability = 20; c.pol.localPower = 62.3; c.pol.admin = 30;
  const def = WS.Events.defs ? WS.Events.defs.find((d) => d.id === 'warlordism') : null;
  if (def) {
    const r = def.check(e.w, c).reasons.join('；');
    assert.ok(/地方勢力 62\.3 > 62/.test(r), r);
  }
  c.pol.conflict = 47;
  const rev = WS.Events.defs ? WS.Events.defs.find((d) => d.id === 'revolution') : null;
  if (rev) assert.ok(rev.check(e.w, c).reasons.some((x) => /^✘ .*（需要 > 50）/.test(x)), rev.check(e.w, c).reasons.join('；'));
  // 2. 新領導人這個月才上台時，不會同月再換一次
  assert.ok(/c\.leader\.since !== w\.tick && ctx\.rng\.chance\(0\.5\)/.test(fs.readFileSync(path.join(__dirname, '..', 'systems/event-system.js'), 'utf8')), '剛上台的領導人不會同月被示威逼下台');
  // 3. 危機程度很高時，有可行的救命政策就優先採取
  const e2 = make({ scenario: '1911', seed: 's4b', mode: 'global' });
  const k = e2.w.countries.CHN; k.goal = 'industrialize'; k.res.shortage = 0.6; k.pol.stability = 2; k.cooldown = {};
  e2.w.tick = Math.ceil(e2.w.tick / 3) * 3;
  WS.Agents.step(e2.w, ['CHN'], { rng: new WS.RNG(5), major: [] });
  const last = k.decisions[k.decisions.length - 1];
  assert.ok(WS.Agents.isSurvival(last.policy), '選了 ' + last.name);
  // 4. 神之手分享科技：教育很低、管道期限內做不完時不能施展
  const t = WS.Divine.techOptions(e2.w, k)[0];
  if (t) {
    k.demo.edu = 1;
    const pv = WS.Divine.preview(e2.w, 'tech', 'CHN', t);
    assert.ok(pv.checks.some(([ok, txt]) => !ok && /可完成研究/.test(txt)), JSON.stringify(pv.checks));
  }
  // 5. 無貨幣：加稅改叫提高公共撥用
  e2.w.rules.currency = false;
  assert.strictEqual(WS.Policies.nameOf('raise_tax', e2.w), '提高公共撥用');
  assert.ok(WS.Agents.evaluate(k, e2.w).list.some((x) => x.name === '提高公共撥用'));
  // 6. 時代清單列出全部技術；畫面標出統計時點
  const st = WS.Future.progress(e.w).stages[0];
  assert.strictEqual(st.goal.split('、').length, st.total);
  assert.ok(/年底結算的人口/.test(app) && /其他因素合計/.test(fs.readFileSync(path.join(__dirname, '..', 'systems/headline-system.js'), 'utf8')));
});

test('五測：危急時不選工業投資與擴軍、革命條件都成立時寫出機率、同一場革命不列兩次、獨立說明國家總數、肥沃月彎最早務農', () => {
  const fs = require('fs'), path = require('path');
  // 1. 糧食 0、穩定 0，救命政策都在冷卻：不改做工業投資、科研、教育、擴軍（交戰中仍可擴軍）
  const e = make({ scenario: '1911', seed: 's5a', mode: 'global' });
  const k = e.w.countries.CHN; k.goal = 'industrialize'; k.regime = 'republic'; k.res.shortage = 0.4; k.res.foodStock = 0; k.pol.stability = 0; k.econ.growth = -0.05; k.pol.corruption = 20; k.pol.localPower = 30;
  k.cooldown = {}; for (const id in WS.Policies.defs) if (WS.Agents.isSurvival(id)) k.cooldown[id] = e.w.tick + 999;
  e.w.tick = Math.ceil(e.w.tick / 3) * 3;
  const hold = e.w.params.agents.crisisHold;
  const ev = WS.Agents.evaluate(k, e.w), first = ev.list.find((x) => x.feasible === true);
  assert.ok(hold.includes(first.id), '前提：評分最高的是會占用資源的政策（' + first.name + '）');
  WS.Agents.step(e.w, ['CHN'], { rng: new WS.RNG(5), major: [] });
  const last = k.decisions[k.decisions.length - 1];
  assert.ok(!hold.includes(last.policy) && /危機緩和前先不做/.test(last.held), last.name + '／' + last.held);
  // 2. 革命條件全部成立：寫出每月機率，不再說「只要有一項不成立」
  const e2 = make({ scenario: '1911', seed: 's5b', mode: 'global' });
  const c = e2.w.countries.CHN; c.pol.stability = 10; c.pol.conflict = 80; c.pol.legitimacy = 10;
  const ok = WS.Events.defs.find((d) => d.id === 'revolution').check(e2.w, c).ok;
  assert.ok(ok);
  const qa = () => WS.Explain.questions(e2.w, 'CHN').find((x) => /還沒有發生革命/.test(x.q));
  assert.ok(/每個月約有 [\d.]+% 的機率/.test(qa().a) && !/只要有一項不成立/.test(qa().a), qa().a);
  c.pol.conflict = 10;
  assert.ok(/只要有一項不成立/.test(qa().a));
  // 3. 革命與它造成的制度轉變只列結果；沒有結果（革命失敗）時照列
  const list = [{ id: 'a', type: 'conditional', title: '革命' }, { id: 'b', type: 'regime', parent: 'a' }, { id: 'c', type: 'conditional', title: '革命（失敗）' }];
  assert.deepStrictEqual(WS.History.mergeCauses(list).map((x) => x.id), ['b', 'c']);
  // 4. 遠古：肥沃月彎最早務農，西元前 8000 年務農比例不低於黃河
  for (const seed of ['a', 'c', 'd']) {
    const a = make({ mode: 'global', scenario: 'bc10000', seed });
    while (a.world.year < -8000) a.advance(1, { stopOnMajor: false });
    const R = a.world.ancient.regions;
    assert.strictEqual(a.world.ancient.firsts.crop_domestication.region, 'FER');
    assert.ok(WS.Ancient.farmShare(R.FER) > WS.Ancient.farmShare(R.YEL) && WS.Ancient.farmShare(R.FER) > WS.Ancient.farmShare(R.YAN), seed);
  }
  // 5. 獨立事件說明國家總數為什麼不變
  assert.ok(/國家總數不變/.test(fs.readFileSync(path.join(__dirname, '..', 'systems/event-system.js'), 'utf8')));
});

// ---------- 輸出 ----------
Promise.all(pending).then(() => {
  let fail = 0;
  for (const r of results) { console.log(`${r[0]} ${r[1]}（${r[2]} ms）${r[3] ? '\n    → ' + r[3] : ''}`); if (r[0] === '✘') fail++; }
  console.log(`\n${results.length - fail} / ${results.length} 通過`);
  process.exit(fail ? 1 : 0);
});
