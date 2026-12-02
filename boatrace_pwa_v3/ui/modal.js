/**
 * ui/modal.js (v2)
 * Spring backdrop & sheet（モバイル <768px はボトムシート / PC >=768px は中央ダイアログ）
 */

import { parseShorthand } from '../core/shorthand.js';
import { VENUES, formatTodayDate, parseGeminiImport } from '../core/storage.js';
import { calculateDayLedger } from '../core/ledger.js';

const SAMPLE_GEMINI_JSON = JSON.stringify(
  {
    date: '2026-11-29',
    venue: '常滑',
    dailyBudget: 30000,
    races: [
      {
        raceNo: 12,
        title: 'SG第29回チャレンジカップ優勝戦',
        raceBudget: 10000,
        analysis: {
          condition: '北西風5m（ホーム強め向かい風）・波高4cm。イン有利も3コースの伸び次第で波乱あり。',
          main: '①宮之原のイン先マイ本線。行き足・出足とも節一級で、②池田の差し追走から 1-2-3 / 1-3-5 を軸に組む。',
          sub: '③平本がスリットで覗いて外マイ強襲する形。①が受け止めれば 1-3-25 へ流れる。',
          upset: '向かい風で①の起こしが鈍れば③捲り切りから 3-1-5・3-5-1 の高配当レンジまで警戒。',
          checkpoints: [
            '展示タイムで①と③の直線伸び差を確認',
            'スタート展示のスリット隊形（②F1持ちの踏み込み）',
            '直前の風速が6m以上に強まらないか確認',
          ],
        },
        racers: [
          { boat: 1, name: '宮之原 輝紀', grade: 'A1', f: 0, avgSt: 0.13, natRate: 7.42, locRate: 7.15, motor: '42号(45.2%)', note: '出足・行き足ともにトップ級で逃げ盤石' },
          { boat: 2, name: '池田 浩二', grade: 'A1', f: 'F1', avgSt: 0.14, natRate: 7.68, locRate: 7.91, motor: '18号(39.4%)', note: '地元水面で差し鋭いがF1持ちで無理は禁物' },
          { boat: 3, name: '平本 真之', grade: 'A1', f: 0, avgSt: 0.12, natRate: 7.55, locRate: 7.72, motor: '31号(43.8%)', note: '伸び寄りの仕上げで3コースから強襲態勢' },
          { boat: 4, name: '馬場 貴也', grade: 'A1', f: 0, avgSt: 0.13, natRate: 7.81, locRate: 7.24, motor: '09号(36.1%)', note: 'ターン回り軽快、展開あれば最内差し' },
          { boat: 5, name: '毒島 誠', grade: 'A1', f: 'F1', avgSt: 0.12, natRate: 7.90, locRate: 7.40, motor: '55号(41.0%)', note: '③仕掛けに乗るまくり差しで2・3着筆頭' },
          { boat: 6, name: '桐生 順平', grade: 'A1', f: 0, avgSt: 0.14, natRate: 7.64, locRate: 7.08, motor: '24号(34.5%)', note: '大外から展開待ち、3着ヒモ穴で押さえ' },
        ],
        tickets: [
          { type: '3t', comb: '1-2-3', tag: 'main', weight: 20 },
          { type: '3t', comb: '1-3-5', tag: 'main', weight: 15 },
          { type: '3t', comb: '3-1-5', tag: 'upset', weight: 5 },
        ],
      },
      {
        raceNo: 11,
        title: 'G2レディースCC優勝戦',
        memo: '【水面・風】向かい風3m・チルト0前後\n【本線】①イン先マイ信頼、②差し追走で1-2-34\n【対抗】③外マイ強襲からの1-3-24\n【直前チェック】1号艇の行き足と展示タイムを確認',
        raceBudget: 5000,
        tickets: [
          { type: '3t', comb: '1-2-3', tag: 'main', weight: 20 },
          { type: '3t', comb: '1-3-2', tag: 'main', weight: 15 },
          { type: '3t', comb: '2-1-3', tag: 'upset', weight: 8 },
        ],
      },
    ],
  },
  null,
  2
);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderModal(container, state, actions) {
  const { activeModal, selectedType, sessions, currentSession, racerModal } = state;

  if (!activeModal) {
    container.classList.remove('is-open');
    container.setAttribute('aria-hidden', 'true');
    setTimeout(() => {
      if (!container.classList.contains('is-open')) {
        container.innerHTML = '';
      }
    }, 240);
    return;
  }

  container.setAttribute('aria-hidden', 'false');

  if (activeModal === 'shorthand') {
    renderShorthandModal(container, selectedType, actions);
  } else if (activeModal === 'gemini') {
    renderGeminiModal(container, actions);
  } else if (activeModal === 'history') {
    renderHistoryModal(container, sessions, currentSession, actions);
  } else if (activeModal === 'racer') {
    renderRacerDetailModal(container, racerModal, actions);
  }

  requestAnimationFrame(() => {
    container.classList.add('is-open');
  });

  container.onclick = (e) => {
    if (e.target === container) {
      actions.onClose();
    }
  };
}

function renderShorthandModal(container, defaultType, actions) {
  container.innerHTML = `
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="略記テキスト一括入力">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="modal-header">
        <h3 class="modal-title">略記テキスト一括入力</h3>
        <button type="button" class="modal-close-btn" data-close-modal="true" aria-label="閉じる">×</button>
      </div>
      <div class="modal-body">
        <div class="result-inputs-grid">
          <div class="field-group">
            <label class="field-label" for="sh-type">券種</label>
            <select id="sh-type" class="text-input">
              <option value="3t" ${defaultType === '3t' ? 'selected' : ''}>3連単</option>
              <option value="3f" ${defaultType === '3f' ? 'selected' : ''}>3連複</option>
              <option value="2t" ${defaultType === '2t' ? 'selected' : ''}>2連単</option>
              <option value="2f" ${defaultType === '2f' ? 'selected' : ''}>2(拡)連複</option>
            </select>
          </div>
          <div class="field-group">
            <label class="field-label" for="sh-tag">区分</label>
            <select id="sh-tag" class="text-input">
              <option value="main">本命</option>
              <option value="sub">抑え</option>
              <option value="upset">穴</option>
            </select>
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="sh-textarea">
            略記入力（改行・カンマ区切り・全角OK）
          </label>
          <textarea
            id="sh-textarea"
            class="textarea-input"
            placeholder="例:\n1-23-全\n1=2-35\n123BOX"
          ></textarea>
        </div>

        <div id="sh-preview" class="metric-badge num" style="justify-content:center; padding:8px;">
          展開プレビュー: 0点
        </div>
        <div id="sh-errors" class="alert-banner alert-banner--error" style="display:none; margin-bottom:0;"></div>

        <button type="button" class="btn btn-primary" id="sh-submit-btn" disabled>
          買い目へ追加
        </button>
      </div>
    </div>
  `;

  const typeEl = container.querySelector('#sh-type');
  const tagEl = container.querySelector('#sh-tag');
  const textEl = container.querySelector('#sh-textarea');
  const previewEl = container.querySelector('#sh-preview');
  const errEl = container.querySelector('#sh-errors');
  const submitBtn = container.querySelector('#sh-submit-btn');

  const updatePreview = () => {
    const parsed = parseShorthand(textEl.value, typeEl.value);
    previewEl.textContent = `展開プレビュー: ${parsed.items.length}点${
      parsed.combs.length > 0
        ? `（${parsed.combs.slice(0, 6).join(', ')}${parsed.combs.length > 6 ? ' ...' : ''}）`
        : ''
    }`;
    if (parsed.errors.length > 0) {
      errEl.style.display = 'block';
      errEl.textContent = parsed.errors.join(' / ');
    } else {
      errEl.style.display = 'none';
      errEl.textContent = '';
    }
    submitBtn.disabled = parsed.items.length === 0;
  };

  textEl.addEventListener('input', updatePreview);
  typeEl.addEventListener('change', updatePreview);

  submitBtn.addEventListener('click', () => {
    const parsed = parseShorthand(textEl.value, typeEl.value);
    if (parsed.items.length > 0) {
      actions.onAddShorthand(parsed.items, tagEl.value);
    }
  });

  container.querySelector('[data-close-modal]')?.addEventListener('click', actions.onClose);
  textEl.focus();
}

function renderGeminiModal(container, actions) {
  container.innerHTML = `
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Gemini予想JSONインポート">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="modal-header">
        <h3 class="modal-title">Gemini予想JSON インポート</h3>
        <button type="button" class="modal-close-btn" data-close-modal="true" aria-label="閉じる">×</button>
      </div>
      <div class="modal-body">
        <div class="result-inputs-grid">
          <div class="field-group">
            <label class="field-label" for="gemini-mode">反映モード</label>
            <select id="gemini-mode" class="text-input">
              <option value="replace">該当レースを上書き</option>
              <option value="append">既存買い目に追記マージ</option>
            </select>
          </div>
          <div class="field-group" style="justify-content:flex-end;">
            <button type="button" class="btn btn-secondary" id="gemini-sample-btn" style="height:38px; min-height:38px;">
              サンプルJSON挿入
            </button>
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="gemini-json-input">
            Gemini予想JSONを貼り付け（コードブロック付き可）
          </label>
          <textarea
            id="gemini-json-input"
            class="textarea-input"
            style="min-height:170px;"
            placeholder='{"date":"2026-11-29","venue":"常滑","dailyBudget":30000,"races":[...]}'
          ></textarea>
        </div>

        <div id="gemini-error" class="alert-banner alert-banner--error" style="display:none; margin-bottom:0;"></div>

        <button type="button" class="btn btn-primary" id="gemini-import-btn">
          予想を取り込む
        </button>
      </div>
    </div>
  `;

  const modeEl = container.querySelector('#gemini-mode');
  const textEl = container.querySelector('#gemini-json-input');
  const errEl = container.querySelector('#gemini-error');

  container.querySelector('#gemini-sample-btn')?.addEventListener('click', () => {
    textEl.value = SAMPLE_GEMINI_JSON;
    errEl.style.display = 'none';
  });

  container.querySelector('#gemini-import-btn')?.addEventListener('click', () => {
    const parsed = parseGeminiImport(textEl.value);
    if (!parsed.ok) {
      errEl.style.display = 'block';
      errEl.textContent = parsed.message || 'JSONの解析に失敗しました';
      return;
    }
    errEl.style.display = 'none';
    actions.onImportGemini(parsed.data, modeEl.value);
  });

  container.querySelector('[data-close-modal]')?.addEventListener('click', actions.onClose);
}

function renderRacerDetailModal(container, racerModal, actions) {
  const r = racerModal?.racer || {};
  const live = racerModal?.live || null;
  const fastestExTime = racerModal?.fastestExTime ?? null;
  const detail = racerModal?.detail || null;
  const loading = Boolean(racerModal?.loading);
  const error = racerModal?.error || '';
  const targetCourse = Number(live?.startCourse || r.boat || 1);

  const exDiffText = (() => {
    if (live?.exhibitionTime === null || live?.exhibitionTime === undefined) return '—';
    const base = `${live.exhibitionTime.toFixed(2)}`;
    if (fastestExTime === null) return base;
    const diff = live.exhibitionTime - fastestExTime;
    return Math.abs(diff) < 0.0001
      ? `${base} (★1番時計)`
      : `${base} (+${diff.toFixed(2)})`;
  })();

  const tiltText =
    live?.tilt !== null && live?.tilt !== undefined
      ? live.tilt >= 0
        ? `+${live.tilt.toFixed(1)}`
        : live.tilt.toFixed(1)
      : '—';

  const sExText =
    live && (live.startCourse !== null || live.startSt)
      ? `${live.startCourse ? `${live.startCourse}C ` : ''}${live.startSt || '—'}`
      : '—';

  const motorText = r.motorNo
    ? `${r.motorNo}号${r.motor2Rate != null ? ` / 2連${Number(r.motor2Rate).toFixed(1)}%` : ''}${r.motor3Rate != null ? ` / 3連${Number(r.motor3Rate).toFixed(1)}%` : ''}`
    : r.motor || '—';

  const courses = Array.isArray(detail?.courses) ? detail.courses : [];
  const activeCourseStats = courses.find((c) => Number(c.course) === targetCourse) || null;

  let courseSectionHtml = '';
  if (loading) {
    courseSectionHtml = `<div class="racer-detail-loading">選手コース別成績・直近出走節を取得中...</div>`;
  } else if (error) {
    courseSectionHtml = `<div class="alert-banner" style="margin:0;">${escapeHtml(error)}</div>`;
  } else if (!r.toban) {
    courseSectionHtml = `<div class="commentary-empty" style="padding:6px 0;">登録番号が未取得です。「オッズ・展示を最新化」を実行すると出走表から自動補完されます。</div>`;
  } else {
    const activeHtml = activeCourseStats
      ? `
        <div class="racer-focus-course-grid num">
          <div class="racer-kpi-box">
            <span class="racer-kpi-label">1着率</span>
            <strong class="racer-kpi-val">${activeCourseStats.win1Rate != null ? `${activeCourseStats.win1Rate}%` : '—'}</strong>
          </div>
          <div class="racer-kpi-box">
            <span class="racer-kpi-label">2連対率</span>
            <strong class="racer-kpi-val">${activeCourseStats.win2Rate != null ? `${activeCourseStats.win2Rate}%` : '—'}</strong>
          </div>
          <div class="racer-kpi-box">
            <span class="racer-kpi-label">3連対率</span>
            <strong class="racer-kpi-val">${activeCourseStats.win3Rate != null ? `${activeCourseStats.win3Rate}%` : '—'}</strong>
          </div>
          <div class="racer-kpi-box">
            <span class="racer-kpi-label">平均ST</span>
            <strong class="racer-kpi-val">${escapeHtml(activeCourseStats.avgSt || '—')}</strong>
          </div>
        </div>
      `
      : `<div class="commentary-empty" style="padding:4px 0;">コース別データがありません</div>`;

    const barsHtml = courses
      .map((c) => {
        const isTarget = Number(c.course) === targetCourse;
        const w1 = Math.min(100, Math.max(0, Number(c.win1Rate) || 0));
        const w3 = Math.min(100, Math.max(0, Number(c.win3Rate) || 0));
        return `
          <div class="course-bar-row ${isTarget ? 'is-target' : ''}">
            <span class="course-bar-num num" data-boat="${c.course}">${c.course}C</span>
            <div class="course-bar-track" aria-label="${c.course}コース 1着率${w1}% 3連対率${w3}%">
              <div class="course-bar-fill-3" style="width:${w3}%;"></div>
              <div class="course-bar-fill-1" style="width:${w1}%;"></div>
            </div>
            <span class="course-bar-metrics num">
              1着 ${c.win1Rate != null ? `${c.win1Rate.toFixed(0)}%` : '—'} / 3連 ${c.win3Rate != null ? `${c.win3Rate.toFixed(0)}%` : '—'}
            </span>
          </div>
        `;
      })
      .join('');

    const recentHtml =
      Array.isArray(detail?.recentSeries) && detail.recentSeries.length > 0
        ? detail.recentSeries
            .map(
              (s) => `
                <div class="recent-series-row">
                  <div class="recent-series-head">
                    <span class="recent-series-venue">${escapeHtml(s.venue || '—')}</span>
                    <span class="recent-series-period num">${escapeHtml(s.period || '')}</span>
                  </div>
                  <div class="recent-series-title">${escapeHtml(s.title || '')}</div>
                  ${
                    Array.isArray(s.results) && s.results.length > 0
                      ? `<div class="recent-series-results num">着順: ${s.results.map((x) => escapeHtml(x)).join(' ')}</div>`
                      : ''
                  }
                </div>
              `
            )
            .join('')
        : `<div class="commentary-empty" style="padding:4px 0;">直近出走節のデータはありません</div>`;

    courseSectionHtml = `
      <div class="racer-detail-section">
        <div class="racer-detail-heading">今走る枠（${targetCourse}コース）の成績</div>
        ${activeHtml}
      </div>
      <div class="racer-detail-section">
        <div class="racer-detail-heading">全コース別成績（1〜6C：濃=1着率 / 淡=3連対率）</div>
        <div class="course-bar-table">${barsHtml}</div>
      </div>
      <div class="racer-detail-section">
        <div class="racer-detail-heading">直近出走節（過去3節）</div>
        <div class="recent-series-list">${recentHtml}</div>
      </div>
    `;
  }

  const seriesRunsHtml =
    Array.isArray(r.seriesRuns) && r.seriesRuns.length > 0
      ? r.seriesRuns
          .map(
            (run) => `
              <div class="series-run-chip num">
                <span class="series-run-r">${escapeHtml(run.raceNo || '')}</span>
                <span>${run.course ? `${run.course}C` : '—'}</span>
                <span>ST ${escapeHtml(run.st || '—')}</span>
                <strong>${escapeHtml(run.rank || '—')}着</strong>
              </div>
            `
          )
          .join('')
      : `<div class="commentary-empty" style="padding:4px 0;">今節成績データはまだありません</div>`;

  const subMetaParts = [
    r.toban ? `登録${r.toban}` : '',
    r.grade || '',
    r.branch || '',
    r.age ? `${r.age}歳` : '',
    r.weight ? `${r.weight}kg` : '',
  ].filter(Boolean);
  const fBadgeHtml =
    r.fCount >= 1
      ? `<span class="racer-f-badge num" style="margin-left:6px;">${escapeHtml(r.fLabel || `F${r.fCount}`)}</span>`
      : '';

  container.innerHTML = `
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="選手詳細データ">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="modal-header">
        <div class="racer-modal-title-wrap">
          <span class="racer-boat-badge num" data-boat="${escapeHtml(r.boat)}">${escapeHtml(r.boat)}</span>
          <div>
            <h3 class="modal-title">${escapeHtml(r.name || `${r.boat}号艇`)}${fBadgeHtml}</h3>
            <div class="racer-modal-sub num">${escapeHtml(subMetaParts.join(' · '))}</div>
          </div>
        </div>
        <button type="button" class="modal-close-btn" data-close-modal="true" aria-label="閉じる">×</button>
      </div>
      <div class="modal-body">
        <div class="racer-detail-section">
          <div class="racer-detail-heading">展示＆今節気配</div>
          <div class="racer-detail-kv-grid num">
            <div><span class="kv-k">展示タイム</span><strong>${escapeHtml(exDiffText)}</strong></div>
            <div><span class="kv-k">チルト</span><strong>${escapeHtml(tiltText)}</strong></div>
            <div><span class="kv-k">S展示</span><strong>${escapeHtml(sExText)}</strong></div>
            <div><span class="kv-k">平均ST</span><strong>${escapeHtml(r.avgSt || '—')}</strong></div>
            <div><span class="kv-k">全国 / 当地</span><strong>${escapeHtml(r.natRate || '—')} / ${escapeHtml(r.locRate || '—')}</strong></div>
            <div><span class="kv-k">モーター</span><strong>${escapeHtml(motorText)}</strong></div>
          </div>
          ${live?.parts ? `<div class="racer-parts-note">部品交換: ${escapeHtml(live.parts)}</div>` : ''}
          ${r.note ? `<div class="racer-note" style="margin-top:6px;">${escapeHtml(r.note)}</div>` : ''}
        </div>

        ${courseSectionHtml}

        <div class="racer-detail-section">
          <div class="racer-detail-heading">今節成績一覧</div>
          <div class="series-runs-grid">${seriesRunsHtml}</div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('[data-close-modal]')?.addEventListener('click', actions.onClose);
}

function renderHistoryModal(container, sessions, currentSession, actions) {
  const venueOptions = VENUES.map(
    (v) =>
      `<option value="${v.name}" ${v.name === currentSession.venue ? 'selected' : ''}>${v.code} ${v.name}</option>`
  ).join('');

  const sessionListHtml = sessions
    .map((s) => {
      const ledger = calculateDayLedger(s);
      const isCurrent = s.sessionId === currentSession.sessionId;
      const profitSign = ledger.totalProfit >= 0 ? '+' : '-';
      return `
        <div class="session-item ${isCurrent ? 'is-current' : ''}">
          <div style="min-width:0; flex:1;">
            <div style="font-weight:800; font-size:13px;">
              ${escapeHtml(s.date)} ${escapeHtml(s.venue)}
              ${isCurrent ? '<span style="color:var(--text-muted); font-size:11px;">（表示中）</span>' : ''}
            </div>
            <div class="num" style="font-size:11px; color:var(--text-muted);">
              投資 ¥${ledger.totalBet.toLocaleString()} ／ 収支 ${profitSign}¥${Math.abs(ledger.totalProfit).toLocaleString()} ／ 確定 ${ledger.settledCount}/12R
            </div>
          </div>
          <div style="display:flex; gap:4px;">
            ${
              !isCurrent
                ? `<button type="button" class="util-btn" data-switch-session="${escapeHtml(s.sessionId)}">開く</button>`
                : ''
            }
            ${
              sessions.length > 1
                ? `<button type="button" class="util-btn" data-del-session="${escapeHtml(s.sessionId)}" style="color:var(--color-minus);">削除</button>`
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="履歴・セッション管理・バックアップ">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="modal-header">
        <h3 class="modal-title">セッション管理 ＆ バックアップ</h3>
        <button type="button" class="modal-close-btn" data-close-modal="true" aria-label="閉じる">×</button>
      </div>
      <div class="modal-body">
        <div class="field-group">
          <label class="field-label" for="cur-daily-budget">現在開いている開催日（${escapeHtml(currentSession.date)} ${escapeHtml(currentSession.venue)}）の1日軍資金（円）</label>
          <div style="display:flex; gap:6px;">
            <input type="number" id="cur-daily-budget" class="text-input mono" step="1000" min="1000" value="${currentSession.dailyBudget}" />
            <button type="button" class="btn btn-primary" id="save-daily-budget-btn" style="min-width:76px; min-height:38px; height:38px;">更新</button>
          </div>
        </div>

        <div class="modal-divider"></div>

        <div class="field-group">
          <span class="field-label">新規開催日・場を作成</span>
          <div class="result-inputs-grid">
            <input type="date" id="new-session-date" class="text-input" value="${formatTodayDate()}" />
            <select id="new-session-venue" class="text-input">${venueOptions}</select>
          </div>
          <label class="field-label" for="new-session-budget" style="margin-top:6px;">新規作成時の1日軍資金（初期値・円）</label>
          <div style="display:flex; gap:6px;">
            <input type="number" id="new-session-budget" class="text-input mono" step="1000" min="1000" value="20000" placeholder="例: 20000（初期軍資金）" />
            <button type="button" class="btn btn-secondary" id="create-session-btn" style="min-width:96px; min-height:38px; height:38px; white-space:nowrap;">＋ 新規作成</button>
          </div>
        </div>

        <div class="modal-divider"></div>

        <div class="field-group">
          <span class="field-label">保存済みセッション履歴（${sessions.length}件）</span>
          <div class="session-list">${sessionListHtml}</div>
        </div>

        <div class="modal-divider"></div>

        <div class="field-group">
          <span class="field-label">JSONバックアップ書き出し ／ 復元</span>
          <div class="result-actions-row">
            <button type="button" class="btn btn-secondary" id="export-backup-btn">JSON書き出し</button>
            <button type="button" class="btn btn-secondary" id="toggle-restore-btn">JSONから復元</button>
          </div>
          <div id="restore-box" style="display:none; margin-top:8px; flex-direction:column; gap:6px;">
            <textarea id="restore-json-input" class="textarea-input" placeholder="バックアップJSONを貼り付けてください"></textarea>
            <button type="button" class="btn btn-primary" id="exec-restore-btn">バックアップを復元</button>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#save-daily-budget-btn')?.addEventListener('click', () => {
    const val = Math.max(
      1000,
      Math.round(Number(container.querySelector('#cur-daily-budget')?.value) / 100) * 100
    );
    actions.onUpdateDailyBudget(val);
  });

  container.querySelector('#create-session-btn')?.addEventListener('click', () => {
    const date = container.querySelector('#new-session-date')?.value || formatTodayDate();
    const venue = container.querySelector('#new-session-venue')?.value || '常滑';
    const dailyBudget = Math.max(
      1000,
      Number(container.querySelector('#new-session-budget')?.value) || 20000
    );
    actions.onCreateSession({ date, venue, dailyBudget });
  });

  container.querySelectorAll('[data-switch-session]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.onSelectSession(btn.dataset.switchSession);
      actions.onClose();
    });
  });

  container.querySelectorAll('[data-del-session]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.onDeleteSession(btn.dataset.delSession);
    });
  });

  container.querySelector('#export-backup-btn')?.addEventListener('click', () => {
    actions.onExportBackup();
  });

  const restoreBox = container.querySelector('#restore-box');
  container.querySelector('#toggle-restore-btn')?.addEventListener('click', () => {
    if (restoreBox) {
      restoreBox.style.display = restoreBox.style.display === 'none' ? 'flex' : 'none';
    }
  });

  container.querySelector('#exec-restore-btn')?.addEventListener('click', () => {
    const raw = container.querySelector('#restore-json-input')?.value || '';
    actions.onRestoreBackup(raw);
  });

  container.querySelector('[data-close-modal]')?.addEventListener('click', actions.onClose);
}

function renderRacerDetailModal(container, racerModal, actions) {
  const r = racerModal?.racer || {};
  const live = racerModal?.live || null;
  const fastestExTime = racerModal?.fastestExTime ?? null;
  const detail = racerModal?.detail || null;
  const loading = Boolean(racerModal?.loading);
  const error = racerModal?.error || '';
  const targetCourse = Number(live?.startCourse || r.boat || 1);

  const exDiffText = (() => {
    if (live?.exhibitionTime === null || live?.exhibitionTime === undefined) return '—';
    const base = `${live.exhibitionTime.toFixed(2)}`;
    if (fastestExTime === null) return base;
    const diff = live.exhibitionTime - fastestExTime;
    return Math.abs(diff) < 0.0001
      ? `${base} (★1番時計)`
      : `${base} (+${diff.toFixed(2)})`;
  })();

  const tiltText =
    live?.tilt !== null && live?.tilt !== undefined
      ? live.tilt >= 0
        ? `+${live.tilt.toFixed(1)}`
        : live.tilt.toFixed(1)
      : '—';

  const sExText =
    live && (live.startCourse !== null || live.startSt)
      ? `${live.startCourse ? `${live.startCourse}C ` : ''}${live.startSt || '—'}`
      : '—';

  const motorText = r.motorNo
    ? `${r.motorNo}号${r.motor2Rate != null ? ` / 2連${Number(r.motor2Rate).toFixed(1)}%` : ''}${r.motor3Rate != null ? ` / 3連${Number(r.motor3Rate).toFixed(1)}%` : ''}`
    : r.motor || '—';

  const courses = Array.isArray(detail?.courses) ? detail.courses : [];
  const activeCourseStats = courses.find((c) => Number(c.course) === targetCourse) || null;

  let courseSectionHtml = '';
  if (loading) {
    courseSectionHtml = `<div class="racer-detail-loading">選手コース別成績・直近出走節を取得中...</div>`;
  } else if (error) {
    courseSectionHtml = `<div class="alert-banner" style="margin:0;">${escapeHtml(error)}</div>`;
  } else if (!r.toban) {
    courseSectionHtml = `<div class="commentary-empty" style="padding:6px 0;">登録番号が未取得です。「オッズ・展示を最新化」を実行すると出走表から自動補完されます。</div>`;
  } else {
    const activeHtml = activeCourseStats
      ? `
        <div class="racer-focus-course-grid num">
          <div class="racer-kpi-box">
            <span class="racer-kpi-label">1着率</span>
            <strong class="racer-kpi-val">${activeCourseStats.win1Rate != null ? `${activeCourseStats.win1Rate}%` : '—'}</strong>
          </div>
          <div class="racer-kpi-box">
            <span class="racer-kpi-label">2連対率</span>
            <strong class="racer-kpi-val">${activeCourseStats.win2Rate != null ? `${activeCourseStats.win2Rate}%` : '—'}</strong>
          </div>
          <div class="racer-kpi-box">
            <span class="racer-kpi-label">3連対率</span>
            <strong class="racer-kpi-val">${activeCourseStats.win3Rate != null ? `${activeCourseStats.win3Rate}%` : '—'}</strong>
          </div>
          <div class="racer-kpi-box">
            <span class="racer-kpi-label">平均ST</span>
            <strong class="racer-kpi-val">${escapeHtml(activeCourseStats.avgSt || '—')}</strong>
          </div>
        </div>
      `
      : `<div class="commentary-empty" style="padding:4px 0;">コース別データがありません</div>`;

    const barsHtml = courses
      .map((c) => {
        const isTarget = Number(c.course) === targetCourse;
        const w1 = Math.min(100, Math.max(0, Number(c.win1Rate) || 0));
        const w3 = Math.min(100, Math.max(0, Number(c.win3Rate) || 0));
        return `
          <div class="course-bar-row ${isTarget ? 'is-target' : ''}">
            <span class="course-bar-num num" data-boat="${c.course}">${c.course}C</span>
            <div class="course-bar-track" aria-label="${c.course}コース 1着率${w1}% 3連対率${w3}%">
              <div class="course-bar-fill-3" style="width:${w3}%;"></div>
              <div class="course-bar-fill-1" style="width:${w1}%;"></div>
            </div>
            <span class="course-bar-metrics num">
              1着 ${c.win1Rate != null ? `${c.win1Rate.toFixed(0)}%` : '—'} / 3連 ${c.win3Rate != null ? `${c.win3Rate.toFixed(0)}%` : '—'}
            </span>
          </div>
        `;
      })
      .join('');

    const recentHtml =
      Array.isArray(detail?.recentSeries) && detail.recentSeries.length > 0
        ? detail.recentSeries
            .map(
              (s) => `
                <div class="recent-series-row">
                  <div class="recent-series-head">
                    <span class="recent-series-venue">${escapeHtml(s.venue || '—')}</span>
                    <span class="recent-series-period num">${escapeHtml(s.period || '')}</span>
                  </div>
                  <div class="recent-series-title">${escapeHtml(s.title || '')}</div>
                  ${
                    Array.isArray(s.results) && s.results.length > 0
                      ? `<div class="recent-series-results num">着順: ${s.results.map((x) => escapeHtml(x)).join(' ')}</div>`
                      : ''
                  }
                </div>
              `
            )
            .join('')
        : `<div class="commentary-empty" style="padding:4px 0;">直近出走節のデータはありません</div>`;

    courseSectionHtml = `
      <div class="racer-detail-section">
        <div class="racer-detail-heading">今走る枠（${targetCourse}コース）の成績</div>
        ${activeHtml}
      </div>
      <div class="racer-detail-section">
        <div class="racer-detail-heading">全コース別成績（1〜6C：濃=1着率 / 淡=3連対率）</div>
        <div class="course-bar-table">${barsHtml}</div>
      </div>
      <div class="racer-detail-section">
        <div class="racer-detail-heading">直近出走節（過去3節）</div>
        <div class="recent-series-list">${recentHtml}</div>
      </div>
    `;
  }

  const seriesRunsHtml =
    Array.isArray(r.seriesRuns) && r.seriesRuns.length > 0
      ? r.seriesRuns
          .map(
            (run) => `
              <div class="series-run-chip num">
                <span class="series-run-r">${escapeHtml(run.raceNo || '')}</span>
                <span>${run.course ? `${run.course}C` : '—'}</span>
                <span>ST ${escapeHtml(run.st || '—')}</span>
                <strong>${escapeHtml(run.rank || '—')}着</strong>
              </div>
            `
          )
          .join('')
      : `<div class="commentary-empty" style="padding:4px 0;">今節成績データはまだありません</div>`;

  const subMetaParts = [
    r.toban ? `登録${r.toban}` : '',
    r.grade || '',
    r.branch || '',
    r.age ? `${r.age}歳` : '',
    r.weight ? `${r.weight}kg` : '',
  ].filter(Boolean);
  const fBadgeHtml =
    r.fCount >= 1
      ? `<span class="racer-f-badge num" style="margin-left:6px;">${escapeHtml(r.fLabel || `F${r.fCount}`)}</span>`
      : '';

  container.innerHTML = `
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="選手詳細データ">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="modal-header">
        <div class="racer-modal-title-wrap">
          <span class="racer-boat-badge num" data-boat="${escapeHtml(r.boat)}">${escapeHtml(r.boat)}</span>
          <div>
            <h3 class="modal-title">${escapeHtml(r.name || `${r.boat}号艇`)}${fBadgeHtml}</h3>
            <div class="racer-modal-sub num">${escapeHtml(subMetaParts.join(' · '))}</div>
          </div>
        </div>
        <button type="button" class="modal-close-btn" data-close-modal="true" aria-label="閉じる">×</button>
      </div>
      <div class="modal-body">
        <div class="racer-detail-section">
          <div class="racer-detail-heading">展示＆今節気配</div>
          <div class="racer-detail-kv-grid num">
            <div><span class="kv-k">展示タイム</span><strong>${escapeHtml(exDiffText)}</strong></div>
            <div><span class="kv-k">チルト</span><strong>${escapeHtml(tiltText)}</strong></div>
            <div><span class="kv-k">S展示</span><strong>${escapeHtml(sExText)}</strong></div>
            <div><span class="kv-k">平均ST</span><strong>${escapeHtml(r.avgSt || '—')}</strong></div>
            <div><span class="kv-k">全国 / 当地</span><strong>${escapeHtml(r.natRate || '—')} / ${escapeHtml(r.locRate || '—')}</strong></div>
            <div><span class="kv-k">モーター</span><strong>${escapeHtml(motorText)}</strong></div>
          </div>
          ${live?.parts ? `<div class="racer-parts-note">部品交換: ${escapeHtml(live.parts)}</div>` : ''}
          ${r.note ? `<div class="racer-note" style="margin-top:6px;">${escapeHtml(r.note)}</div>` : ''}
        </div>

        ${courseSectionHtml}

        <div class="racer-detail-section">
          <div class="racer-detail-heading">今節成績一覧</div>
          <div class="series-runs-grid">${seriesRunsHtml}</div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('[data-close-modal]')?.addEventListener('click', actions.onClose);
}
