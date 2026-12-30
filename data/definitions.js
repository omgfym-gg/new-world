// 科技、制度、世界規則定義（資料層，可擴充）
(function (root) {
  const WS = (root.WS = root.WS || {});
  WS.Data = WS.Data || {};

  // 科技：cost 為研究成本（十億國際元的研究投入），effects 為各部門或系統的效果
  WS.Data.techFields = {
    agri: '農業', industry: '工業', energy: '能源', medicine: '醫療',
    info: '資訊', transport: '交通', military: '軍事', space: '太空'
  };
  WS.Data.techs = {
    fertilizer: { name: '化學肥料', field: 'agri', cost: 15, req: [], effects: { agri: 0.2 } },
    tractor: { name: '農業機械化', field: 'agri', cost: 30, req: ['fertilizer', 'ice'], effects: { agri: 0.3, agriLabour: 0.15 } },
    green: { name: '綠色革命', field: 'agri', cost: 60, req: ['tractor', 'petrochem'], effects: { agri: 0.5, agriLabour: 0.1 } },
    electrification: { name: '電氣化', field: 'industry', cost: 12, req: [], effects: { ind: 0.25, serv: 0.05 } },
    assembly: { name: '流水線生產', field: 'industry', cost: 25, req: ['electrification'], effects: { ind: 0.3 } },
    automation: { name: '自動化工業', field: 'industry', cost: 80, req: ['assembly', 'computing'], effects: { ind: 0.5 } },
    ice: { name: '內燃機', field: 'energy', cost: 10, req: [], effects: { oil: 1, ind: 0.05 } },
    petrochem: { name: '石油化工', field: 'energy', cost: 30, req: ['ice'], effects: { ind: 0.1, energyEff: 0.1 } },
    nuclear: { name: '核能', field: 'energy', cost: 90, req: ['petrochem', 'computing'], effects: { energyCap: 0.3 } },
    sanitation: { name: '公共衛生', field: 'medicine', cost: 8, req: [], effects: { health: 0.1 } },
    vaccines: { name: '疫苗普及', field: 'medicine', cost: 20, req: ['sanitation'], effects: { health: 0.12 } },
    antibiotics: { name: '抗生素', field: 'medicine', cost: 35, req: ['vaccines'], effects: { health: 0.15 } },
    radio: { name: '無線電', field: 'info', cost: 10, req: ['electrification'], effects: { serv: 0.05, admin: 3 } },
    computing: { name: '電子計算', field: 'info', cost: 70, req: ['radio'], effects: { serv: 0.15, admin: 5 } },
    internet: { name: '網際網路', field: 'info', cost: 150, req: ['computing'], effects: { serv: 0.3 } },
    railway: { name: '鐵路網', field: 'transport', cost: 8, req: [], effects: { ind: 0.1, serv: 0.05, logistics: 0.4 } },
    automobile: { name: '汽車普及', field: 'transport', cost: 25, req: ['ice'], effects: { serv: 0.1, ind: 0.05 } },
    aviation: { name: '航空運輸', field: 'transport', cost: 45, req: ['automobile'], effects: { serv: 0.08 } },
    machinegun: { name: '機槍與現代火炮', field: 'military', cost: 8, req: [], effects: { mil: 0.3 } },
    armor: { name: '裝甲部隊', field: 'military', cost: 25, req: ['ice', 'machinegun'], effects: { mil: 0.4 } },
    jet: { name: '噴射機', field: 'military', cost: 60, req: ['aviation', 'armor'], effects: { mil: 0.5 } },
    rocketry: { name: '火箭技術', field: 'space', cost: 80, req: ['jet', 'petrochem'], effects: { mil: 0.2 } },
    satellite: { name: '人造衛星', field: 'space', cost: 150, req: ['rocketry', 'computing'], effects: { serv: 0.05, admin: 3 } },
    // ===== 未來科技（示意值）：什麼時候出現由研究進度決定，不寫死年份 =====
    // renew：潔淨能源比例；aiCap：AI 能力；align：AI 安全；bio：生物科技風險；defense：行星防禦；capture：碳捕集
    renewables: { name: '再生能源', field: 'energy', cost: 600, req: ['nuclear', 'computing'], future: true, effects: { renew: 0.35 } },
    genetics: { name: '基因工程', field: 'medicine', cost: 300, req: ['antibiotics', 'computing'], future: true, effects: { health: 0.06, agri: 0.1, bio: 0.4 } },
    ai: { name: '人工智慧', field: 'info', cost: 400, req: ['internet'], future: true, effects: { serv: 0.15, ind: 0.1, admin: 2, aiCap: 1 } },
    reusable: { name: '可回收火箭', field: 'space', cost: 500, req: ['satellite'], future: true, effects: { serv: 0.02 } },
    alignment: { name: 'AI 安全研究', field: 'info', cost: 700, req: ['ai'], future: true, effects: { align: 1.5 } },
    agi: { name: '通用人工智慧', field: 'info', cost: 1500, req: ['ai'], future: true, effects: { serv: 0.3, ind: 0.3, admin: 4, aiCap: 2 } },
    synbio: { name: '合成生物學', field: 'medicine', cost: 1200, req: ['genetics', 'ai'], future: true, effects: { health: 0.06, agri: 0.2, bio: 1 } },
    pdefense: { name: '行星防禦', field: 'space', cost: 1200, req: ['reusable'], future: true, effects: { defense: 1 } },
    capture: { name: '碳捕集與氣候工程', field: 'energy', cost: 1500, req: ['renewables', 'synbio'], future: true, effects: { capture: 1 } },
    fusion: { name: '核融合', field: 'energy', cost: 2500, req: ['renewables', 'agi'], future: true, effects: { renew: 1, ind: 0.1 } },
    mars: { name: '火星殖民', field: 'space', cost: 2000, req: ['reusable', 'ai'], future: true, effects: { space: 1 } },
    interp: { name: '可解釋 AI', field: 'info', cost: 2500, req: ['alignment', 'agi'], future: true, effects: { align: 3 } },
    asi: { name: '超級智慧', field: 'info', cost: 5000, req: ['agi'], future: true, effects: { serv: 0.5, ind: 0.5, admin: 6, aiCap: 4 } },
    interstellar: { name: '星際航行', field: 'space', cost: 400000, req: ['mars', 'fusion', 'asi'], future: true, effects: { stars: 1 } }
  };
  WS.Data.techStages = ['理論研究', '技術突破', '原型製作', '實際應用', '大規模普及'];

  // 政治制度：family 用於外交相似度；可在模擬中動態新增制度（見 Events.createRegime）
  WS.Data.regimes = {
    monarchy: { name: '君主專制', family: 'autocracy', elections: false, repression: true },
    constitutional: { name: '君主立憲', family: 'mixed', elections: true, repression: true },
    republic: { name: '共和民主', family: 'democracy', elections: true, repression: false },
    authoritarian: { name: '威權政體', family: 'autocracy', elections: false, repression: true },
    warlord: { name: '軍閥割據', family: 'autocracy', elections: false, repression: true },
    socialist: { name: '社會主義', family: 'socialist', elections: false, repression: true, planned: true },
    commune: { name: '地區共治', family: 'commune', elections: true, repression: false, planned: true },
    colonial: { name: '殖民統治', family: 'autocracy', elections: false, repression: true }
  };

  // 國名就是王朝或帝國名稱的國家：君主制結束（革命、改制為共和等）後改用的國名。只改名稱，引擎不讀（第九輪：鄂圖曼 1923 年革命後仍稱鄂圖曼）
  WS.Data.republicNames = { OTT: '土耳其', AUT: '奧匈' };

  WS.Data.goals = {
    stabilize: '恢復國內穩定', expand: '擴張勢力', prosper: '經濟繁榮',
    security: '國家安全', industrialize: '工業化', tech: '科技優先', peace: '和平合作', sharing: '資源共享'
  };

  // 世界規則定義（第十一章）
  WS.Data.rules = {
    currency: {
      name: '貨幣制度', category: '經濟', type: 'bool', default: true,
      on: '使用貨幣', off: '沒有貨幣',
      affects: ['經濟', '外交', '人口'],
      offConversion: [
        '價格機制改為非貨幣分配（配給與勞動記錄）',
        'GDP 改為「替代性估值」，僅作歷史比較，不代表市場價格',
        '通貨膨脹與國債停止計算，政府只能使用當期撥用的資源',
        '國際貿易改為以物易物，貿易量下降',
        '生產誘因下降（效率係數 0.93），分配不均降低',
        '負責分配的機構掌握權力，腐敗會緩慢上升（新階級風險）'
      ]
    },
    capitalism: {
      name: '資本主義', category: '經濟', type: 'bool', default: true,
      on: '存在資本主義', off: '沒有資本主義',
      affects: ['經濟', '政治', '科技'],
      offConversion: [
        '生產資料改為公有或集體所有，投資由計畫分配',
        '儲蓄率改為計畫值，私人研發停止',
        '分配不均目標下降，服務業效率略降',
        '計畫管理者權力集中，腐敗風險上升'
      ]
    },
    states: {
      name: '國家制度', category: '政治', type: 'bool', default: true,
      on: '存在國家', off: '沒有國家',
      affects: ['政治', '外交', '軍事', '經濟'],
      offConversion: [
        '保留原國家的行政區域、人口及資源',
        '行政管理權轉移給「地區共治體」',
        '重新建立地區之間的合作關係，原有敵對降溫',
        '軍隊縮編為地區民兵，國家間戰爭不再可能',
        '轉換初期行政效率下降，之後觀察新制度能否穩定'
      ]
    },
    war: {
      name: '戰爭', category: '軍事', type: 'bool', default: true,
      on: '允許戰爭', off: '禁止戰爭',
      affects: ['軍事', '外交'],
      offConversion: ['各國不能宣戰，正在進行的戰爭改為停火', '軍費仍可維持，但擴軍的外交效果下降']
    },
    techSpeed: {
      name: '科技發展速度', category: '科技', type: 'choice', default: 1,
      choices: [[0.5, '緩慢'], [1, '歷史速度'], [1.5, '加速'], [2, '高速']],
      affects: ['科技']
    },
    resourceSharing: {
      name: '資源共享', category: '資源', type: 'bool', default: false,
      on: '全球共享糧食與能源', off: '各自管理',
      affects: ['資源', '外交'],
      onConversion: ['糧食庫存超過 4 個月的地區，把盈餘送往短缺地區', '能源盈餘產能分給能源不足地區']
    },
    migration: {
      name: '移民', category: '人口', type: 'choice', default: 1,
      choices: [[0, '禁止移民'], [1, '一般'], [2, '自由移民']],
      affects: ['人口']
    },
    // ===== 2026-11-25 新增：讓玩家把世界變成想要的模樣（效果都經公式計算，係數在 params.rules，示意值）=====
    work: {
      name: '工作', category: '經濟', type: 'choice', default: 'work',
      choices: [['work', '人人工作謀生'], ['ubi', '全民基本收入'], ['postwork', '人們不需要工作']],
      affects: ['經濟', '人口', '政治'],
      conversion: {
        work: ['人們回到原本的工作方式，勞動參與逐年恢復'],
        ubi: [
          '每個人都領到基本收入，不工作也能生活',
          '工作的人略減（勞動參與 ×0.95），儲蓄率略降',
          '貧富差距目標下降、民眾支持上升',
          '變化逐年發生，不是一夕之間'
        ],
        postwork: [
          '人們不再需要工作：大部分人離開工作崗位（勞動參與逐年降到約一成）',
          '空出來的工作只能由機器補上：補得了多少取決於農業機械、自動化、電腦、AI 普及程度',
          '機器不夠時產出會下降；糧食不足時，人們會被迫回到田裡',
          '空閒時間讓教育與知識累積加快，貧富差距縮小',
          '起始年代越早，能代替人力的機器越少：從 1911 年開始，前幾十年可能有很多國家缺糧、政局動盪，之後才慢慢恢復'
        ]
      }
    },
    fossil: {
      name: '石油與煤', category: '資源', type: 'bool', default: true,
      on: '地底有石油與煤', off: '地球沒有石油與煤',
      affects: ['資源', '經濟', '氣候'],
      offConversion: [
        '地底下的石油與煤全部消失，已開採的存量也一起消失',
        '能源只剩水力、木材等（約原本產能的四分之一），國際上也買不到化石燃料',
        '工業與服務業因能源不足而減產',
        '不再排放化石燃料的溫室氣體；再生能源、核能出現後能源才會恢復'
      ],
      onConversion: ['石油與煤重新出現（回到消失前的儲量）']
    },
    lifespan: {
      name: '壽命', category: '人口', type: 'choice', default: 'normal',
      choices: [['normal', '一般壽命'], ['long', '長壽'], ['ageless', '人類不會變老']],
      affects: ['人口', '經濟'],
      conversion: {
        normal: ['死亡率回到一般水準'],
        long: ['中老年死亡率降低（25–64 歲 ×0.75、65 歲以上 ×0.5）', '老年人口比例上升'],
        ageless: [
          '人不再衰老：成年人幾乎不會進入老年，死亡率降到原本的四成',
          '仍在生育年齡的人口與勞動力持續增加',
          '人口快速增加，之後要面對糧食與能源是否足夠'
        ]
      }
    },
    religion: {
      name: '宗教', category: '社會', type: 'choice', default: 'natural',
      choices: [['natural', '依歷史'], ['none', '沒有宗教'], ['theocracy', '政教合一']],
      affects: ['人口', '政治', '科技'],
      conversion: {
        natural: ['宗教回到各地原本的樣子'],
        none: ['生育率略降（×0.9）', '教育推廣略快（×1.1）', '君主專制失去「君權神授」，合法性逐年下降'],
        theocracy: ['宗教權威支持政府，各國合法性逐年上升', '生育率略升（×1.12）', '教育與研究受限（×0.8）', '教育越普及，人民與宗教權威的摩擦越大']
      }
    },
    language: {
      name: '語言', category: '社會', type: 'bool', default: false,
      on: '全世界說同一種語言', off: '各說各的語言',
      affects: ['外交', '科技', '經濟'],
      onConversion: ['各國之間的關係多了「共同語言」的好感', '貿易量增加（×1.3）', '追趕先進國家、引進他國醫療與科技都更快'],
      offConversion: ['各國回到各自的語言']
    },
    gender: {
      name: '性別平等', category: '社會', type: 'bool', default: false,
      on: '女性從一開始就與男性平等', off: '依歷史',
      affects: ['經濟', '人口'],
      onConversion: ['女性和男性一樣工作、受教育：勞動參與逐年提高（×1.15）', '教育推廣加快（×1.15）', '生育率略降（×0.92）'],
      offConversion: ['勞動參與與教育回到歷史樣態']
    },
    birth: {
      name: '生育', category: '人口', type: 'choice', default: 'natural',
      choices: [['natural', '自然生育'], ['one', '全球一胎化'], ['more', '鼓勵生育']],
      affects: ['人口', '政治'],
      conversion: {
        natural: ['生育回到自然狀態'],
        one: ['全世界每個家庭只能生一個孩子（出生數 ×0.55）', '強制政策降低民眾支持', '幾十年後勞動力減少、人口老化'],
        more: ['各國鼓勵生育（出生數 ×1.2）', '人口增加，糧食壓力也增加']
      }
    },
    nukes: {
      name: '核武', category: '軍事', type: 'bool', default: true,
      on: '可以製造核武', off: '核武從未出現',
      affects: ['軍事', '未來'],
      offConversion: ['沒有國家能製造原子彈或核彈', '戰爭中不會出現原子彈轟炸，未來也不會有核子戰爭與核子寒冬'],
      onConversion: ['各國之後可以研發原子彈（只在戰時、有足夠科研能力時）']
    },
    government: {
      name: '各國政體', category: '政治', type: 'choice', default: 'natural',
      choices: [['natural', '依歷史'], ['democracy', '全部改為民主共和'], ['monarchy', '全部改為君主專制']],
      affects: ['政治', '外交'],
      conversion: {
        natural: ['各國維持現在的政體，之後照常演變'],
        democracy: ['所有獨立國家改為民主共和（殖民地仍由宗主國統治）', '之後仍可能因政變、革命再改變'],
        monarchy: ['所有獨立國家改為君主專制（殖民地仍由宗主國統治）', '之後仍可能因革命、民主化再改變']
      }
    }
  };

  // 規則衝突（第 11.3 節）：不自行猜測，要求玩家選擇
  WS.Data.ruleConflicts = [
    {
      id: 'currency_capitalism',
      test: (r) => r.currency === false && r.capitalism === true,
      text: '「沒有貨幣」與「存在資本主義」互相衝突：資本主義需要以貨幣計價的資本市場。',
      options: [
        { label: '同時關閉資本主義', set: { capitalism: false } },
        { label: '恢復貨幣制度', set: { currency: true } }
      ]
    },
    {
      id: 'states_war',
      test: (r) => r.states === false && r.war === true,
      text: '「沒有國家」與「允許戰爭」互相衝突：沒有國家時不存在國家間戰爭。',
      options: [
        { label: '同時禁止戰爭', set: { war: false } },
        { label: '恢復國家制度', set: { states: true } }
      ]
    },
    {
      id: 'states_government',
      test: (r) => r.states === false && r.government != null && r.government !== 'natural',
      text: '「沒有國家」與「各國政體」互相衝突：沒有國家時就沒有民主或君主政府。',
      options: [
        { label: '政體改回依歷史', set: { government: 'natural' } },
        { label: '恢復國家制度', set: { states: true } }
      ]
    }
  ];

  // 自然語言 → 規則（第一版：關鍵字解析，不依賴外部 AI）
  // 一句話轉規則：只用關鍵字比對（中文為主，也認得常見英文說法），不呼叫外部 AI
  WS.Data.nlPatterns = [
    { re: /(沒有|無|取消|廢除|不使用|不用)(貨幣|錢)|\b(no|without|abolish(ed)?)\s+(money|currency)/i, set: { currency: false }, text: '貨幣制度 → 關閉' },
    { re: /(沒有|無|取消|廢除)資本主義|非資本主義|\b(no|without|abolish(ed)?)\s+capitalism/i, set: { capitalism: false }, text: '資本主義 → 關閉' },
    { re: /(沒有|無|取消|廢除)國家|\b(no|without)\s+(nations|countries|states)\b/i, set: { states: false }, text: '國家制度 → 關閉' },
    { re: /(禁止|沒有|無|取消|廢除|消滅)戰爭|和平世界|\b(no|ban|without|end)\s+(more\s+)?wars?\b|\bworld peace/i, set: { war: false }, text: '戰爭 → 禁止' },
    { re: /共同管理|資源共享|共享資源|共同分配|\bshar(e|ed|ing)\s+(all\s+)?(the\s+)?resources|\bresource\s+sharing/i, set: { resourceSharing: true }, text: '資源 → 全球共享' },
    { re: /科技.{0,4}(加速|快速|提前|飛躍)|\b(faster|rapid|accelerat\w*)\s+(technology|tech|progress)/i, set: { techSpeed: 1.5 }, text: '科技發展 → 加速' },
    { re: /科技.{0,4}(停滯|緩慢|減慢)|\b(slow|slower|stagnant)\s+(technology|tech|progress)/i, set: { techSpeed: 0.5 }, text: '科技發展 → 緩慢' },
    { re: /(自由|開放)移民|\b(free|open)\s+(migration|immigration|borders)/i, set: { migration: 2 }, text: '移民 → 自由' },
    { re: /(禁止|封閉)移民|\b(no|ban(ned)?)\s+(migration|immigration)|\bclosed\s+borders/i, set: { migration: 0 }, text: '移民 → 禁止' },
    { re: /(不需要|不用|不必|免於)(工作|上班|勞動)|後工作|機器.{0,6}(代替|取代).{0,4}(人|工作)|\b(no one|nobody|people don'?t|do not|don'?t)\s+(needs?\s+to\s+|have\s+to\s+)?work|\bpost-?work|\bno\s+(more\s+)?(work|jobs)\b|\bno\s+need\s+to\s+work/i, set: { work: 'postwork' }, text: '工作 → 人們不需要工作' },
    { re: /基本收入|UBI|\bbasic\s+income/i, set: { work: 'ubi' }, text: '工作 → 全民基本收入' },
    { re: /(沒有|無|不存在|沒了)(石油|煤|化石燃料)|\b(no|without)\s+(oil|coal|fossil)/i, set: { fossil: false }, text: '石油與煤 → 地球沒有石油與煤' },
    { re: /(不會|不再|永不)(變老|衰老|老)|長生不老|永保青春|\b(never|don'?t|do not|stop)\s+(grow\s+old|age|aging)|\bageless|\bimmortal/i, set: { lifespan: 'ageless' }, text: '壽命 → 人類不會變老' },
    { re: /長壽|活到\s*\d{3}|\blong(er)?\s+(lives|life|lifespans?)|\blongevity/i, set: { lifespan: 'long' }, text: '壽命 → 長壽' },
    { re: /(沒有|無|取消|廢除|不存在)宗教|\b(no|without)\s+religions?/i, set: { religion: 'none' }, text: '宗教 → 沒有宗教' },
    { re: /政教合一|神權|\btheocra/i, set: { religion: 'theocracy' }, text: '宗教 → 政教合一' },
    { re: /(同|一)(一)?種語言|共同語言|語言.{0,2}(相同|統一)|\b(one|same|single|common)\s+language/i, set: { language: true }, text: '語言 → 全世界說同一種語言' },
    { re: /性別平等|男女平等|女性.{0,6}(平等|一樣)|\bgender\s+equal|\bequal(ity)?\s+(for\s+)?women/i, set: { gender: true }, text: '性別平等 → 女性從一開始就與男性平等' },
    { re: /一胎|\bone[-\s]child/i, set: { birth: 'one' }, text: '生育 → 全球一胎化' },
    { re: /鼓勵生育|多生|\b(more\s+(babies|children)|encourage\w*\s+(births?|children))/i, set: { birth: 'more' }, text: '生育 → 鼓勵生育' },
    { re: /(沒有|無|禁止|不存在)(核武|核彈|原子彈)|無核|(核武|核彈|原子彈).{0,2}(從未|沒有)(出現|發明)|\b(no|ban|without)\s+(nukes|nuclear\s+(weapons|bombs?)|atom(ic)?\s+bombs?)/i, set: { nukes: false }, text: '核武 → 核武從未出現' },
    { re: /(全|都)(是|為|改為)?民主|民主.{0,2}世界|\ball\s+(countries\s+|nations\s+)?(are\s+|become\s+)?democra/i, set: { government: 'democracy' }, text: '各國政體 → 全部改為民主共和' },
    { re: /(全|都)(是|為|改為)?(君主|帝制|王國)|\ball\s+(countries\s+|nations\s+)?(are\s+|become\s+)?(monarch|kingdom)/i, set: { government: 'monarchy' }, text: '各國政體 → 全部改為君主專制' }
  ];
  // 一句話裡的「文明方向」（全球模式：各國優先目標）。一次只能選一種，用最先提到的
  WS.Data.nlDirections = [
    { dir: 'peace', re: /和平|反戰|裁軍|(減少|降低|縮減|停止|不要|不再|避免|放棄)(軍事|軍備|擴張|戰爭|侵略|打仗)|不(擴張|侵略|打仗)|\bpeace|\bdisarm|\b(less|reduce\w*|no)\s+(military|expansion|conquest)/i, text: '文明方向 → 和平優先（各國以和平合作為目標）' },
    { dir: 'tech', re: /科技(?!.{0,4}(停滯|緩慢|減慢))|教育|科學|知識|研究|學校|\b(technology|science|education|knowledge|research|schools?)\b/i, text: '文明方向 → 科技優先（各國重視科技與教育）' },
    { dir: 'sharing', re: /共享|共同分配|互助|\bshar(e|ed|ing)\b|\bmutual\s+aid/i, text: '文明方向 → 資源共享（開啟全球糧食與能源共享）' }
  ];
  // 「減少軍事擴張」這類說法：沒有獨立的規則，由「和平優先」處理（各國 AI 更重視緩和緊張、停戰，少選擴張與開戰）
  WS.Data.nlLessMilitary = /(減少|降低|縮減|停止|不要|不再|避免|放棄)(軍事|軍備|擴張|侵略)|裁軍|不(擴張|侵略)|\bdisarm|\b(less|reduce\w*|no)\s+(military|expansion|conquest)/i;
  // 開始畫面「用一句話描述你想要的世界」的範例（點一下就套用）
  WS.Data.nlExamples = [
    '所有國家優先發展和平與教育，減少軍事擴張',
    '沒有貨幣、沒有資本主義，人們不需要工作',
    '全世界說同一種語言，禁止核武，人類不會變老'
  ];
  WS.Data.nlKeywords = '和平、科技、教育、資源共享、禁止戰爭、沒有貨幣、沒有資本主義、沒有國家、不需要工作、基本收入、沒有石油、不會變老、長壽、沒有宗教、同一種語言、性別平等、一胎化、禁止核武、全部民主';
})(typeof window !== 'undefined' ? window : globalThis);

// ---- 領導人的生卒年與虛構人物的姓名（2026-12，第八輪試玩：領導人過世後仍在任、虛構領導人只有「第 n 任」） ----
// 只決定「人物什麼時候過世」與「名字怎麼寫」；接任者的能力、上台時機仍由引擎決定。
(function (root) {
  const WS = (root.WS = root.WS || {});
  WS.Data = WS.Data || {};
  // 起點與歷史人物名單裡的真實人物：[出生年, 去世年, 1＝史實死於暗殺、處決或戰亂]
  // 標 1 的人物在模擬裡不照史實被殺，改用一般壽命（依種子在 68–82 歲之間）；其餘依史實去世年份過世（自然死亡）。
  WS.Data.leaderLives = {
    '載灃': [1883, 1951], '袁世凱': [1859, 1916], '孫文': [1866, 1925], '黎元洪': [1864, 1928], '段祺瑞': [1865, 1936], '徐世昌': [1855, 1939], '蔣中正': [1887, 1975], '汪兆銘': [1883, 1944],
    '西園寺公望': [1849, 1940], '桂太郎': [1848, 1913], '山本權兵衛': [1852, 1933], '大隈重信': [1838, 1922], '原敬': [1856, 1921, 1], '加藤高明': [1860, 1926],
    '塔虎脫': [1857, 1930], '威爾遜': [1856, 1924], '哈定': [1865, 1923], '柯立芝': [1872, 1933], '胡佛': [1874, 1964], '小羅斯福': [1882, 1945],
    '阿斯奎斯': [1852, 1928], '勞合喬治': [1863, 1945], '博納勞': [1858, 1923], '鮑德溫': [1867, 1947], '麥克唐納': [1866, 1937],
    '貝特曼-霍爾維格': [1856, 1921], '米夏埃利斯': [1857, 1936], '艾伯特': [1871, 1925], '施特雷澤曼': [1878, 1929], '興登堡': [1847, 1934],
    '卡約': [1863, 1944], '普恩加萊': [1860, 1934], '克里孟梭': [1841, 1929], '白里安': [1862, 1932], '米勒蘭': [1859, 1943],
    '尼古拉二世': [1868, 1918, 1], '李沃夫': [1861, 1925], '克倫斯基': [1881, 1970], '列寧': [1870, 1924], '史達林': [1878, 1953],
    '穆罕默德五世': [1844, 1918], '恩維爾帕夏': [1881, 1922, 1], '塔拉特帕夏': [1874, 1921, 1], '凱末爾': [1881, 1938],
    '法蘭茲·約瑟夫一世': [1830, 1916], '卡爾一世': [1887, 1922], '喬利蒂': [1842, 1928], '薩蘭德拉': [1853, 1931], '尼蒂': [1868, 1953], '墨索里尼': [1883, 1945, 1],
    '卡納雷哈斯': [1854, 1912, 1], '阿里亞加': [1840, 1917], '威廉明娜女王': [1880, 1962], '阿爾貝一世': [1875, 1934, 1], '古斯塔夫五世': [1858, 1950], '哈康七世': [1872, 1957], '腓特烈八世': [1843, 1912],
    '呂謝': [1853, 1912], '韋尼澤洛斯': [1864, 1936], '彼得一世': [1844, 1921], '卡羅爾一世': [1839, 1914], '斐迪南一世': [1861, 1948],
    '艾哈邁德沙': [1898, 1930], '禮薩汗': [1878, 1944], '拉瑪六世': [1881, 1925], '哈比布拉汗': [1872, 1919, 1], '阿曼努拉汗': [1892, 1960], '阿拔斯二世': [1874, 1944],
    '利賈·伊亞蘇': [1895, 1935, 1], '塞拉西': [1892, 1975, 1], '穆萊·哈菲德': [1875, 1937], '路易·波塔': [1862, 1919], '勞瑞爾': [1841, 1919], '博登': [1854, 1937], '金恩': [1874, 1950],
    '迪亞斯': [1830, 1915], '馬德羅': [1873, 1913, 1], '韋爾塔': [1850, 1916], '卡蘭薩': [1859, 1920, 1], '奧夫雷貢': [1880, 1928, 1], '卡德納斯': [1895, 1970],
    '何塞·米格爾·戈麥斯': [1858, 1921], '雷斯特雷波': [1867, 1937], '胡安·維森特·戈麥斯': [1857, 1935], '萊吉亞': [1863, 1932], '埃梅斯·達·豐塞卡': [1855, 1923], '瓦加斯': [1882, 1954, 1],
    '巴羅斯·盧科': [1835, 1919], '薩恩斯·佩尼亞': [1851, 1914], '伊里戈延': [1852, 1933], '裴隆': [1895, 1974], '巴特列-奧多涅斯': [1856, 1929], '費舍爾': [1862, 1928], '約瑟夫·沃德': [1856, 1930],
    // 1911 年的殖民地總督
    '哈丁': [1858, 1944], '伊登堡': [1861, 1935], '薩羅': [1872, 1962], '福布斯': [1870, 1959], '呂托': [1855, 1921], '蓬蒂': [1866, 1915], '埃杰頓': [1858, 1947], '吉魯阿爾': [1867, 1932], '雷亨貝格': [1861, 1935], '富克斯': [1858, 1928]
  };

  // 虛構人物的姓名：依國家的文化圈，從常見的名與姓組合（不是真實人物）。
  // 每一項是 [中文寫法, 拉丁字母寫法]；其他語言顯示拉丁字母寫法（中文、日文、越南名在日文介面保留漢字）。
  // sg：姓在前、不加間隔號（中、日、越）
  const C = {
    en: { g: [['約翰', 'John'], ['威廉', 'William'], ['湯瑪斯', 'Thomas'], ['詹姆斯', 'James'], ['愛德華', 'Edward'], ['亨利', 'Henry'], ['亞瑟', 'Arthur'], ['理查', 'Richard']],
      s: [['史密斯', 'Smith'], ['瓊斯', 'Jones'], ['泰勒', 'Taylor'], ['布朗', 'Brown'], ['威爾森', 'Wilson'], ['埃文斯', 'Evans'], ['霍爾', 'Hall'], ['克拉克', 'Clarke']] },
    fr: { g: [['皮耶', 'Pierre'], ['路易', 'Louis'], ['保羅', 'Paul'], ['安德烈', 'André'], ['夏爾', 'Charles'], ['艾蒂安', 'Étienne'], ['朱爾', 'Jules'], ['加斯東', 'Gaston']],
      s: [['杜蘭', 'Durand'], ['貝爾納', 'Bernard'], ['莫羅', 'Moreau'], ['勒費弗爾', 'Lefebvre'], ['吉拉爾', 'Girard'], ['富尼耶', 'Fournier'], ['魯', 'Roux'], ['加尼耶', 'Garnier']] },
    de: { g: [['漢斯', 'Hans'], ['奧托', 'Otto'], ['弗里德里希', 'Friedrich'], ['赫爾曼', 'Hermann'], ['恩斯特', 'Ernst'], ['瓦爾特', 'Walter'], ['庫爾特', 'Kurt'], ['格奧爾格', 'Georg']],
      s: [['米勒', 'Müller'], ['施密特', 'Schmidt'], ['施奈德', 'Schneider'], ['菲舍', 'Fischer'], ['韋伯', 'Weber'], ['瓦格納', 'Wagner'], ['貝克', 'Becker'], ['霍夫曼', 'Hoffmann']] },
    ru: { g: [['伊凡', 'Ivan'], ['謝爾蓋', 'Sergei'], ['亞歷山大', 'Alexander'], ['米哈伊爾', 'Mikhail'], ['尼古拉', 'Nikolai'], ['德米特里', 'Dmitri'], ['安德烈耶', 'Andrei'], ['帕維爾', 'Pavel']],
      s: [['伊凡諾夫', 'Ivanov'], ['彼得羅夫', 'Petrov'], ['斯米爾諾夫', 'Smirnov'], ['沃爾科夫', 'Volkov'], ['庫茲涅佐夫', 'Kuznetsov'], ['波波夫', 'Popov'], ['索科洛夫', 'Sokolov'], ['莫羅佐夫', 'Morozov']] },
    es: { g: [['胡安', 'Juan'], ['曼努埃爾', 'Manuel'], ['何塞', 'José'], ['弗朗西斯科', 'Francisco'], ['安東尼奧', 'Antonio'], ['拉蒙', 'Ramón'], ['米格爾', 'Miguel'], ['卡洛斯', 'Carlos']],
      s: [['加西亞', 'García'], ['羅德里格斯', 'Rodríguez'], ['費爾南德斯', 'Fernández'], ['洛佩斯', 'López'], ['馬丁內斯', 'Martínez'], ['桑切斯', 'Sánchez'], ['佩雷斯', 'Pérez'], ['托雷斯', 'Torres']] },
    pt: { g: [['若昂', 'João'], ['佩德羅', 'Pedro'], ['路易斯', 'Luís'], ['若阿金', 'Joaquim'], ['阿豐索', 'Afonso'], ['費爾南多', 'Fernando'], ['曼努埃', 'Manoel'], ['奧古斯托', 'Augusto']],
      s: [['席爾瓦', 'Silva'], ['桑托斯', 'Santos'], ['費雷拉', 'Ferreira'], ['佩雷拉', 'Pereira'], ['科斯塔', 'Costa'], ['阿爾梅達', 'Almeida'], ['蘇薩', 'Sousa'], ['卡瓦略', 'Carvalho']] },
    it: { g: [['朱塞佩', 'Giuseppe'], ['喬瓦尼', 'Giovanni'], ['安傑洛', 'Angelo'], ['卡洛', 'Carlo'], ['馬里奧', 'Mario'], ['恩里科', 'Enrico'], ['路易吉', 'Luigi'], ['維多里奧', 'Vittorio']],
      s: [['羅西', 'Rossi'], ['魯索', 'Russo'], ['費拉里', 'Ferrari'], ['埃斯波西托', 'Esposito'], ['比安基', 'Bianchi'], ['羅馬諾', 'Romano'], ['科隆博', 'Colombo'], ['里奇', 'Ricci']] },
    nl: { g: [['揚', 'Jan'], ['亨德里克', 'Hendrik'], ['彼得', 'Pieter'], ['科內利斯', 'Cornelis'], ['約翰內斯', 'Johannes'], ['赫里特', 'Gerrit']],
      s: [['德揚', 'de Jong'], ['揚森', 'Jansen'], ['德弗里斯', 'de Vries'], ['范戴克', 'van Dijk'], ['巴克', 'Bakker'], ['維瑟', 'Visser']] },
    nordic: { g: [['埃里克', 'Erik'], ['拉斯', 'Lars'], ['斯文', 'Sven'], ['奧拉夫', 'Olav'], ['卡爾', 'Karl'], ['尼爾斯', 'Nils']],
      s: [['漢森', 'Hansen'], ['約翰松', 'Johansson'], ['尼爾松', 'Nilsson'], ['拉森', 'Larsen'], ['佩德森', 'Pedersen'], ['安德松', 'Andersson']] },
    balkan: { g: [['斯特凡', 'Stefan'], ['康斯坦丁', 'Konstantin'], ['米蘭', 'Milan'], ['彼得爾', 'Petar'], ['揚尼斯', 'Ioannis'], ['瓦西爾', 'Vasil']],
      s: [['波波維奇', 'Popović'], ['約萬諾維奇', 'Jovanović'], ['揚內斯庫', 'Ionescu'], ['帕帕佐普洛斯', 'Papadopoulos'], ['迪米特羅夫', 'Dimitrov'], ['斯托揚諾夫', 'Stoyanov']] },
    mideast: { g: [['穆斯塔法', 'Mustafa'], ['阿里', 'Ali'], ['哈桑', 'Hasan'], ['易卜拉欣', 'Ibrahim'], ['優素福', 'Yusuf'], ['奧馬爾', 'Omar'], ['卡里姆', 'Karim'], ['阿卜杜拉', 'Abdullah']],
      s: [['薩利赫', 'Salih'], ['哈立德', 'Khalid'], ['阿明', 'Amin'], ['拉希德', 'Rashid'], ['納賽爾', 'Nasir'], ['賈法爾', 'Jafar'], ['塔希爾', 'Tahir'], ['法魯克', 'Faruk']] },
    india: { g: [['拉姆', 'Ram'], ['克里希納', 'Krishna'], ['維傑', 'Vijay'], ['蘇雷什', 'Suresh'], ['拉杰', 'Raj'], ['阿南德', 'Anand']],
      s: [['夏爾馬', 'Sharma'], ['辛格', 'Singh'], ['帕特爾', 'Patel'], ['古普塔', 'Gupta'], ['拉奧', 'Rao'], ['梅塔', 'Mehta']] },
    africa: { g: [['阿瑪杜', 'Amadou'], ['奎西', 'Kwesi'], ['奧盧', 'Olu'], ['塞庫', 'Sékou'], ['約莫', 'Jomo'], ['塔德塞', 'Tadesse']],
      s: [['迪亞洛', 'Diallo'], ['姆溫巴', 'Mwamba'], ['奧卡福', 'Okafor'], ['卡馬拉', 'Camara'], ['恩科莫', 'Nkomo'], ['班達', 'Banda']] },
    indo: { g: [['蘇迪約諾', 'Sudiyono'], ['哈迪', 'Hadi'], ['巴戈斯', 'Bagus'], ['普拉莫諾', 'Pramono'], ['蘇哈迪', 'Suhadi'], ['阿貢', 'Agung']],
      s: [['薩斯特羅', 'Sastro'], ['威賈亞', 'Wijaya'], ['庫蘇馬', 'Kusuma'], ['薩普特拉', 'Saputra'], ['哈托諾', 'Hartono'], ['普特拉', 'Putra']] },
    thai: { g: [['頌猜', 'Somchai'], ['巴實', 'Prasit'], ['差猜', 'Chatchai'], ['威猜', 'Wichai'], ['頌汶', 'Somboon'], ['他威', 'Thawee']],
      s: [['汶納', 'Boonma'], ['西里', 'Siri'], ['堪通', 'Khamthong'], ['探瑪', 'Thamma'], ['乍倫', 'Charoen'], ['素旺', 'Suwan']] },
    zh: { sg: true, cjk: true, g: [['文華', 'Wenhua'], ['志遠', 'Zhiyuan'], ['國棟', 'Guodong'], ['振邦', 'Zhenbang'], ['維新', 'Weixin'], ['子明', 'Ziming'], ['紹儀', 'Shaoyi'], ['鴻章', 'Hongzhang']],
      s: [['王', 'Wang'], ['李', 'Li'], ['張', 'Zhang'], ['陳', 'Chen'], ['劉', 'Liu'], ['周', 'Zhou'], ['吳', 'Wu'], ['趙', 'Zhao']] },
    ja: { sg: true, cjk: true, g: [['健一', 'Ken’ichi'], ['正雄', 'Masao'], ['秀夫', 'Hideo'], ['一郎', 'Ichirō'], ['義雄', 'Yoshio'], ['茂', 'Shigeru']],
      s: [['佐藤', 'Satō'], ['鈴木', 'Suzuki'], ['高橋', 'Takahashi'], ['田中', 'Tanaka'], ['渡邊', 'Watanabe'], ['山口', 'Yamaguchi']] },
    viet: { sg: true, cjk: true, g: [['文雄', 'Văn Hùng'], ['德明', 'Đức Minh'], ['光輝', 'Quang Huy'], ['有道', 'Hữu Đạo'], ['春長', 'Xuân Trường'], ['進勇', 'Tiến Dũng']],
      s: [['阮', 'Nguyễn'], ['黎', 'Lê'], ['范', 'Phạm'], ['潘', 'Phan'], ['鄧', 'Đặng'], ['武', 'Võ']] }
  };
  const BY_ID = {
    GBR: 'en', USA: 'en', CAN: 'en', AUS: 'en', NZL: 'en', ZAF: 'en', FRA: 'fr', BEL: 'fr', DEU: 'de', AUT: 'de', CHE: 'de', RUS: 'ru', ITA: 'it',
    ESP: 'es', MEX: 'es', CUB: 'es', COL: 'es', VEN: 'es', PER: 'es', CHL: 'es', ARG: 'es', URY: 'es', PHL: 'es', POR: 'pt', BRA: 'pt', NLD: 'nl',
    SWE: 'nordic', NOR: 'nordic', DNK: 'nordic', GRC: 'balkan', SRB: 'balkan', ROU: 'balkan', BGR: 'balkan',
    OTT: 'mideast', IRN: 'mideast', AFG: 'mideast', EGY: 'mideast', MAR: 'mideast', MAG: 'mideast',
    AOF: 'africa', NGA: 'africa', BEA: 'africa', GEA: 'africa', COD: 'africa', ETH: 'africa', IND: 'india', IDN: 'indo', IDC: 'viet', SIA: 'thai', CHN: 'zh', JPN: 'ja'
  };
  // 歷史人物與 1911 年總督名字的拉丁字母寫法（其他語言的字典沒有這些名字時使用）
  const EXTRA = { '呂謝': 'Ruchet', '哈丁': 'Hardinge', '伊登堡': 'Idenburg', '薩羅': 'Sarraut', '福布斯': 'Forbes', '呂托': 'Lutaud', '蓬蒂': 'Ponty', '埃杰頓': 'Egerton', '吉魯阿爾': 'Girouard', '雷亨貝格': 'Rechenberg', '富克斯': 'Fuchs' };
  const ROMAN = new Map(Object.entries(EXTRA)), CJK = new Set();
  for (const k in C) for (const part of ['g', 's']) for (const [zh, la] of C[k][part]) { ROMAN.set(zh, la); if (C[k].cjk) CJK.add(zh); }
  const NUM = '一二三四五六七八九十';
  const toNum = (s) => (s === '十' ? 10 : s.length === 2 && s[0] === '十' ? 10 + NUM.indexOf(s[1]) + 1 : s.length === 2 && s[1] === '十' ? (NUM.indexOf(s[0]) + 1) * 10 : s.length === 1 ? NUM.indexOf(s) + 1 : 0);
  const toZh = (n) => (n <= 10 ? NUM[n - 1] : '十' + NUM[n - 11]);
  const toRoman = (n) => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX'][n] || String(n);
  const hash = (s) => (WS.hashSeed ? WS.hashSeed(s) : 0) >>> 0;

  const Names = (WS.Names = {});
  Names.CULTURES = C;
  // 國家的文化圈：已知國家照表；分裂出來的國家沿用母國；其他（例如從遠古接到近代的國家）依首都位置粗分
  Names.culture = function (w, c) {
    for (let x = c, i = 0; x && i < 5; x = w.countries[x.parent], i++) if (BY_ID[x.id]) return BY_ID[x.id];
    const la = c.lat || 0, lo = c.lon || 0;
    if (lo < -30) return 'es';
    if (lo >= 100 && la >= 30) return 'zh';
    if (lo >= 95) return 'indo';
    if (lo >= 60) return 'india';
    if (la < 15 && lo > -20 && lo < 52) return 'africa';
    if (la < 38 && lo > -20) return 'mideast';
    if (lo > 25) return 'ru';
    return 'de';
  };
  // 一般人物：名＋姓（中、日、越：姓＋名）
  Names.person = function (culture, key) {
    const L = C[culture] || C.en, h = hash(key);
    const g = L.g[h % L.g.length][0], s = L.s[(h >>> 7) % L.s.length][0];
    return L.sg ? s + g : g + '·' + s;
  };
  // 君主的繼承人：一半沿用前任的名號（尼古拉二世 → 尼古拉三世），一半是新名號
  Names.monarch = function (culture, key, prev) {
    const h = hash(key + '|m');
    const m = /^(.+?)([一二三四五六七八九十]{1,2})世$/.exec(String(prev || '').replace(/（.*）$/, ''));
    if (m && toNum(m[2]) && h % 2 === 0) return m[1] + toZh(Math.min(19, toNum(m[2]) + 1)) + '世';
    const L = C[culture] || C.en;
    if (L.sg) return Names.person(culture, key);
    return L.g[(h >>> 3) % L.g.length][0] + toZh(1 + (h >>> 9) % 3) + '世';
  };
  // 宗主國派任的總督
  Names.governor = function (culture, key) { return Names.person(culture, key) + '（總督）'; };

  // 翻譯：把上面產生的名字（與 EXTRA 裡的名字）換成拉丁字母寫法；不是這種名字時回傳 null
  Names.translate = function (s, lang) {
    if (!s || !/[㐀-鿿]/.test(s)) return null;
    let num = '';
    let base = s;
    const m = /^(.+?)([一二三四五六七八九十]{1,2})世$/.exec(s);
    if (m && toNum(m[2])) { base = m[1]; num = ' ' + toRoman(toNum(m[2])); }
    let parts = null;
    if (base.includes('·')) { parts = base.split('·'); if (!parts.every((p) => ROMAN.has(p))) parts = null; }
    else if (ROMAN.has(base)) parts = [base];
    else {
      for (const n of [1, 2]) {
        const a = base.slice(0, n), b = base.slice(n);
        if (ROMAN.has(a) && ROMAN.has(b) && CJK.has(a) && CJK.has(b)) { parts = [a, b]; break; }
      }
    }
    if (!parts) return null;
    if (lang === 'ja' && parts.every((p) => CJK.has(p))) return s; // 日文介面：漢字名照寫
    return parts.map((p) => ROMAN.get(p)).join(' ') + num;
  };
})(typeof window !== 'undefined' ? window : globalThis);
