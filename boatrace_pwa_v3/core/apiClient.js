/**
 * core/apiClient.js
 * 自分専用 Cloudflare Workers API クライアント
 * - X-Api-Key（合言葉）ヘッダー付与
 * - 6秒タイムアウト（AbortSignal.timeout）
 * - オフライン検知（navigator.onLine === false 時は即安全エラー）
 * - 1タップ同時並列取得（必要券種 /api/odds + /api/beforeinfo を Promise.all）
 */

import { TICKET_TYPES } from './combinations.js';

const DEFAULT_TIMEOUT_MS = 6000;

/**
 * ベースURLを正規化する（末尾スラッシュ除去・空文字チェック）
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeWorkerUrl(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) return '';
  return s;
}

function checkOnline(isOnlineOverride) {
  if (typeof isOnlineOverride === 'boolean') return isOnlineOverride;
  if (typeof globalThis?.navigator?.onLine === 'boolean') {
    return globalThis.navigator.onLine;
  }
  return true;
}

function buildHeaders(apiKey) {
  const headers = {};
  const trimmed = String(apiKey || '').trim();
  if (trimmed) {
    headers['X-Api-Key'] = trimmed;
  }
  return headers;
}

async function fetchJsonWithTimeout(url, timeoutMs, fetchImpl, apiKey) {
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;

  const res = await fetchImpl(url, {
    method: 'GET',
    mode: 'cors',
    cache: 'no-store',
    headers: buildHeaders(apiKey),
    signal,
  });

  if (!res.ok) {
    let errCode = `HTTP_${res.status}`;
    let errMsg = errCode;
    try {
      const errJson = await res.json();
      if (errJson?.error) errCode = errJson.error;
      if (errJson?.message) errMsg = errJson.message;
    } catch {
      // ignore
    }
    const err = new Error(errMsg);
    err.status = res.status;
    err.code = errCode;
    throw err;
  }
  return res.json();
}

/**
 * Worker 疎通＆合言葉認証テスト（GET /api/health）
 */
export async function testWorkerHealth({
  workerUrl,
  apiKey = '',
  timeoutMs = 5000,
  fetchImpl = globalThis.fetch,
  isOnline,
} = {}) {
  const base = normalizeWorkerUrl(workerUrl);
  if (!base) {
    return { ok: false, error: 'NO_WORKER_URL', message: 'Worker URL が未設定です' };
  }
  if (!checkOnline(isOnline)) {
    return { ok: false, offline: true, error: 'OFFLINE', message: 'オフライン中です' };
  }

  try {
    const data = await fetchJsonWithTimeout(`${base}/api/health`, timeoutMs, fetchImpl, apiKey);
    if (!data?.ok) {
      return { ok: false, error: 'HEALTH_FAILED', message: 'ヘルスチェック応答が不正です' };
    }
    if (data.authConfigured && !data.keyValid) {
      return {
        ok: false,
        authFailed: true,
        error: 'UNAUTHORIZED',
        message: 'サーバーへ到達しましたが、合言葉（APIキー）が一致しません',
      };
    }
    return {
      ok: true,
      version: data.version || 'v1',
      authConfigured: Boolean(data.authConfigured),
      keyValid: Boolean(data.keyValid),
    };
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      ok: false,
      timeout: isTimeout,
      error: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: isTimeout ? '接続がタイムアウトしました' : err?.message || '接続に失敗しました',
    };
  }
}

/**
 * 登録買い目の必要券種分だけ最新オッズを並列取得する
 */
export async function fetchRaceOdds({
  workerUrl,
  apiKey = '',
  jcd,
  rno,
  hd,
  types = ['3t'],
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  isOnline,
} = {}) {
  const base = normalizeWorkerUrl(workerUrl);
  if (!base) {
    return {
      ok: false,
      error: 'NO_WORKER_URL',
      message: 'Worker URL が未設定です（12R収支タブで設定してください）',
    };
  }
  if (!checkOnline(isOnline)) {
    return {
      ok: false,
      offline: true,
      error: 'OFFLINE',
      message: 'オフライン中：前回保存データで動作中',
    };
  }
  if (!jcd || jcd === '00' || !rno || !hd) {
    return {
      ok: false,
      error: 'INVALID_PARAMS',
      message: '開催場・日付・レース番号が不正です',
    };
  }

  const uniqueTypes = [...new Set((types || []).filter((t) => TICKET_TYPES.includes(t)))];
  if (uniqueTypes.length === 0) {
    return { ok: true, oddsByType: {}, fetchedAt: null, isClosed: false, hasAnyOdds: false };
  }

  try {
    const results = await Promise.all(
      uniqueTypes.map(async (type) => {
        const qs = new URLSearchParams({
          jcd,
          rno: String(rno),
          hd,
          type,
        });
        const data = await fetchJsonWithTimeout(
          `${base}/api/odds?${qs.toString()}`,
          timeoutMs,
          fetchImpl,
          apiKey
        );
        return { type, data };
      })
    );

    const oddsByType = {};
    let fetchedAt = null;
    let isClosed = false;
    let hasAnyOdds = false;

    for (const { type, data } of results) {
      if (!data?.ok) {
        throw new Error(data?.message || `${type}オッズ取得エラー`);
      }
      oddsByType[type] = data.odds || {};
      if (Object.keys(oddsByType[type]).length > 0) hasAnyOdds = true;
      if (data.fetchedAt) fetchedAt = data.fetchedAt;
      if (data.isClosed) isClosed = true;
    }

    return {
      ok: true,
      oddsByType,
      fetchedAt,
      isClosed,
      hasAnyOdds,
    };
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    const isAuth = err?.status === 401 || err?.code === 'UNAUTHORIZED';
    return {
      ok: false,
      timeout: isTimeout,
      authFailed: isAuth,
      error: isAuth ? 'UNAUTHORIZED' : isTimeout ? 'TIMEOUT' : 'FETCH_ERROR',
      message: isAuth
        ? '合言葉（X-Api-Key）が一致しません（12R収支タブで確認）'
        : isTimeout
          ? 'オッズ取得がタイムアウトしました（前回値を保持）'
          : `オッズ取得失敗: ${err?.message || '通信エラー'}`,
    };
  }
}

/**
 * 直前情報（展示タイム・チルト・S展示・安定板・風速）を取得する
 */
export async function fetchBeforeinfo({
  workerUrl,
  apiKey = '',
  jcd,
  rno,
  hd,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  isOnline,
} = {}) {
  const base = normalizeWorkerUrl(workerUrl);
  if (!base) {
    return {
      ok: false,
      error: 'NO_WORKER_URL',
      message: 'Worker URL が未設定です（12R収支タブで設定してください）',
    };
  }
  if (!checkOnline(isOnline)) {
    return {
      ok: false,
      offline: true,
      error: 'OFFLINE',
      message: 'オフライン中：前回保存データで動作中',
    };
  }
  if (!jcd || jcd === '00' || !rno || !hd) {
    return {
      ok: false,
      error: 'INVALID_PARAMS',
      message: '開催場・日付・レース番号が不正です',
    };
  }

  try {
    const qs = new URLSearchParams({
      jcd,
      rno: String(rno),
      hd,
    });
    const data = await fetchJsonWithTimeout(
      `${base}/api/beforeinfo?${qs.toString()}`,
      timeoutMs,
      fetchImpl,
      apiKey
    );
    if (!data?.ok) {
      throw new Error(data?.message || '展示情報取得エラー');
    }

    return {
      ok: true,
      beforeinfo: {
        fetchedAt: data.fetchedAt || null,
        stabilizer: Boolean(data.stabilizer),
        weather: data.weather || null,
        boats: Array.isArray(data.boats) ? data.boats : [],
      },
    };
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    const isAuth = err?.status === 401 || err?.code === 'UNAUTHORIZED';
    return {
      ok: false,
      timeout: isTimeout,
      authFailed: isAuth,
      error: isAuth ? 'UNAUTHORIZED' : isTimeout ? 'TIMEOUT' : 'FETCH_ERROR',
      message: isAuth
        ? '合言葉（X-Api-Key）が一致しません（12R収支タブで確認）'
        : isTimeout
          ? '展示取得がタイムアウトしました（前回値を保持）'
          : `展示取得失敗: ${err?.message || '通信エラー'}`,
    };
  }
}

/**
 * 出走表（/api/racelist）を取得する
 */
export async function fetchRacelist({
  workerUrl,
  apiKey = '',
  jcd,
  rno,
  hd,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  isOnline,
} = {}) {
  const base = normalizeWorkerUrl(workerUrl);
  if (!base) return { ok: false, error: 'NO_WORKER_URL', message: 'Worker URL が未設定です' };
  if (!checkOnline(isOnline)) {
    return { ok: false, offline: true, error: 'OFFLINE', message: 'オフライン中です' };
  }
  if (!jcd || jcd === '00' || !rno || !hd) {
    return { ok: false, error: 'INVALID_PARAMS', message: '開催場・日付・レース番号が不正です' };
  }

  try {
    const qs = new URLSearchParams({ jcd, rno: String(rno), hd });
    const data = await fetchJsonWithTimeout(
      `${base}/api/racelist?${qs.toString()}`,
      timeoutMs,
      fetchImpl,
      apiKey
    );
    if (!data?.ok) throw new Error(data?.message || '出走表取得エラー');
    return {
      ok: true,
      fetchedAt: data.fetchedAt || null,
      boats: Array.isArray(data.boats) ? data.boats : [],
    };
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    const isAuth = err?.status === 401 || err?.code === 'UNAUTHORIZED';
    return {
      ok: false,
      timeout: isTimeout,
      authFailed: isAuth,
      error: isAuth ? 'UNAUTHORIZED' : isTimeout ? 'TIMEOUT' : 'FETCH_ERROR',
      message: err?.message || '出走表の取得に失敗しました',
    };
  }
}

/**
 * 選手詳細データ（/api/racer?toban=XXXX）を取得する
 */
export async function fetchRacerDetail({
  workerUrl,
  apiKey = '',
  toban,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  isOnline,
} = {}) {
  const base = normalizeWorkerUrl(workerUrl);
  if (!base) return { ok: false, error: 'NO_WORKER_URL', message: 'Worker URL が未設定です' };
  if (!checkOnline(isOnline)) {
    return { ok: false, offline: true, error: 'OFFLINE', message: 'オフライン中です' };
  }
  if (!/^\d{4}$/.test(String(toban || '').trim())) {
    return { ok: false, error: 'INVALID_TOBAN', message: '登録番号が不正です' };
  }

  try {
    const qs = new URLSearchParams({ toban: String(toban).trim() });
    const data = await fetchJsonWithTimeout(
      `${base}/api/racer?${qs.toString()}`,
      timeoutMs,
      fetchImpl,
      apiKey
    );
    if (!data?.ok) throw new Error(data?.message || '選手詳細取得エラー');
    return {
      ok: true,
      toban: data.toban,
      fetchedAt: data.fetchedAt || null,
      profile: data.profile || null,
      courses: Array.isArray(data.courses) ? data.courses : [],
      recentSeries: Array.isArray(data.recentSeries) ? data.recentSeries : [],
    };
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    const isAuth = err?.status === 401 || err?.code === 'UNAUTHORIZED';
    return {
      ok: false,
      timeout: isTimeout,
      authFailed: isAuth,
      error: isAuth ? 'UNAUTHORIZED' : isTimeout ? 'TIMEOUT' : 'FETCH_ERROR',
      message: err?.message || '選手詳細の取得に失敗しました',
    };
  }
}

/**
 * レース結果・払戻金（/api/result）を取得する
 */
export async function fetchRaceResult({
  workerUrl,
  apiKey = '',
  jcd,
  rno,
  hd,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  isOnline,
} = {}) {
  const base = normalizeWorkerUrl(workerUrl);
  if (!base) {
    return { ok: false, error: 'NO_WORKER_URL', message: 'Worker URL が未設定です（12R収支タブで設定してください）' };
  }
  if (!checkOnline(isOnline)) {
    return { ok: false, offline: true, error: 'OFFLINE', message: 'オフライン中です' };
  }
  if (!jcd || jcd === '00' || !rno || !hd) {
    return { ok: false, error: 'INVALID_PARAMS', message: '開催場・日付・レース番号が不正です' };
  }

  try {
    const qs = new URLSearchParams({ jcd, rno: String(rno), hd });
    const data = await fetchJsonWithTimeout(
      `${base}/api/result?${qs.toString()}`,
      timeoutMs,
      fetchImpl,
      apiKey
    );
    if (!data?.ok) throw new Error(data?.message || 'レース結果取得エラー');
    return {
      ok: true,
      fetchedAt: data.fetchedAt || null,
      isSettled: Boolean(data.isSettled),
      arrival: Array.isArray(data.arrival) ? data.arrival : [],
      kimarite: String(data.kimarite || ''),
      refundFrames: Array.isArray(data.refundFrames) ? data.refundFrames : [],
      payouts: data.payouts || { '3t': [], '3f': [], '2t': [], '2f': [] },
    };
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    const isAuth = err?.status === 401 || err?.code === 'UNAUTHORIZED';
    return {
      ok: false,
      timeout: isTimeout,
      authFailed: isAuth,
      error: isAuth ? 'UNAUTHORIZED' : isTimeout ? 'TIMEOUT' : 'FETCH_ERROR',
      message: isAuth
        ? '合言葉（X-Api-Key）が一致しません（12R収支タブで確認）'
        : isTimeout
          ? 'レース結果取得がタイムアウトしました'
          : err?.message || 'レース結果の取得に失敗しました',
    };
  }
}

/**
 * 1タップ同時並列取得：登録買い目の必要券種オッズ（/api/odds）＋直前情報（/api/beforeinfo）＋必要時出走表（/api/racelist）
 */
export async function fetchOddsAndBeforeinfo({
  workerUrl,
  apiKey = '',
  jcd,
  rno,
  hd,
  types = [],
  includeRacelist = false,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  isOnline,
} = {}) {
  const base = normalizeWorkerUrl(workerUrl);
  if (!base) {
    return {
      ok: false,
      error: 'NO_WORKER_URL',
      message: 'Worker URL が未設定です（12R収支タブで設定してください）',
    };
  }
  if (!checkOnline(isOnline)) {
    return {
      ok: false,
      offline: true,
      error: 'OFFLINE',
      message: 'オフライン中：前回保存データで動作中',
    };
  }

  const uniqueTypes = [...new Set((types || []).filter((t) => TICKET_TYPES.includes(t)))];

  const [oddsResult, beforeinfoResult, racelistResult] = await Promise.all([
    uniqueTypes.length > 0
      ? fetchRaceOdds({
          workerUrl: base,
          apiKey,
          jcd,
          rno,
          hd,
          types: uniqueTypes,
          timeoutMs,
          fetchImpl,
          isOnline,
        })
      : Promise.resolve({
          ok: true,
          skipped: true,
          oddsByType: {},
          fetchedAt: null,
          isClosed: false,
          hasAnyOdds: false,
        }),
    fetchBeforeinfo({
      workerUrl: base,
      apiKey,
      jcd,
      rno,
      hd,
      timeoutMs,
      fetchImpl,
      isOnline,
    }),
    includeRacelist
      ? fetchRacelist({
          workerUrl: base,
          apiKey,
          jcd,
          rno,
          hd,
          timeoutMs,
          fetchImpl,
          isOnline,
        })
      : Promise.resolve({ ok: true, skipped: true, boats: [] }),
  ]);

  const anyOk =
    (oddsResult.ok && !oddsResult.skipped) ||
    beforeinfoResult.ok ||
    (racelistResult.ok && !racelistResult.skipped);
  return {
    ok: anyOk,
    authFailed: Boolean(
      oddsResult.authFailed || beforeinfoResult.authFailed || racelistResult.authFailed
    ),
    offline: Boolean(oddsResult.offline || beforeinfoResult.offline || racelistResult.offline),
    oddsResult,
    beforeinfoResult,
    racelistResult,
  };
}
