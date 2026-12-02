/* 随堂测 · 掌握度题库 —— 核心逻辑
 * 设计要点：
 *  1) 题库只有「状态」一个事实源，已掌握/未掌握是派生视图，不复制数据
 *  2) answer_log 只追加，item_state 可重算
 *  3) 提交即判定：写流水 + 改状态 + 归库，一次性完成
 */
const Q = window.QUESTIONS;
const QMAP = new Map(Q.map(q => [q.id, q]));
const KEY = 'quizbank_v1';
const DAY = 86400000;

/* 答错时随机台词 + 音效 */
const TAUNTS = ['杂口杂口', '臭废物', '拉完了'];
const PRAISE = '可以也就一般般吧';
/* 全对 / 全错结局大字 */
const WIN_WORDS = ['牛', '神', 'King'];
const LOSE_WORDS = ['回家吧孩子....', '太废物了'];
let finaleWord = '';
let finaleKind = 'win';
let finaleReady = false;
let finaleTimer = null;
/* 四类表情包：普通答对/答错、连对/连错。每类随机抽一张 */
const MEMES = {
  right: Array.from({ length: 8 }, (_, i) => `assets/memes/right/right${i + 1}.png`),
  wrong: Array.from({ length: 5 }, (_, i) => `assets/memes/wrong/wrong${i + 1}.png`),
  hot: Array.from({ length: 2 }, (_, i) => `assets/memes/hot/hot${i + 1}.png`),
  cold: Array.from({ length: 3 }, (_, i) => `assets/memes/cold/cold${i + 1}.png`)
};
function pickMeme(ok, streak) {
  const key = ok ? (streak >= 2 ? 'hot' : 'right') : (streak <= -2 ? 'cold' : 'wrong');
  const arr = MEMES[key];
  return arr[Math.floor(Math.random() * arr.length)];
}
/* 答错人物：默认用 PNG 静图；若把真正的 GIF 放到 assets/laugh.gif，会自动换用动图 */
let LAUGH_SRC = 'assets/laugh.png';
(function probeGif() {
  const probe = new Image();
  probe.onload = () => { LAUGH_SRC = 'assets/laugh.gif'; };
  probe.src = 'assets/laugh.gif';
})();
let laughAudio = null;
function stopLaugh() {
  if (laughAudio) { try { laughAudio.pause(); laughAudio.currentTime = 0; } catch (e) {} }
}
function playLaugh() {
  if (ST.sound === false) return;
  try {
    if (!laughAudio) {
      laughAudio = new Audio('assets/laugh.mp3');
      laughAudio.preload = 'auto';
      laughAudio.volume = 0.9;
    }
    laughAudio.currentTime = 0;
    const p = laughAudio.play();
    if (p && p.catch) p.catch(() => {});
  } catch (e) {}
}

/* ---------------- 存储 ---------------- */
function defaultState() {
  return { v: 1, policy: { n: 1 }, sound: true, items: {}, log: [] };
}
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const s = JSON.parse(raw);
    s.policy = s.policy || { n: 1 };
    if (s.sound === undefined) s.sound = true;
    s.items = s.items || {};
    s.log = s.log || [];
    return s;
  } catch (e) { return defaultState(); }
}
let ST = load();
function save() { try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch (e) {} }

function item(qid) {
  if (!ST.items[qid]) ST.items[qid] = { state: 'new', streak: 0, right: 0, wrong: 0, last: 0, masteredAt: 0 };
  return ST.items[qid];
}
function stateOf(qid) { return ST.items[qid] ? ST.items[qid].state : 'new'; }

/* ---------------- 判定与标记 ---------------- */
function applyResult(qid, ok, mode) {
  const it = item(qid);
  const was = it.state;
  it.last = Date.now();
  it.answered = (it.answered || 0) + 1;
  if (ok) {
    it.right++;
    it.streak++;
    if (it.streak >= ST.policy.n) {
      it.state = 'mastered';
      if (!it.masteredAt) it.masteredAt = Date.now();
    } else if (was === 'mastered') {
      it.state = 'mastered';
    } else {
      it.state = 'learning';
    }
  } else {
    it.wrong++;
    it.streak = 0;
    it.state = 'learning';
    if (was === 'mastered') it.lastLost = Date.now();
  }
  ST.log.push({ q: qid, ok: ok ? 1 : 0, m: mode || 'test', t: Date.now() });
  if (ST.log.length > 3000) ST.log = ST.log.slice(-2000);
  save();
  return was !== 'mastered' && it.state === 'mastered';
}

/* ---------------- 统计 ---------------- */
function counts() {
  let m = 0, l = 0, n = 0;
  Q.forEach(q => {
    const s = stateOf(q.id);
    if (s === 'mastered') m++; else if (s === 'learning') l++; else n++;
  });
  return { total: Q.length, m, l, n };
}
function logStats() {
  const t = ST.log.length;
  const ok = ST.log.filter(x => x.ok).length;
  return { total: t, ok, rate: t ? Math.round(ok / t * 100) : 0 };
}
function wrongBook() { return Q.filter(q => ST.items[q.id] && ST.items[q.id].wrong > 0); }

/* ---------------- 抽题 ---------------- */
function candidates(scope, unit) {
  return Q.filter(q => {
    if (unit && q.unit !== unit) return false;
    const s = stateOf(q.id);
    if (scope === 'learning') return s === 'learning';
    if (scope === 'mastered') return s === 'mastered';
    if (scope === 'new') return s === 'new';
    if (scope === 'wrong') return ST.items[q.id] && ST.items[q.id].wrong > 0;
    return true;
  });
}
function weightOf(qid) {
  const it = ST.items[qid];
  let w = 1;
  if (it) {
    w += Math.min(it.wrong, 5) * 2;
    if (it.state === 'mastered') w *= 0.25;
    if (it.last && Date.now() - it.last > 7 * DAY) w *= 1.6;
  }
  return w;
}
function sample(list, size) {
  const pool = list.map(q => ({ id: q.id, w: weightOf(q.id) }));
  const out = [];
  const n = Math.min(size, pool.length);
  for (let k = 0; k < n; k++) {
    let total = 0;
    pool.forEach(p => total += p.w);
    let r = Math.random() * total, hit = 0;
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i].w;
      if (r <= 0) { hit = i; break; }
    }
    out.push(pool[hit].id);
    pool.splice(hit, 1);
  }
  return out;
}

/* ---------------- 会话 ---------------- */
let S = { on: false, ids: [], idx: 0, picked: null, answered: false, ok: 0, wrongIds: [], gained: 0, cfg: null, streak: 0 };
let setup = { scope: 'all', unit: 0, size: 10 };
let view = 'home';
let bankTab = 'learning';
let curQid = null;

function startQuiz(cfg, presetIds) {
  const ids = presetIds || sample(candidates(cfg.scope, cfg.unit), cfg.size);
  if (!ids.length) { toast('该范围暂时没有题目'); return; }
  S = { on: true, ids, idx: 0, picked: null, answered: false, ok: 0, wrongIds: [], gained: 0, cfg, streak: 0 };
  view = 'quiz';
  render();
}

function submitAnswer() {
  const q = QMAP.get(S.ids[S.idx]);
  const ok = checkAnswer(q);
  if (ok === null) { toast('先选择或填写答案'); return; }
  S.answered = true;
  S.lastOk = ok;
  if (ok) {
    S.ok++;
    S.streak = S.streak > 0 ? S.streak + 1 : 1;
  } else {
    S.streak = S.streak < 0 ? S.streak - 1 : -1;
    S.wrongIds.push(q.id);
    S.taunt = TAUNTS[Math.floor(Math.random() * TAUNTS.length)];
    playLaugh();
  }
  S.meme = pickMeme(ok, S.streak);
  const gained = applyResult(q.id, ok, 'test');
  if (gained) S.gained++;
  render();
}
function checkAnswer(q) {
  if (S.picked === null || S.picked === '') return null;
  if (q.type === 'single') return S.picked === q.answer;
  if (q.type === 'tf') return S.picked === q.answer;
  const norm = s => String(s).trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.,;]$/, '');
  const pool = (q.accept || [q.answer]).map(norm);
  return pool.includes(norm(S.picked));
}
function nextQ() {
  stopLaugh();
  if (S.idx + 1 >= S.ids.length) {
    S.on = false;
    const total = S.ids.length;
    if (S.ok === total) {
      finaleKind = 'win';
      finaleWord = WIN_WORDS[Math.floor(Math.random() * WIN_WORDS.length)];
      view = 'finale'; finaleReady = false; render();
      return;
    }
    if (S.ok === 0) {
      finaleKind = 'lose';
      finaleWord = LOSE_WORDS[Math.floor(Math.random() * LOSE_WORDS.length)];
      view = 'finale'; finaleReady = false; render();
      return;
    }
    view = 'result'; render(); return;
  }
  S.idx++; S.picked = null; S.answered = false;
  render();
}

/* ---------------- 工具 ---------------- */
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function stemHTML(q) {
  let s = esc(q.stem);
  if (q.type === 'blank') s = s.replace(/_{3,}/g, '<span class="blank">______</span>');
  return s;
}
function ansText(q) {
  if (q.type === 'single') return q.options[q.answer];
  if (q.type === 'tf') return q.answer === 'T' ? '正确' : '错误';
  return q.answer;
}
function typeName(t) { return t === 'single' ? '单项选择' : t === 'tf' ? '判断' : '填空'; }
function ago(ts) {
  if (!ts) return '未作答';
  const d = Math.floor((Date.now() - ts) / DAY);
  if (d <= 0) return '今天';
  if (d === 1) return '昨天';
  return d + ' 天前';
}
let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 1800);
}

/* ---------------- 渲染入口 ---------------- */
const app = document.getElementById('app');
const nav = document.getElementById('tabs');

function render() {
  window.scrollTo(0, 0);
  const mood = document.getElementById('mood');
  if (view === 'finale') mood.className = 'mood hidden';
  else if (view === 'quiz' && S.streak >= 2) mood.className = 'mood on streak-' + Math.min(S.streak, 6);
  else if (view === 'quiz' && S.streak <= -2) mood.className = 'mood on bad streak-' + Math.min(-S.streak, 6);
  else mood.className = 'mood';

  if (view === 'quiz') {
    nav.style.display = 'none';
    app.innerHTML = viewQuiz();
    bindQuiz();
    return;
  }
  if (view === 'finale') {
    nav.style.display = 'none';
    app.innerHTML = viewFinale();
    bindFinale();
    return;
  }
  nav.style.display = '';
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === view));
  if (view === 'home') { app.innerHTML = viewHome(); bindHome(); }
  else if (view === 'bank') { app.innerHTML = viewBank(); bindBank(); }
  else if (view === 'stats') { app.innerHTML = viewStats(); }
  else if (view === 'settings') { app.innerHTML = viewSettings(); bindSettings(); }
  else if (view === 'result') { app.innerHTML = viewResult(); bindResult(); }
  else if (view === 'detail') { app.innerHTML = viewDetail(); bindDetail(); }
}

/* ---------------- 首页 ---------------- */
function viewHome() {
  const c = counts();
  const rate = Math.round(c.m / c.total * 100);
  const avail = candidates(setup.scope, setup.unit).length;
  const size = Math.min(setup.size, avail);
  return `
  <header class="top">
    <div><h1>随堂测</h1><div class="sub">Unit 1–4 · 共 ${c.total} 题</div></div>
    <div class="spacer"></div>
  </header>
  <main id="view">
    <div class="hero">
      <div class="hero-main">
        <div class="label">总体掌握率</div>
        <div class="big">${rate}<span>%</span></div>
        <div class="bar"><i style="width:${rate}%"></i></div>
        <div class="legend">
          <span>已掌握 <b>${c.m}</b></span>
          <span>未掌握 <b>${c.l}</b></span>
          <span>未练习 <b>${c.n}</b></span>
        </div>
      </div>
      <img class="hero-mascot" src="assets/idle.png" alt="" draggable="false">
    </div>

    <div class="sect-title">独立题库</div>
    <div class="bank-grid">
      <div class="bank learning" data-go="learning">
        <div class="n">${c.l}</div>
        <div class="t"><span class="dot" style="background:#f87171"></span>未掌握库</div>
      </div>
      <div class="bank mastered" data-go="mastered">
        <div class="n">${c.m}</div>
        <div class="t"><span class="dot" style="background:#34d399"></span>已掌握库</div>
      </div>
    </div>

    <div class="sect-title">开始一组测试</div>
    <div class="card">
      <div class="setup-row"><span class="k">出题范围</span></div>
      <div class="chips" id="scope-chips">
        ${[['all', '全部题'], ['learning', '未掌握'], ['mastered', '已掌握'], ['wrong', '错题本']].map(([k, v]) =>
          `<div class="chip ${setup.scope === k ? 'on' : ''}" data-scope="${k}">${v}</div>`).join('')}
      </div>
      <div class="setup-row" style="margin-top:14px"><span class="k">单元</span></div>
      <div class="chips" id="unit-chips">
        ${[[0, '全部'], [1, 'Unit 1'], [2, 'Unit 2'], [3, 'Unit 3'], [4, 'Unit 4']].map(([k, v]) =>
          `<div class="chip ${setup.unit === k ? 'on' : ''}" data-unit="${k}">${v}</div>`).join('')}
      </div>
      <div class="setup-row" style="margin-top:16px">
        <span class="k">题量</span>
        <div class="chips" id="size-chips">
          ${[5, 10, 20, 50].map(n =>
            `<div class="chip ${setup.size === n ? 'on' : ''}" data-size="${n}">${n} 题</div>`).join('')}
        </div>
      </div>
      <div class="setup-row"><span class="k">当前范围可用</span><span class="v">${avail} 题</span></div>
      <button class="btn primary" id="start" ${size ? '' : 'disabled'}>
        ${size ? `开始测试 · ${size} 题` : '该范围暂无题目'}
      </button>
    </div>
    <div style="height:8px"></div>
  </main>`;
}
function bindHome() {
  document.querySelectorAll('[data-scope]').forEach(el => el.onclick = () => { setup.scope = el.dataset.scope; render(); });
  document.querySelectorAll('[data-unit]').forEach(el => el.onclick = () => { setup.unit = +el.dataset.unit; render(); });
  document.querySelectorAll('[data-size]').forEach(el => el.onclick = () => { setup.size = +el.dataset.size; render(); });
  document.querySelectorAll('[data-go]').forEach(el => el.onclick = () => { bankTab = el.dataset.go; view = 'bank'; render(); });
  const b = document.getElementById('start');
  if (b) b.onclick = () => startQuiz(setup);
}

/* ---------------- 答题 ---------------- */
function viewQuiz() {
  const q = QMAP.get(S.ids[S.idx]);
  const pct = Math.round((S.idx + (S.answered ? 1 : 0)) / S.ids.length * 100);
  let body = '';
  if (q.type === 'single') {
    body = `<div class="opts">${q.options.map((o, i) => {
      let cls = 'opt';
      if (S.answered) {
        cls += ' locked';
        if (i === q.answer) cls += ' right';
        else if (i === S.picked) cls += ' wrong';
      } else if (i === S.picked) cls += ' sel';
      return `<div class="${cls}" data-opt="${i}"><span class="k">${'ABCD'[i]}</span><span>${esc(o)}</span></div>`;
    }).join('')}</div>`;
  } else if (q.type === 'tf') {
    body = `<div class="tf">${[['T', '正确'], ['F', '错误']].map(([k, v]) => {
      let cls = 'opt';
      if (S.answered) {
        cls += ' locked';
        if (k === q.answer) cls += ' right';
        else if (k === S.picked) cls += ' wrong';
      } else if (k === S.picked) cls += ' sel';
      return `<div class="${cls}" data-opt="${k}">${v}</div>`;
    }).join('')}</div>`;
  } else {
    body = `<input class="ans" id="ans-input" placeholder="填写一个词，回车提交" value="${esc(S.picked || '')}" ${S.answered ? 'disabled' : ''} autocomplete="off" autocapitalize="off" spellcheck="false">`;
  }

  let fb = '';
  if (S.answered) {
    const ok = S.lastOk;
    fb = `<div class="fb ${ok ? 'ok' : 'no'}">
      <div class="say ${ok ? 'ok' : 'no'}">
        <img class="say-img" src="${S.meme || (ok ? 'assets/proud.png' : LAUGH_SRC)}" alt="" draggable="false">
        <div class="say-bubble">${ok ? PRAISE : esc(S.taunt || TAUNTS[0])}</div>
      </div>
      <div class="ans-key">正确答案：<b>${esc(ansText(q))}</b>${q.type === 'blank' && q.accept && q.accept.length > 1 ? `　（也接受 ${esc(q.accept.filter(a => a !== q.answer).join(' / '))}）` : ''}</div>
      ${q.explanation ? `<div class="exp">${esc(q.explanation)}</div>` : ''}
    </div>`;
  }

  return `
  <div class="qhead">
    <button class="quit" id="quit">✕</button>
    <div class="pbar"><i style="width:${pct}%"></i></div>
    <div class="qcount">${S.idx + 1}/${S.ids.length}</div>
  </div>
  <main id="view">
    <div class="qtype">Unit ${q.unit} · ${typeName(q.type)}</div>
    <div class="qstem">${stemHTML(q)}</div>
    ${body}
    ${fb}
  </main>
  <div class="footer-act">
    ${S.answered
      ? `<button class="btn primary" id="next">${S.idx + 1 >= S.ids.length ? '查看结果' : '下一题'}</button>`
      : `<button class="btn primary" id="submit">提交答案</button>`}
  </div>`;
}
function bindQuiz() {
  document.getElementById('quit').onclick = () => {
    if (S.idx > 0 || S.answered) { if (!confirm('退出后本组进度不保留，确定退出？')) return; }
    S.on = false; stopLaugh(); view = 'home'; render();
  };
  document.querySelectorAll('[data-opt]').forEach(el => {
    if (S.answered) return;
    el.onclick = () => {
      const v = el.dataset.opt;
      S.picked = (QMAP.get(S.ids[S.idx]).type === 'single') ? +v : v;
      render();
      const s = document.getElementById('submit'); if (s) s.focus();
    };
  });
  const inp = document.getElementById('ans-input');
  if (inp) {
    if (!S.answered) setTimeout(() => inp.focus(), 60);
    inp.oninput = e => { S.picked = e.target.value; };
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submitAnswer(); } };
  }
  const sub = document.getElementById('submit');
  if (sub) sub.onclick = submitAnswer;
  const nx = document.getElementById('next');
  if (nx) nx.onclick = nextQ;
}

/* ---------------- 结果 ---------------- */
function viewResult() {
  const total = S.ids.length;
  const rate = Math.round(S.ok / total * 100);
  const c = counts();
  const r = 64, circ = 2 * Math.PI * r;
  const dash = circ * rate / 100;
  const color = rate >= 80 ? '#34d399' : rate >= 50 ? '#fbbf24' : '#f87171';
  return `
  <header class="top"><div><h1>本组完成</h1><div class="sub">${total} 题 · ${S.cfg ? scopeName(S.cfg) : ''}</div></div></header>
  <main id="view">
    <div class="ring">
      <svg width="148" height="148">
        <circle cx="74" cy="74" r="${r}" fill="none" stroke="#1a1f2b" stroke-width="10"/>
        ${rate > 0 ? `<circle cx="74" cy="74" r="${r}" fill="none" stroke="${color}" stroke-width="10"
          stroke-linecap="round" stroke-dasharray="${dash} ${circ}"/>` : ''}
      </svg>
      <div class="val"><div><b style="color:${color}">${rate}%</b><small>正确率</small></div></div>
    </div>
    <div class="rstats">
      <div><b style="color:#34d399">${S.ok}</b><span>答对</span></div>
      <div><b style="color:#f87171">${total - S.ok}</b><span>答错</span></div>
      <div><b>${S.gained}</b><span>新掌握</span></div>
    </div>
    <div class="card" style="font-size:13px;color:var(--muted);line-height:1.75">
      已掌握 <b style="color:var(--text)">${c.m}</b> 题，未掌握 <b style="color:var(--text)">${c.l}</b> 题，未练习 <b style="color:var(--text)">${c.n}</b> 题。
      答错的题已自动进入「未掌握库」，可随时打开单独练习。
    </div>
    <div style="height:16px"></div>
    ${S.wrongIds.length ? `<button class="btn primary" id="retry-wrong">重练本组错题 · ${S.wrongIds.length} 题</button><div style="height:10px"></div>` : ''}
    <button class="btn" id="again">再来一组相同范围</button>
    <div style="height:10px"></div>
    <button class="btn ghost" id="home">回到首页</button>
  </main>`;
}
function scopeName(cfg) {
  const s = { all: '全部题', learning: '未掌握', mastered: '已掌握', wrong: '错题本' }[cfg.scope] || '全部题';
  return cfg.unit ? s + ' · Unit ' + cfg.unit : s;
}
function bindResult() {
  const rw = document.getElementById('retry-wrong');
  if (rw) rw.onclick = () => startQuiz(S.cfg || setup, S.wrongIds.slice());
  document.getElementById('again').onclick = () => startQuiz(S.cfg || setup);
  document.getElementById('home').onclick = () => { view = 'home'; render(); };
}

/* ---------------- 全对 / 全错结局 ---------------- */
function viewFinale() {
  const win = finaleKind === 'win';
  return `
  <div class="finale ${win ? 'win' : 'lose'}" id="finale">
    <div class="finale-word" id="finale-word">${esc(finaleWord)}</div>
    <div class="finale-tip">点击任意位置继续</div>
  </div>`;
}
function bindFinale() {
  finaleReady = false;
  const el = document.getElementById('finale');
  // 2 秒内平滑过渡到全色，随后淡入大字
  finaleTimer = setTimeout(() => {
    finaleReady = true;
    document.getElementById('finale-word').classList.add('show');
  }, 2000);
  el.onclick = () => {
    if (!finaleReady) return;
    clearTimeout(finaleTimer);
    view = 'result'; render();
  };
}

/* ---------------- 题库 ---------------- */
function viewBank() {
  let list;
  if (bankTab === 'learning') list = Q.filter(q => stateOf(q.id) === 'learning');
  else if (bankTab === 'mastered') list = Q.filter(q => stateOf(q.id) === 'mastered');
  else if (bankTab === 'wrong') list = wrongBook();
  else list = Q.slice();

  const tabs = [['learning', '未掌握'], ['mastered', '已掌握'], ['wrong', '错题本'], ['all', '全部']];
  const title = { learning: '未掌握库', mastered: '已掌握库', wrong: '错题本', all: '全部题目' }[bankTab];
  const c = counts();

  const rows = list.map(q => {
    const s = stateOf(q.id);
    const it = ST.items[q.id];
    const cls = s === 'mastered' ? 'm' : s === 'learning' ? 'l' : '';
    return `<div class="li ${cls}" data-q="${q.id}">
      <div class="bar2"></div>
      <div class="txt">
        <div class="stem">${esc(q.stem)}</div>
        <div class="meta">
          <span class="tag">Unit ${q.unit}</span>
          <span class="tag">${typeName(q.type)}</span>
          <span>对 ${it ? it.right : 0} · 错 ${it ? it.wrong : 0}</span>
          <span>${s === 'mastered' ? '已掌握' : s === 'learning' ? '未掌握' : '未练习'}</span>
        </div>
      </div>
    </div>`;
  }).join('');

  return `
  <header class="top"><div><h1>${title}</h1><div class="sub">${list.length} 题 · 共 ${c.total} 题</div></div></header>
  <main id="view">
    <div class="tabs2">${tabs.map(([k, v]) => `<button data-bt="${k}" class="${bankTab === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    ${list.length ? `
      <button class="btn primary" id="practice" style="margin-bottom:14px">随机练本库 · 10 题</button>
      ${rows}` : `<div class="empty">这个库还是空的<br><span style="font-size:12px">做完一组测试后会自动归档</span></div>`}
    <div style="height:10px"></div>
  </main>`;
}
function bindBank() {
  document.querySelectorAll('[data-bt]').forEach(el => el.onclick = () => { bankTab = el.dataset.bt; render(); });
  const p = document.getElementById('practice');
  if (p) p.onclick = () => {
    const scope = bankTab === 'all' ? 'all' : bankTab;
    startQuiz({ scope, unit: 0, size: 10 });
  };
  document.querySelectorAll('[data-q]').forEach(el => el.onclick = () => { curQid = el.dataset.q; view = 'detail'; render(); });
}

/* ---------------- 题目详情 ---------------- */
function viewDetail() {
  const q = QMAP.get(curQid);
  const it = ST.items[curQid];
  const s = stateOf(curQid);
  return `
  <header class="top">
    <button class="chip" id="back" style="padding:6px 12px">‹ 返回</button>
    <div class="spacer"></div>
    <span class="badge ${s === 'mastered' ? '' : 'b'}">${s === 'mastered' ? '已掌握' : s === 'learning' ? '未掌握' : '未练习'}</span>
  </header>
  <main id="view">
    <div class="qtype">Unit ${q.unit} · ${typeName(q.type)}</div>
    <div class="qstem">${stemHTML(q)}</div>
    ${q.type === 'single' ? `<div class="opts">${q.options.map((o, i) =>
      `<div class="opt ${i === q.answer ? 'right locked' : 'locked'}"><span class="k">${'ABCD'[i]}</span><span>${esc(o)}</span></div>`).join('')}</div>`
      : q.type === 'tf' ? `<div class="fb ok"><div class="ans-key">正确答案：<b>${esc(ansText(q))}</b></div></div>`
      : `<div class="fb ok"><div class="ans-key">正确答案：<b>${esc(ansText(q))}</b>${q.accept.length > 1 ? `　（也接受 ${esc(q.accept.filter(a => a !== q.answer).join(' / '))}）` : ''}</div></div>`}
    ${q.explanation ? `<div class="fb" style="margin-top:10px"><div class="exp" style="margin-top:0">${esc(q.explanation)}</div></div>` : ''}

    <div class="card" style="margin-top:14px">
      <div class="stat-line"><span class="k">作答次数</span><span class="v">${it ? (it.right + it.wrong) : 0}</span></div>
      <div class="stat-line"><span class="k">答对 / 答错</span><span class="v">${it ? it.right : 0} / ${it ? it.wrong : 0}</span></div>
      <div class="stat-line"><span class="k">连续答对</span><span class="v">${it ? it.streak : 0}</span></div>
      <div class="stat-line" style="margin-bottom:0"><span class="k">最近作答</span><span class="v">${it ? ago(it.last) : '未作答'}</span></div>
    </div>

    <div style="height:14px"></div>
    <div class="chips" style="justify-content:center">
      <div class="chip" id="m-master">手动标记已掌握</div>
      <div class="chip" id="m-learn">手动标记未掌握</div>
    </div>
  </main>`;
}
function bindDetail() {
  document.getElementById('back').onclick = () => { view = 'bank'; render(); };
  document.getElementById('m-master').onclick = () => {
    const it = item(curQid); it.state = 'mastered'; it.streak = Math.max(it.streak, ST.policy.n); it.masteredAt = Date.now(); save();
    toast('已移入已掌握库'); render();
  };
  document.getElementById('m-learn').onclick = () => {
    const it = item(curQid); it.state = 'learning'; it.streak = 0; save();
    toast('已移入未掌握库'); render();
  };
}

/* ---------------- 统计 ---------------- */
function viewStats() {
  const c = counts();
  const ls = logStats();
  const rate = Math.round(c.m / c.total * 100);
  const byUnit = [1, 2, 3, 4].map(u => {
    const qs = Q.filter(q => q.unit === u);
    const m = qs.filter(q => stateOf(q.id) === 'mastered').length;
    const l = qs.filter(q => stateOf(q.id) === 'learning').length;
    return { u, total: qs.length, m, l, n: qs.length - m - l };
  });
  const byType = [['single', '单选'], ['blank', '填空'], ['tf', '判断']].map(([t, name]) => {
    const qs = Q.filter(q => q.type === t);
    const m = qs.filter(q => stateOf(q.id) === 'mastered').length;
    return { name, total: qs.length, m, pct: Math.round(m / qs.length * 100) };
  });

  return `
  <header class="top"><div><h1>学习统计</h1><div class="sub">掌握阈值：连续答对 ${ST.policy.n} 题</div></div></header>
  <main id="view">
    <div class="card">
      <div class="stat-line"><span class="k">总体掌握率</span><span class="v" style="color:#34d399">${rate}%</span></div>
      <div class="stat-line"><span class="k">累计作答</span><span class="v">${ls.total} 次</span></div>
      <div class="stat-line"><span class="k">历史正确率</span><span class="v">${ls.rate}%</span></div>
      <div class="stat-line" style="margin-bottom:0"><span class="k">错题本</span><span class="v">${wrongBook().length} 题</span></div>
    </div>

    <div class="sect-title">按单元</div>
    <div class="card">
      ${byUnit.map(u => `
        <div class="ubar">
          <div class="h"><span>Unit ${u.u} · ${u.m}/${u.total}</span><span>${Math.round(u.m / u.total * 100)}%</span></div>
          <div class="t">
            <i class="m2" style="width:${u.m / u.total * 100}%"></i>
            <i class="l2" style="width:${u.l / u.total * 100}%"></i>
            <i class="n2" style="width:${u.n / u.total * 100}%"></i>
          </div>
        </div>`).join('')}
      <div style="font-size:11px;color:var(--dim);margin-top:2px">绿 = 已掌握　红 = 未掌握　灰 = 未练习</div>
    </div>

    <div class="sect-title">按题型</div>
    <div class="card">
      ${byType.map(t => `
        <div class="stat-line">
          <span class="k">${t.name}（${t.m}/${t.total}）</span>
          <span class="v" style="color:${t.pct >= 80 ? '#34d399' : t.pct >= 50 ? '#fbbf24' : '#f87171'}">${t.pct}%</span>
        </div>`).join('')}
    </div>
  </main>`;
}

/* ---------------- 设置 ---------------- */
function viewSettings() {
  return `
  <header class="top"><div><h1>设置</h1><div class="sub">判定规则与数据</div></div></header>
  <main id="view">
    <div class="card">
      <div class="set-row">
        <div><div class="k">掌握判定</div><div class="d">连续答对 N 题才算掌握。N=1 即「答对即掌握」。答错立即降级。</div></div>
        <div class="seg" id="policy-seg">
          ${[1, 2, 3].map(n => `<button data-n="${n}" class="${ST.policy.n === n ? 'on' : ''}">${n}</button>`).join('')}
        </div>
      </div>
      <div class="set-row">
        <div><div class="k">答错音效</div><div class="d">答错时播放表情音效，随时可关。</div></div>
        <button class="chip" id="sound">${ST.sound === false ? '已关闭' : '已开启'}</button>
      </div>
      <div class="set-row">
        <div><div class="k">抽题加权</div><div class="d">错得越多越容易被抽到；已掌握的题权重降到 25%；超过 7 天没做的题加权 1.6 倍。</div></div>
        <span class="badge">已启用</span>
      </div>
      <div class="set-row">
        <div><div class="k">一次测试内不重复</div><div class="d">同一组题目里每道题只出现一次。</div></div>
        <span class="badge">已启用</span>
      </div>
    </div>

    <div class="sect-title">数据</div>
    <div class="card">
      <div class="set-row">
        <div><div class="k">导出学习记录</div><div class="d">包含每道题的状态、对错次数与全部作答流水。</div></div>
        <button class="chip" id="export">导出</button>
      </div>
      <div class="set-row">
        <div><div class="k">导入记录</div><div class="d">从导出的 JSON 恢复进度。</div></div>
        <button class="chip" id="import">选择文件</button>
      </div>
      <div class="set-row">
        <div><div class="k">清空全部进度</div><div class="d">题目本身不会删除，只重置掌握状态与流水。</div></div>
        <button class="chip" id="reset" style="color:#f87171">重置</button>
      </div>
    </div>

    <div class="sect-title">关于题库</div>
    <div class="card" style="font-size:12.5px;color:var(--muted);line-height:1.8">
      题目来自 Unit 1–4 练习卷，共 ${Q.length} 题（单选 100 · 填空 40 · 判断 60）。<br>
      填空题忽略大小写与多余空格；判断题按原文语义判定对错。<br>
      答案与解析为自动整理，如与原卷有出入可在 <code>data.js</code> 中直接修正。
    </div>
  </main>`;
}
function bindSettings() {
  document.querySelectorAll('#policy-seg button').forEach(b => b.onclick = () => {
    ST.policy.n = +b.dataset.n; save(); toast('已设为连续答对 ' + ST.policy.n + ' 题');
    render();
  });
  document.getElementById('sound').onclick = () => {
    ST.sound = ST.sound === false; save(); stopLaugh();
    toast(ST.sound ? '答错音效已开启' : '答错音效已关闭'); render();
  };
  document.getElementById('export').onclick = () => {
    const blob = new Blob([JSON.stringify(ST, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'quizbank-progress-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    toast('已导出');
  };
  document.getElementById('import').onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const d = JSON.parse(r.result);
          if (!d.items) throw 0;
          ST = Object.assign(defaultState(), d);
          save(); toast('导入成功'); render();
        } catch (e) { toast('文件格式不对'); }
      };
      r.readAsText(f);
    };
    inp.click();
  };
  document.getElementById('reset').onclick = () => {
    if (!confirm('确定清空全部学习进度？此操作不可撤销。')) return;
    ST = defaultState(); save(); toast('已重置'); view = 'home'; render();
  };
}

/* ---------------- 导航 ---------------- */
nav.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const t = b.dataset.tab;
  if (view === 'quiz' && S.on) { if (!confirm('正在答题，离开将丢失本组进度，确定？')) return; S.on = false; }
  view = t; render();
});

render();
