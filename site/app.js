(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const DONE_KEY = 'ipadBatt.done.v1';
  const PREF_KEY = 'ipadBatt.pref.v1';
  const REFRESH_MS = 5 * 60 * 1000;
  const STALE_DATA_MIN = 70;
  const APP_VERSION = '1.4.6';
  const FLAG = {
    critical: { t: '電量危險', c: 'var(--crit)' },
    low: { t: '電量偏低', c: 'var(--low)' },
    night: { t: '半夜沒充飽', c: 'var(--night)' },
    persist: { t: '連續低電量', c: 'var(--crit)' },
    stale: { t: '很久沒回報', c: 'var(--stale)' },
  };
  const PROBLEM = ['critical', 'low', 'night', 'persist'];
  let data = null;
  let dataReadFailed = false;
  let done = load(DONE_KEY, {});
  const pref = Object.assign({ showTeacher: false, hideDone: false }, load(PREF_KEY, {}));

  function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function isCharging(d) {
    if (d.flags.includes('stale') || d.battery == null || d.battery >= 100) return false;
    if (d.trend != null) return d.trend > 0;
    if (d.history && d.history.length >= 2) {
      const prev = d.history[d.history.length - 2][1];
      const curr = d.history[d.history.length - 1][1];
      return curr > prev;
    }
    return false;
  }

  function color(d) {
    if (d.flags.includes('stale')) return 'var(--stale)';
    if (d.battery == null) return 'var(--stale)';
    if (d.battery < data.thresholds.critical) return 'var(--crit)';
    if (d.battery < data.thresholds.low) return 'var(--low)';
    return 'var(--ok)';
  }
  function ago(iso) {
    if (!iso) return '從未回報';
    const m = Math.max(0, (Date.now() - Date.parse(iso)) / 60000);
    if (m < 1) return '剛剛';
    if (m < 60) return `${Math.round(m)} 分鐘前`;
    if (m < 60 * 24) return `${Math.round(m / 60)} 小時前`;
    const d = Math.round(m / 1440);
    return d < 60 ? `${d} 天前` : `${Math.round(d / 30)} 個月前`;
  }
  function when(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  const slotNo = (d) => {
    if (d.slot == null) return '—';
    const m = /(?:^|[-_])(\d+)[-_](\d+)$/.exec(d.name || '');
    return m && Number(m[2]) === d.slot ? `${Number(m[1])}-${String(d.slot).padStart(2, '0')}` : String(d.slot).padStart(2, '0');
  };
  const where = (d) => d.kind === 'other' ? d.name : `${d.cartLabel}${d.slot != null ? ` ${slotNo(d)} 號` : ''}`;
  const doneKey = (d) => `${d.id}@${d.reportedAt}`;
  const isDone = (d) => !!done[doneKey(d)];
  const todoColor = (d) => (color(d) === 'var(--ok)' && d.flags.includes('night') ? 'var(--night)' : color(d));
  const batt = (d, c = color(d)) => `<span class="batt${isCharging(d) ? ' charging' : ''}" style="--c:${c};--p:${d.battery ?? 0}"><span>${d.battery ?? '?'}%</span></span>`;
  const tags = (d) => d.flags.filter((f) => FLAG[f]).map((f) => `<span class="tag" style="--t:${FLAG[f].c}">${FLAG[f].t}</span>`).join('');

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2200);
  }

  let hoverTip = null;
  function ensureHoverTip() {
    if (hoverTip) return hoverTip;
    hoverTip = document.createElement('div');
    hoverTip.id = 'slotHoverTip';
    Object.assign(hoverTip.style, {
      position: 'fixed',
      display: 'none',
      pointerEvents: 'none',
      zIndex: '9999',
      background: 'rgba(17, 24, 39, 0.95)',
      color: '#fff',
      padding: '10px 12px',
      borderRadius: '10px',
      boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
      fontSize: '13px',
      lineHeight: '1.45',
      minWidth: '185px',
      maxWidth: '260px',
      border: '1px solid rgba(255,255,255,0.12)',
    });
    document.body.appendChild(hoverTip);
    return hoverTip;
  }

  function showHoverTip(d, e) {
    const tip = ensureHoverTip();
    const flagText = d.flags.filter((f) => FLAG[f]).map((f) => FLAG[f].t).join('、');
    const charging = isCharging(d);
    tip.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:4px">
        <strong style="font-size:14px">${esc(where(d))}</strong>
        <span style="font-weight:700;padding:1px 7px;border-radius:999px;background:rgba(255,255,255,0.15);font-size:12px">${d.battery ?? '?'}%${charging ? ' ⚡' : ''}</span>
      </div>
      <div style="color:#d1d5db;font-size:12px">${esc(d.name)}</div>
      <div style="color:#9ca3af;font-size:12px;margin-top:2px">回報：${when(d.reportedAt)}（${ago(d.reportedAt)}）</div>
      ${charging ? `<div style="margin-top:4px;color:#93c5fd;font-size:12px;font-weight:600">〰 電量上升中（充電中）</div>` : ''}
      ${flagText ? `<div style="margin-top:4px;color:#fca5a5;font-size:12px;font-weight:600">⚠ ${esc(flagText)}</div>` : (!charging ? `<div style="margin-top:5px;color:#6ee7b7;font-size:12px">✓ 狀態正常</div>` : '')}
      <div style="margin-top:4px;color:#9ca3af;font-size:11px">點擊查看歷史曲線</div>`;
    tip.style.display = 'block';
    moveHoverTip(e);
  }

  function moveHoverTip(e) {
    if (!hoverTip || hoverTip.style.display === 'none') return;
    const pad = 14;
    const rect = hoverTip.getBoundingClientRect();
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    if (x + rect.width > window.innerWidth - 8) x = e.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 8) y = e.clientY - rect.height - pad;
    hoverTip.style.left = `${Math.max(8, x)}px`;
    hoverTip.style.top = `${Math.max(8, y)}px`;
  }

  function hideHoverTip() {
    if (hoverTip) hoverTip.style.display = 'none';
  }

  async function fetchData() {
    const st = $('#status');
    try {
      const res = await fetch(`data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status);
      data = await res.json();
      dataReadFailed = false;
      const valid = new Set(data.devices.map(doneKey));
      done = Object.fromEntries(Object.entries(done).filter(([k]) => valid.has(k)));
      save(DONE_KEY, done);
      render();
      return true;
    } catch (e) {
      dataReadFailed = true;
      st.className = 'status error';
      $('#statusText').textContent = data ? '讀取資料失敗，目前顯示上次資料，稍後會自動再試' : '讀取資料失敗，稍後會自動再試';
      return false;
    }
  }

  function applyConfig() {
    const sc = data.school || {}, th = data.thresholds;
    document.querySelectorAll('[data-school]').forEach((el) => { if (sc[el.dataset.school]) el.textContent = sc[el.dataset.school]; });
    if (sc.shortName) document.title = `iPad 電量監控站｜${sc.shortName}${sc.team || ''}`;
    const hm = (s) => (s ? s.replace(/^0(\d):/, '$1:') : s);
    const v = { low: th.low, critical: th.critical, lowMinus1: th.low - 1, nightFull: th.nightFull,
      staleDays: Math.round(th.staleHours / 24), nightStart: hm(th.nightStart), nightEnd: hm(th.nightEnd) };
    document.querySelectorAll('[data-t]').forEach((el) => { if (v[el.dataset.t] != null) el.textContent = v[el.dataset.t]; });
  }

  function renderStatus() {
    if (dataReadFailed) return;
    const age = (Date.now() - Date.parse(data.generatedAt)) / 60000;
    $('#status').className = 'status ' + (age < STALE_DATA_MIN ? 'fresh' : 'old');
    $('#statusText').textContent = `資料更新於 ${when(data.generatedAt)}（${ago(data.generatedAt)}）${data.inventoryCommandAt ? `・${ago(data.inventoryCommandAt)}已請平板回報` : ''}${age >= STALE_DATA_MIN ? '・自動更新可能延遲' : ''}`;
  }

  function todoItems() {
    return data.devices
      .filter((d) => (d.kind === 'student' || (pref.showTeacher && d.kind === 'teacher')))
      .filter((d) => !d.flags.includes('stale') && d.flags.some((f) => PROBLEM.includes(f)))
      .sort((a, b) => (isDone(a) - isDone(b)) || ((b.flags.includes('critical') || b.flags.includes('persist')) - (a.flags.includes('critical') || a.flags.includes('persist'))) || (a.battery - b.battery));
  }

  function renderTiles() {
    const s = data.summary, th = data.thresholds;
    const lowAll = data.devices.filter((d) => d.battery != null && d.battery < data.thresholds.low && !d.flags.includes('stale')).length;
    const tiles = [
      { n: s.needCheck, l: '學生機要檢查', sub: '充電車上電量有狀況', c: 'var(--brand)', go: '#todo' },
      { n: data.devices.filter((d) => d.kind === 'student' && d.flags.includes('critical') && !d.flags.includes('stale')).length, l: `學生機低於 ${th.critical}%`, sub: '最優先處理', c: 'var(--crit)', go: '#todo' },
      { n: data.devices.filter((d) => d.flags.includes('night')).length, l: '半夜沒充飽', sub: `${nightRange()} 回報不到 ${th.nightFull}%`, c: 'var(--night)', go: '#todo' },
      { n: lowAll, l: `全校低於 ${th.low}%`, sub: `含老師機・共 ${s.total} 台`, c: 'var(--low)', go: '#carts' },
      { n: s.stale, l: `${staleDays()} 天以上沒回報`, sub: '電量資料已過期', c: 'var(--stale)', go: '#staleList' },
    ];
    $('#tiles').innerHTML = tiles.map((t) => `<button class="tile" data-go="${t.go}" style="--c:${t.c}"><div class="num">${t.n}</div><div class="lbl">${t.l}</div><small>${t.sub}</small></button>`).join('');
    $('#tiles').querySelectorAll('.tile').forEach((b) => b.addEventListener('click', () => document.querySelector(b.dataset.go).scrollIntoView({ behavior: 'smooth', block: 'start' })));
  }

  const staleDays = () => Math.round(data.thresholds.staleHours / 24);
  const nightRange = () => `${(data.thresholds.nightStart || '00:00').replace(/^0(\d):/, '$1:')}–${(data.thresholds.nightEnd || '07:30').replace(/^0(\d):/, '$1:')}`;

  function renderTodo() {
    let items = todoItems();
    const allCount = items.length;
    if (pref.hideDone) items = items.filter((d) => !isDone(d));
    $('#todoList').innerHTML = items.length ? items.map((d) => `
      <div class="todo ${isDone(d) ? 'done' : ''}" style="--c:${todoColor(d)}">
        ${batt(d, todoColor(d))}
        <button class="open" data-id="${d.id}" type="button">
          <div class="where">${esc(where(d))}</div>
          <div class="meta">${esc(d.name)}・${ago(d.reportedAt)}回報${d.trend != null && d.trend !== 0 ? `・比上次${d.trend > 0 ? '多' : '少'} ${Math.abs(d.trend)}%` : ''}</div>
          <div class="tags">${tags(d)}</div>
        </button>
        <label class="done-box"><input type="checkbox" data-done="${d.id}" ${isDone(d) ? 'checked' : ''}>已檢查</label>
      </div>`).join('') : `<div class="empty">${allCount ? '已檢查的平板目前已隱藏；取消「隱藏已檢查」可再次查看。' : '目前沒有符合條件的待檢查平板，未回報的平板請另行確認。'}</div>`;
  }

  function renderCarts() {
    const groups = new Map();
    for (const d of data.devices) {
      const k = d.cartLabel; if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(d);
    }
    const order = data.carts || [];
    const keys = [...groups.keys()].sort((a, b) => (order.indexOf(a) + 99) % 99 - (order.indexOf(b) + 99) % 99);
    $('#carts').innerHTML = keys.map((k) => {
      const list = groups.get(k).sort((a, b) => (a.slot ?? 999) - (b.slot ?? 999) || a.name.localeCompare(b.name));
      const bad = list.filter((d) => !d.flags.includes('stale') && d.flags.some((f) => PROBLEM.includes(f))).length;
      const stale = list.filter((d) => d.flags.includes('stale')).length;
      return `<div class="cart"><div class="cart-head"><h3>${esc(k)}</h3>
        <span class="sum">${list.length} 台${bad ? `・<b>${bad} 台要注意</b>` : (stale ? '' : '・正常')}${stale ? `・${stale} 台沒回報` : ''}</span></div>
        <div class="slots">${list.map((d) => `<button class="slot ${d.flags.includes('stale') ? 'stale' : ''} ${!d.flags.includes('stale') && d.flags.some((f) => PROBLEM.includes(f)) ? 'flag' : ''} ${isCharging(d) ? 'charging' : ''}"
          style="--c:${color(d)};--p:${d.battery ?? 0};--o:${d.flags.includes('night') || d.flags.includes('persist') ? 'var(--night)' : color(d)}" data-id="${d.id}" type="button">
          <span class="n">${slotNo(d)}</span><span class="v">${d.battery ?? '?'}</span></button>`).join('')}</div></div>`;
    }).join('');
  }

  function renderStale() {
    const all = data.devices.filter((d) => d.flags.includes('stale'));
    if (!all.length) { $('#staleList').innerHTML = `<div class="empty">全部平板 ${staleDays()} 天內都有回報 👍</div>`; return; }
    $('#staleList').innerHTML = cartGroups().map(([label, list]) => {
      const st = list.filter((d) => d.flags.includes('stale'));
      if (!st.length) return '';
      const items = st.map((d) => `<button class="stale-item" data-id="${d.id}" type="button">${d.kind === 'other' ? esc(d.name) : `${slotNo(d)} 號`}<small>${d.battery ?? '?'}%・${ago(d.reportedAt)}</small></button>`).join('');
      return `<div class="cart stale-cart"><div class="cart-head"><h3>${esc(label)}</h3>
        <span class="sum">${st.length} 台沒回報・共 ${list.length} 台</span></div>
        <div class="stale-items">${items}</div></div>`;
    }).join('');
  }

  function chartSvg(hist, canPan) {
    const W = 560, H = 180, P = 28;
    const t0 = Date.parse(hist[0][0]), t1 = Date.parse(hist[hist.length - 1][0]);
    const x = (t) => P + ((Date.parse(t) - t0) / Math.max(1, t1 - t0)) * (W - P * 2);
    const y = (v) => H - P - (v / 100) * (H - P * 2);
    const pts = hist.map(([t, v]) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const dots = hist.map(([t, v]) => `<circle cx="${x(t).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3.5" fill="#1f6f5c" data-t="${esc(when(t))}" data-v="${v}"><title>${when(t)}：${v}%</title></circle>`).join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="電量變化圖" style="user-select:none;cursor:${canPan ? 'grab' : 'default'}">
      <line x1="${P}" x2="${W - P}" y1="${y(data.thresholds.low)}" y2="${y(data.thresholds.low)}" stroke="#e8890c" stroke-dasharray="4 4"/>
      <text x="${P}" y="${y(data.thresholds.low) - 4}" font-size="11" fill="#e8890c">${data.thresholds.low}%</text>
      <line x1="${P}" x2="${W - P}" y1="${y(0)}" y2="${y(0)}" stroke="#ddd"/>
      <line x1="${P}" x2="${W - P}" y1="${y(100)}" y2="${y(100)}" stroke="#eee"/>
      <line class="chart-guide" x1="0" x2="0" y1="${P}" y2="${H - P}" stroke="#dc2626" stroke-width="1" stroke-dasharray="3 3" opacity="0.6" style="display:none"/>
      <polyline points="${pts}" fill="none" stroke="#1f6f5c" stroke-width="2.5" stroke-linejoin="round"/>
      ${dots}
      <circle class="chart-focus" cx="0" cy="0" r="6" fill="#dc2626" stroke="#fff" stroke-width="2" style="display:none;pointer-events:none"/>
      <text x="${P}" y="${H - 6}" font-size="11" fill="#777">${when(hist[0][0])}</text>
      <text x="${W - P}" y="${H - 6}" font-size="11" fill="#777" text-anchor="end">${when(hist[hist.length - 1][0])}</text>
    </svg>`;
  }

  function chart(hist) {
    if (!hist || hist.length < 2) return '<p class="chart-cap">電量紀錄還不夠多，監控站會持續累積（最多 14 天、80 筆）。</p>';
    const ranges = [
      { k: 'all', label: '全部' },
      { k: '24', label: '24h' },
      { k: '12', label: '12h' },
      { k: '6', label: '6h' },
      { k: '3', label: '3h' },
    ];
    const btns = ranges.map((r) => `<button type="button" class="chart-range-btn" data-range="${r.k}" style="cursor:pointer;padding:2px 9px;border-radius:999px;border:1px solid #d1d5db;background:${r.k === 'all' ? '#1f6f5c' : '#fff'};color:${r.k === 'all' ? '#fff' : '#374151'};font-size:12px;">${r.label}</button>`).join('');
    return `<div class="chart-panel" style="margin-top:10px">
      <div class="chart-toolbar" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;flex-wrap:wrap">
        <span style="font-size:12px;color:#666">時間範圍：</span>
        <div style="display:flex;gap:4px;flex-wrap:wrap">${btns}</div>
      </div>
      <div class="chart-wrap" style="position:relative">
        <div class="chart-svg-box">${chartSvg(hist, false)}</div>
        <div class="chart-tip" style="display:none;position:absolute;pointer-events:none;background:rgba(17,24,39,0.92);color:#fff;font-size:12px;padding:4px 8px;border-radius:6px;white-space:nowrap;transform:translate(-50%,-135%);box-shadow:0 2px 6px rgba(0,0,0,0.2);z-index:10"></div>
      </div>
      <p class="chart-cap">每個點是平板回報給 Jamf 的電量（最多 14 天、80 筆）。可點按鈕或滾輪縮放，放大後可用小手左右拖曳。</p>
    </div>`;
  }

  function bindChart(fullHist) {
    const panel = $('#detailBody .chart-panel');
    if (!panel || !fullHist || fullHist.length < 2) return;
    const svgBox = panel.querySelector('.chart-svg-box');
    const tip = panel.querySelector('.chart-tip');
    const buttons = [...panel.querySelectorAll('.chart-range-btn')];

    let viewStart = 0;
    let viewEnd = fullHist.length - 1;
    let isDragging = false;
    let dragStartX = 0;
    let dragOrigStart = 0;
    let dragOrigEnd = 0;
    let dragSvgWidth = 504;

    function setActiveBtn(key) {
      buttons.forEach((b) => {
        const active = b.dataset.range === key;
        b.style.background = active ? '#1f6f5c' : '#fff';
        b.style.color = active ? '#fff' : '#374151';
        b.style.borderColor = active ? '#1f6f5c' : '#d1d5db';
      });
    }

    function renderView() {
      const total = fullHist.length;
      const canPan = (viewEnd - viewStart + 1) < total;
      const slice = fullHist.slice(viewStart, viewEnd + 1);
      svgBox.innerHTML = chartSvg(slice, canPan);
      tip.style.display = 'none';
      const svg = svgBox.querySelector('svg');
      const guide = svg.querySelector('.chart-guide');
      const focus = svg.querySelector('.chart-focus');
      const circles = [...svg.querySelectorAll('circle[data-t]')].map((el) => ({
        cx: Number(el.getAttribute('cx')),
        cy: Number(el.getAttribute('cy')),
        t: el.dataset.t,
        v: el.dataset.v,
      }));

      if (isDragging) {
        svg.style.cursor = 'grabbing';
      }

      svg.addEventListener('mousedown', (e) => {
        if (!canPan || e.button !== 0) return;
        e.preventDefault();
        isDragging = true;
        dragStartX = e.clientX;
        dragOrigStart = viewStart;
        dragOrigEnd = viewEnd;
        const rect = svg.getBoundingClientRect();
        dragSvgWidth = Math.max(1, rect.width * ((560 - 56) / 560));
        svg.style.cursor = 'grabbing';
        guide.style.display = 'none';
        focus.style.display = 'none';
        tip.style.display = 'none';
      });

      svg.addEventListener('mousemove', (e) => {
        if (isDragging) return;
        const rect = svg.getBoundingClientRect();
        const mx = ((e.clientX - rect.left) / rect.width) * 560;
        let best = circles[0];
        let minDist = Math.abs(mx - best.cx);
        for (const c of circles) {
          const dist = Math.abs(mx - c.cx);
          if (dist < minDist) { minDist = dist; best = c; }
        }
        guide.setAttribute('x1', best.cx);
        guide.setAttribute('x2', best.cx);
        guide.style.display = '';
        focus.setAttribute('cx', best.cx);
        focus.setAttribute('cy', best.cy);
        focus.style.display = '';
        tip.textContent = `${best.t}・${best.v}%`;
        tip.style.left = `${(best.cx / 560) * 100}%`;
        tip.style.top = `${(best.cy / 180) * 100}%`;
        tip.style.display = '';
      });

      svg.addEventListener('mouseleave', () => {
        if (isDragging) return;
        guide.style.display = 'none';
        focus.style.display = 'none';
        tip.style.display = 'none';
      });

      svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const curLen = viewEnd - viewStart + 1;
        const step = Math.max(1, Math.round(curLen * 0.2));
        const rect = svg.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));

        if (e.deltaY < 0) {
          if (curLen <= 4) return;
          const addL = Math.round(step * ratio);
          const addR = step - addL;
          viewStart = Math.min(viewEnd - 3, viewStart + addL);
          viewEnd = Math.max(viewStart + 3, viewEnd - addR);
        } else {
          const subL = Math.round(step * ratio);
          const subR = step - subL;
          viewStart = Math.max(0, viewStart - subL);
          viewEnd = Math.min(total - 1, viewEnd + subR);
        }
        setActiveBtn(viewStart === 0 && viewEnd === total - 1 ? 'all' : '');
        renderView();
      }, { passive: false });
    }

    const onMouseMove = (e) => {
      if (!isDragging) return;
      const curLen = dragOrigEnd - dragOrigStart + 1;
      const total = fullHist.length;
      const dx = e.clientX - dragStartX;
      const shift = Math.round((-dx / dragSvgWidth) * (curLen - 1));
      let nextStart = dragOrigStart + shift;
      nextStart = Math.max(0, Math.min(total - curLen, nextStart));
      const nextEnd = nextStart + curLen - 1;
      if (nextStart !== viewStart || nextEnd !== viewEnd) {
        viewStart = nextStart;
        viewEnd = nextEnd;
        setActiveBtn('');
        renderView();
      }
    };

    const onMouseUp = () => {
      if (!isDragging) return;
      isDragging = false;
      const svg = svgBox.querySelector('svg');
      if (svg) {
        const canPan = (viewEnd - viewStart + 1) < fullHist.length;
        svg.style.cursor = canPan ? 'grab' : 'default';
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    $('#detail').addEventListener('close', () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    }, { once: true });

    buttons.forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.range;
        if (key === 'all') {
          viewStart = 0;
          viewEnd = fullHist.length - 1;
        } else {
          const hours = Number(key);
          const endMs = Date.parse(fullHist[fullHist.length - 1][0]);
          const cutoff = endMs - hours * 3600 * 1000;
          let idx = fullHist.findIndex(([t]) => Date.parse(t) >= cutoff);
          if (idx < 0 || fullHist.length - idx < 2) idx = Math.max(0, fullHist.length - 2);
          viewStart = idx;
          viewEnd = fullHist.length - 1;
        }
        setActiveBtn(key);
        renderView();
      });
    });

    renderView();
  }

  function advice(d) {
    if (d.flags.includes('stale')) return `這台超過 ${staleDays()} 天沒回報，電量是舊資料。請找到平板，接上充電線開機並連上 Wi-Fi，回報後就會更新。`;
    if (d.flags.includes('night')) return '這台半夜回報時電量未達門檻。若當時放在充電車上，請檢查充電線、接頭及插座，也可以換一條線試試看。';
    if (d.flags.includes('persist')) return `連續兩次回報都低於 ${data.thresholds.low}% 而且沒有明顯回升。若已放回充電車，請檢查充電線是否插好、線材是否損壞。`;
    if (d.flags.includes('critical')) return '電量非常低，下一堂課可能撐不住。如果它現在在充電車上，請確認充電線有插好（螢幕應該會出現充電閃電符號）。';
    if (d.flags.includes('low')) return '電量偏低。如果剛下課才放回車上是正常的；若放回車上好幾個小時還是偏低，就要檢查充電線。';
    return '電量正常 👍';
  }

  function openDetail(id) {
    const d = data.devices.find((x) => x.id === id); if (!d) return;
    hideHoverTip();
    $('#detailBody').innerHTML = `
      <h3>${esc(where(d))}</h3>
      <div class="tags" style="margin-top:6px">${tags(d) || '<span class="tag" style="--t:var(--ok)">正常</span>'}</div>
      <dl>
        <dt>目前電量</dt><dd>${batt(d)}</dd>
        <dt>裝置名稱</dt><dd>${esc(d.name)}</dd>
        <dt>Jamf 使用者</dt><dd>${esc(d.user || '—')}</dd>
        <dt>機型</dt><dd>${esc(d.model)}</dd>
        <dt>電量回報時間</dt><dd>${when(d.reportedAt)}（${ago(d.reportedAt)}）</dd>
        <dt>最後連線時間</dt><dd>${when(d.contactAt)}（${ago(d.contactAt)}）</dd>
      </dl>
      <div class="advice">💡 ${advice(d)}</div>
      ${chart(d.history)}`;
    bindChart(d.history);
    $('#detail').showModal();
  }

  function render() {
    applyConfig(); renderStatus(); renderTiles(); renderTodo(); renderCarts(); renderStale();
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-id]');
    if (t && !e.target.closest('[data-done]')) openDetail(t.dataset.id);
  });
  document.addEventListener('mouseover', (e) => {
    if (!data) return;
    const el = e.target.closest('.slot[data-id], .stale-item[data-id]');
    if (!el) { hideHoverTip(); return; }
    const d = data.devices.find((x) => x.id === el.dataset.id);
    if (d) showHoverTip(d, e);
  });
  document.addEventListener('mousemove', (e) => {
    if (hoverTip && hoverTip.style.display === 'block') moveHoverTip(e);
  });
  document.addEventListener('mouseout', (e) => {
    const el = e.target.closest('.slot[data-id], .stale-item[data-id]');
    if (el && !el.contains(e.relatedTarget)) hideHoverTip();
  });
  document.addEventListener('scroll', hideHoverTip, { passive: true });
  document.addEventListener('change', (e) => {
    const id = e.target.dataset?.done; if (!id) return;
    const d = data.devices.find((x) => x.id === id);
    if (e.target.checked) done[doneKey(d)] = Date.now(); else delete done[doneKey(d)];
    save(DONE_KEY, done); renderTodo();
  });
  $('#detail').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  $('#showTeacher').checked = pref.showTeacher;
  $('#hideDone').checked = pref.hideDone;
  $('#showTeacher').addEventListener('change', (e) => { pref.showTeacher = e.target.checked; save(PREF_KEY, pref); renderTodo(); });
  $('#hideDone').addEventListener('change', (e) => { pref.hideDone = e.target.checked; save(PREF_KEY, pref); renderTodo(); });
  $('#reload').addEventListener('click', () => { fetchData().then((ok) => toast(ok ? '已重新讀取資料' : '讀取失敗，請稍後再試')); });
  $('#copyList').addEventListener('click', async () => {
    const items = todoItems().filter((d) => !isDone(d));
    const text = items.length ? [`iPad 電量待檢查（${when(data.generatedAt)}）`, ...items.map((d) => `・${where(d)}：${d.battery}%（${d.flags.filter((f) => FLAG[f]).map((f) => FLAG[f].t).join('、')}）`)].join('\n') : '目前沒有需要檢查的平板';
    try { await navigator.clipboard.writeText(text); toast(`已複製 ${items.length} 台的清單，可以貼到 LINE`); } catch { toast('複製失敗，請手動選取'); }
  });

  const MARK = { critical: '危', low: '低', night: '夜', persist: '續', stale: '久' };
  const isProblem = (d) => !d.flags.includes('stale') && d.flags.some((f) => PROBLEM.includes(f));
  const marks = (d) => (d.flags.includes('stale') ? ['stale'] : d.flags.filter((f) => MARK[f])).map((f) => MARK[f]).join('');
  const cartIndex = (label) => { const i = (data.carts || []).indexOf(label); return i < 0 ? 999 : i; };

  function cartGroups() {
    const groups = new Map();
    for (const d of data.devices) {
      if (!groups.has(d.cartLabel)) groups.set(d.cartLabel, []);
      groups.get(d.cartLabel).push(d);
    }
    return [...groups.keys()]
      .sort((a, b) => cartIndex(a) - cartIndex(b))
      .map((k) => [k, groups.get(k).sort((a, b) => (a.slot ?? 999) - (b.slot ?? 999) || a.name.localeCompare(b.name))]);
  }

  function buildPrintSheet() {
    if (!data) return;
    const th = data.thresholds;
    const school = (data.school && data.school.shortName) || '';
    const now = new Date().toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const todo = data.devices.filter((d) => d.kind === 'student' && isProblem(d))
      .sort((a, b) => cartIndex(a.cartLabel) - cartIndex(b.cartLabel) || (a.slot ?? 999) - (b.slot ?? 999));
    const legend = `<div class="ps-legend">
      <span><i class="ps-ok"></i>${th.low}% 以上</span><span><i class="ps-low"></i>${th.critical}–${th.low - 1}%</span>
      <span><i class="ps-crit"></i>低於 ${th.critical}%</span><span><i class="ps-stale"></i>${staleDays()} 天以上沒回報</span>
      <span class="ps-key">粗框＋□＝要檢查 危＝低於 ${th.critical}% 低＝低於 ${th.low}% 夜＝半夜沒充飽 續＝連續低電量 久＝很久沒回報</span></div>`;
    const rows = todo.map((d) => `<tr>
      <td class="ps-where">${esc(d.cartLabel)}<b>${slotNo(d)} 號</b></td>
      <td class="ps-num">${d.battery ?? '?'}%</td>
      <td>${d.flags.filter((f) => FLAG[f] && f !== 'stale').map((f) => FLAG[f].t).join('、')}</td>
      <td class="ps-small">${esc(d.name)}<br>${when(d.reportedAt)} 回報</td>
      <td class="ps-checks">□ 換線後會充 □ 換一格會充<br>□ 平板充電孔 □ 其他：＿＿＿＿</td></tr>`).join('');
    const carts = cartGroups().map(([label, list]) => {
      const bad = list.filter(isProblem).length;
      const stale = list.filter((d) => d.flags.includes('stale')).length;
      const cells = list.map((d) => {
        let cls;
        if (d.flags.includes('stale')) cls = 'stale';
        else if (d.flags.includes('critical')) cls = 'crit';
        else if ((d.battery ?? 0) < th.low) cls = 'low';
        else cls = 'ok';
        if (isProblem(d)) cls += ' flag';
        return `<div class="ps-slot ${cls}"><span class="n">${slotNo(d)}</span><span class="v">${d.battery ?? '?'}%</span><span class="m">${marks(d) || '&nbsp;'}</span>${isProblem(d) ? '<span class="box">□</span>' : ''}</div>`;
      }).join('');
      return `<section class="ps-cart"><h3>${esc(label)}<small>${list.length} 台${bad ? `・要檢查 ${bad} 台` : (stale ? '' : '・正常')}${stale ? `・沒回報 ${stale} 台` : ''}</small></h3><div class="ps-grid">${cells}</div></section>`;
    }).join('');
    const staleCount = data.devices.filter((d) => d.kind === 'student' && d.flags.includes('stale')).length;
    $('#printSheet').innerHTML = `
      <header class="ps-head"><h1>🔌 iPad 充電車巡車單</h1>
        <p>${esc(school)}・資料時間 ${when(data.generatedAt)}・列印時間 ${now}・學生機要檢查 ${todo.length} 台</p></header>
      ${legend}
      <h2>一、今天要去檢查的平板（${todo.length} 台）</h2>
      ${todo.length ? `<table class="ps-table"><thead><tr><th>車／號碼</th><th>電量</th><th>問題</th><th>裝置名稱／回報時間</th><th>現場檢查結果</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="ps-empty">目前沒有需要檢查的平板 🎉</p>'}
      ${staleCount ? `<p class="ps-note">另有 ${staleCount} 台學生機 ${staleDays()} 天以上沒回報（可能沒開機、沒連上 Wi-Fi 或不在車上），格子圖中以「久」與虛線框標示，可以順便確認。</p>` : ''}
      <h2 class="ps-break">二、各充電車格子圖（號碼＝平板編號）</h2>
      ${legend}
      <div class="ps-carts">${carts}</div>
      <p class="ps-foot">印出後電量仍會變動，以現場平板右上角的電量為準；修好的平板當晚充飽後，網頁上的標記會自動消失。</p>`;
  }

  $('#printSheetBtn').addEventListener('click', () => {
    if (!data) { toast('資料還在讀取，請稍候再試'); return; }
    buildPrintSheet();
    window.print();
  });
  window.addEventListener('beforeprint', buildPrintSheet);

  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const RELOAD_KEY = 'ipadBatt.reloadedFor';
  let swReg = null;
  let newVersion = null;
  let wantReload = false;

  function showUpdate(ver) {
    newVersion = ver;
    $('#updateVer').textContent = `v${ver}`;
    $('#updateBar').hidden = false;
  }

  async function checkVersion() {
    try {
      const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const { version } = await res.json();
      if (!version || version === APP_VERSION) {
        sessionStorage.removeItem(RELOAD_KEY);
        return;
      }
      if (swReg) swReg.update().catch(() => {});
      showUpdate(version);
    } catch {}
  }

  function applyUpdate() {
    $('#updateBar').hidden = true;
    const waiting = swReg && swReg.waiting;
    const already = sessionStorage.getItem(RELOAD_KEY) === newVersion;
    sessionStorage.setItem(RELOAD_KEY, newVersion || '');
    if (waiting && !already) {
      wantReload = true;
      waiting.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => location.reload(), 3000);
    } else if (already) {
      location.replace(`${location.pathname}?v=${encodeURIComponent(newVersion)}`);
    } else {
      location.reload();
    }
  }

  $('#updateNow').addEventListener('click', applyUpdate);
  $('#updateLater').addEventListener('click', () => { $('#updateBar').hidden = true; });

  if ('serviceWorker' in navigator) {
    if (isLocal) {
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    } else {
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (wantReload) location.reload(); });
      navigator.serviceWorker.register('sw.js').then((reg) => {
        swReg = reg;
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) checkVersion();
          });
        });
      }).catch(() => {});
    }
  }

  fetchData();
  checkVersion();
  setInterval(fetchData, REFRESH_MS);
  setInterval(checkVersion, REFRESH_MS);
  setInterval(() => data && renderStatus(), 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { fetchData(); checkVersion(); } });
})();
