// 發布平台（只跟介面有關：不讀寫任何模擬數值、不寫進 commandLog）
//
// 同一份遊戲會放在不同的網站：GitHub Pages、itch.io、CrazyGames。
// 一般版本什麼都不用設定（平台＝web）。CrazyGames 版本由 tools/pack-crazygames.js 打包時，
// 在 index.html 最前面加上 window.WS_PLATFORM = 'crazygames' 與 CrazyGames 的 SDK。
//
// CrazyGames 的規定（docs.crazygames.com，2026-12 查詢）：
//   - 遊戲裡不能有連到其他平台的連結 → 隱藏「支持作者」（Ko-fi／Portaly）與「意見回饋」（送到外部表單、可留聯絡方式）。
//   - 要用 SDK 告訴平台「開始玩／離開遊戲畫面」（gameplayStart／gameplayStop），並尊重平台的靜音設定。
//   - SDK 只在 CrazyGames 網站上有作用；在別的網址或 SDK 載入失敗時，下面每個呼叫都會安靜地略過，遊戲照常可玩。
(function (root) {
  const WS = (root.WS = root.WS || {});
  const P = (WS.Platform = {});
  P.id = typeof root.WS_PLATFORM === 'string' && root.WS_PLATFORM ? root.WS_PLATFORM : 'web';
  // 這個平台允不允許遊戲裡出現外部連結（贊助頁、外部意見表單）
  P.external = P.id !== 'crazygames';

  // ---------------- CrazyGames SDK ----------------
  let sdk = null, ready = false, playing = null, wantPlaying = false;
  function cg() {
    const c = root.CrazyGames && root.CrazyGames.SDK;
    return c && ready && c.environment !== 'disabled' ? c : null;
  }
  function call(fn) { try { const c = cg(); if (c) fn(c); } catch (e) { /* SDK 出錯不影響遊戲 */ } }

  // 平台的靜音設定（廣告播放時或玩家在平台上按靜音）：優先於遊戲自己的音樂開關
  P.muted = false;
  function applyMute(m) { P.muted = !!m; if (WS.Music && WS.Music.setPlatformMute) WS.Music.setPlatformMute(P.muted); }

  P.init = function () {
    if (P.id !== 'crazygames' || !root.CrazyGames || !root.CrazyGames.SDK || sdk) return Promise.resolve(false);
    sdk = root.CrazyGames.SDK;
    let p;
    try { p = Promise.resolve(sdk.init()); } catch (e) { p = Promise.reject(e); }
    return p.then(() => {
      ready = true;
      call((c) => {
        applyMute(c.game.settings && c.game.settings.muteAudio);
        c.game.addSettingsChangeListener((s) => applyMute(s && s.muteAudio));
      });
      P.gameplay(wantPlaying);
      return true;
    }, () => false);
  };
  // 玩家在遊戲畫面（世界正在進行）＝true；開始畫面、設定畫面＝false。重複呼叫只送一次。
  P.gameplay = function (on) {
    wantPlaying = !!on;
    if (!ready || playing === wantPlaying) return;
    playing = wantPlaying;
    call((c) => { if (playing) c.game.gameplayStart(); else c.game.gameplayStop(); });
  };
  // 特別的時刻（例如人類走向星際）：平台會放一點慶祝效果
  P.happy = function () { call((c) => c.game.happytime()); };

  // 所有檔案都在打開網頁時一次載入，載入完才執行到這裡，所以不用另外回報載入進度（loadingStart／Stop 在正式上架前是選用）
  if (P.id === 'crazygames') P.init();
})(typeof window !== 'undefined' ? window : globalThis);
