import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly title = signal('btc-dashboard');

  ngOnInit() {
    // Optional: CryptoCompare API Key (falls Limits bei dir greifen).
    // Hinweis: In einer statischen Website ist ein Key öffentlich sichtbar.
    const CRYPTOCOMPARE_API_KEY = '';

    // =========================
    // 1) DATE PARSING (FIX)
    // =========================
    function isISODateOnly(s: string) {
      return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
    }

    // Unterstützt: "YYYY-MM-DD", "DD.MM.YYYY", "DD.MM.YY"
    function parseTradeDate(d: Date | string) {
      if (d instanceof Date) return d;

      if (typeof d === 'string') {
        if (isISODateOnly(d)) return new Date(d + 'T12:00:00Z');

        const m = d.match(/^\s*(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\s*$/);
        if (m) {
          const day = parseInt(m[1], 10);
          const month = parseInt(m[2], 10) - 1;
          let year = parseInt(m[3], 10);
          if (year < 100) year = year <= 69 ? 2000 + year : 1900 + year;
          return new Date(Date.UTC(year, month, day, 12, 0, 0, 0));
        }
      }

      return new Date(d);
    }

    function normalizeMiddayUTC(dateOrMs: Date | string | number) {
      const dt = typeof dateOrMs === 'number' ? new Date(dateOrMs) : parseTradeDate(dateOrMs);
      dt.setUTCHours(12, 0, 0, 0);
      return dt;
    }

    // =========================
    // 2) JSON loader by id
    // =========================
    function getQueryId() {
      const urlParams = new URLSearchParams(window.location.search);
      const id = urlParams.get('id');
      if (!id) return '';
      const regex = /^[a-zA-Z0-9]{12}$/;
      return regex.test(id) ? id : 'error';
    }

    async function loadTrades() {
      const statusEl = document.getElementById('status')!;
      try {
        const id = getQueryId();
        const url = `data${id}.json`;
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        if (!id) statusEl.innerHTML = '<div class="statusChip">Demo</div>';
        else statusEl.innerHTML = '';

        const json = await response.json();
        if (!json || !Array.isArray(json.data)) throw new Error('JSON: data[] fehlt');
        return json.data;
      } catch (error) {
        statusEl.innerHTML =
          '<div class="statusChip">Trades konnten nicht geladen werden (ID/JSON prüfen)</div>';
        console.error('Fehler beim Laden der JSON-Daten:', error);
        return null;
      }
    }

    // =========================
    // 3) Formatter
    // =========================
    function fmtEur(v: number) {
      return new Intl.NumberFormat('de-DE', {
        style: 'currency',
        currency: 'EUR',
        maximumFractionDigits: 2,
      }).format(v);
    }
    function fmtBtc(v: number) {
      return (
        new Intl.NumberFormat('de-DE', {
          minimumFractionDigits: 8,
          maximumFractionDigits: 8,
        }).format(v) + ' BTC'
      );
    }
    function fmtDate(d: Date) {
      return new Intl.DateTimeFormat('de-DE', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(parseTradeDate(d));
    }

    // =========================
    // 4) Spot Price APIs
    // =========================
    function fetchFromCoinGeckoSpot() {
      const url = 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur';
      return fetch(url)
        .then((res) => res.json())
        .then((data) => {
          if (data && data.bitcoin && typeof data.bitcoin.eur === 'number') return data.bitcoin.eur;
          throw new Error('CoinGecko: kein Preis in Antwort');
        });
    }

    function fetchFromCoinbaseSpot() {
      const url = 'https://api.coinbase.com/v2/prices/BTC-EUR/spot';
      return fetch(url)
        .then((res) => res.json())
        .then((data) => {
          if (data && data.data && data.data.amount) {
            const p = parseFloat(data.data.amount);
            if (isFinite(p)) return p;
          }
          throw new Error('Coinbase: kein Preis in Antwort');
        });
    }

    function fetchFromCryptoCompareSpot() {
      let url = 'https://min-api.cryptocompare.com/data/price?fsym=BTC&tsyms=EUR';
      if (CRYPTOCOMPARE_API_KEY) url += '&api_key=' + encodeURIComponent(CRYPTOCOMPARE_API_KEY);
      return fetch(url)
        .then((res) => res.json())
        .then((data) => {
          if (data && typeof data.EUR === 'number') return data.EUR;
          throw new Error('CryptoCompare: kein Preis in Antwort');
        });
    }

    function fetchCurrentPriceEUR() {
      return fetchFromCoinGeckoSpot()
        .catch(() => fetchFromCoinbaseSpot())
        .catch(() => fetchFromCryptoCompareSpot())
        .then((price) => {
          if (typeof price !== 'number' || !isFinite(price) || price <= 0)
            throw new Error('Ungültiger Preiswert');
          return price;
        });
    }

    // =========================
    // 5) History (multi-year) + Cache
    // =========================
    const HISTORY_CACHE_KEY = 'btc_eur_histoday_cache_v2';
    function sleep(ms: number) {
      return new Promise((r) => setTimeout(r, ms));
    }

    function readHistoryCache() {
      try {
        const raw = localStorage.getItem(HISTORY_CACHE_KEY);
        if (!raw) return null;
        const j = JSON.parse(raw);
        if (!j || !Array.isArray(j.points)) return null;
        return j;
      } catch (_) {
        return null;
      }
    }

    function writeHistoryCache(pointsSec: { t: number; p: number }[]) {
      try {
        const MAX = 25 * 366;
        if (pointsSec.length > MAX) pointsSec = pointsSec.slice(pointsSec.length - MAX);
        localStorage.setItem(
          HISTORY_CACHE_KEY,
          JSON.stringify({ updatedAt: Date.now(), points: pointsSec }),
        );
      } catch (e) {
        console.warn('writeHistoryCache:', e);
      }
    }

    function dedupeAndSort(points: { t: number; p: number }[]) {
      const m = new Map<number, number>();
      for (const pt of points) {
        if (!isFinite(pt.t) || !isFinite(pt.p) || pt.p <= 0) continue;
        m.set(pt.t, pt.p);
      }
      const out: { t: number; p: number }[] = [];
      m.forEach((p, t) => out.push({ t, p }));
      out.sort((a, b) => a.t - b.t);
      return out;
    }

    async function fetchCryptoCompareHistodayBackfill(
      toTsSec: number,
      targetStartSec: number,
      maxLoops?: number,
    ) {
      const out: { t: number; p: number }[] = [];
      let cursorTo = Math.floor(toTsSec);
      const loops = Math.max(1, Math.min(30, maxLoops || 20));

      for (let i = 0; i < loops; i++) {
        let url =
          'https://min-api.cryptocompare.com/data/v2/histoday?fsym=BTC&tsym=EUR&limit=2000&toTs=' +
          cursorTo;
        if (CRYPTOCOMPARE_API_KEY) url += '&api_key=' + encodeURIComponent(CRYPTOCOMPARE_API_KEY);

        const res = await fetch(url);
        const json = await res.json();
        const arr = json && json.Data && Array.isArray(json.Data.Data) ? json.Data.Data : null;
        if (!arr || !arr.length) throw new Error('CryptoCompare histoday: keine Daten');

        for (const row of arr) {
          const t = Number(row.time),
            p = Number(row.close);
          if (isFinite(t) && isFinite(p) && p > 0) out.push({ t, p });
        }

        const earliest = Number(arr[0].time);
        if (!isFinite(earliest) || earliest <= targetStartSec) break;
        cursorTo = earliest - 1;

        await sleep(220);
      }

      return out;
    }

    async function fetchCoinGeckoHistory365d() {
      const res = await fetch(
        'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=eur&days=365&interval=daily',
      );
      const json = await res.json();
      if (!json || !Array.isArray(json.prices)) throw new Error('CoinGecko history: keine prices');
      const out: { t: number; p: number }[] = [];
      for (const pair of json.prices) {
        const ts = Number(pair[0]),
          price = Number(pair[1]);
        const d = normalizeMiddayUTC(new Date(ts));
        out.push({ t: Math.floor(d.getTime() / 1000), p: price });
      }
      return out;
    }

    async function getHistoricalDailyPricesEUR(startMs: Date, endMs: Date) {
      const startSec = Math.floor(normalizeMiddayUTC(startMs).getTime() / 1000);
      const endSec = Math.floor(normalizeMiddayUTC(endMs).getTime() / 1000);

      let points = <any>[];
      const cache = readHistoryCache();
      if (cache && Array.isArray(cache.points)) {
        for (const row of cache.points) {
          if (Array.isArray(row) && row.length >= 2)
            points.push({ t: Number(row[0]), p: Number(row[1]) });
        }
        points = dedupeAndSort(points);
      }

      const haveEarliest = points.length ? points[0].t : null;
      const haveLatest = points.length ? points[points.length - 1].t : null;

      const needsBackfill = haveEarliest === null || haveEarliest > startSec;
      const needsUpdate = haveLatest === null || haveLatest < endSec - 2 * 86400;

      if (needsBackfill) {
        const toTs = haveEarliest ? haveEarliest : endSec;
        try {
          points = dedupeAndSort(
            points.concat(await fetchCryptoCompareHistodayBackfill(toTs, startSec, 20)),
          );
        } catch (e) {
          console.warn('CryptoCompare backfill failed:', e);
        }
      }

      if (needsUpdate) {
        try {
          const recentStart = Math.max(startSec, endSec - 760 * 86400);
          points = dedupeAndSort(
            points.concat(await fetchCryptoCompareHistodayBackfill(endSec, recentStart, 3)),
          );
        } catch (e) {
          console.warn('CryptoCompare recent failed:', e);
        }
      }

      if (!points.length || points[points.length - 1].t < endSec - 20 * 86400) {
        try {
          points = dedupeAndSort(points.concat(await fetchCoinGeckoHistory365d()));
        } catch (e) {
          console.warn('CoinGecko 365d fallback failed:', e);
        }
      }

      if (points.length)
        writeHistoryCache(points.map((pt: { t: number; p: number }) => [pt.t, pt.p]));
      return points.filter((pt: { t: number; p: number }) => pt.t >= startSec && pt.t <= endSec);
    }

    // =========================
    // 6) Chart (hover/touch/zoom) + trade dots
    // =========================
    const view = { minX: null as number | null, maxX: null as number | null, activeRange: 'all' };
    const chartMeta = {
      padLeft: 78,
      padRight: 12,
      padTop: 18,
      padBottom: 36,
      rect: null as DOMRect | null,
      allMinX: 0,
      allMaxX: 1,
      minX: 0,
      maxX: 1,
      minY: 0,
      maxY: 1,
      points: [] as {
        time: number;
        x: number;
        y: number;
        value: number;
        invested: number;
        date: Date;
      }[],
    };

    function clamp(v: number, lo: number, hi: number): number {
      return Math.max(lo, Math.min(hi, v));
    }

    function setActiveRangeUI(val: string) {
      document.querySelectorAll('#rangeControls .rbtn').forEach((btn) => {
        const htmlBtn = btn as HTMLElement;
        if (htmlBtn.dataset['range'] === val) htmlBtn.classList.add('active');
        else htmlBtn.classList.remove('active');
      });
    }

    function nearestPoint(
      points: { time: number; x: number; y: number; value: number; invested: number; date: Date }[],
      tMs: number,
    ) {
      if (!points.length) return null;
      let lo = 0,
        hi = points.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid].time < tMs) lo = mid + 1;
        else hi = mid;
      }
      if (lo <= 0) return points[0];
      if (lo >= points.length) return points[points.length - 1];
      const a = points[lo - 1],
        b = points[lo];
      return Math.abs(a.time - tMs) <= Math.abs(b.time - tMs) ? a : b;
    }

    function sliceByTime<T extends { tMs: number }>(
      series: T[],
      minMs: number,
      maxMs: number,
    ): T[] {
      let lo = 0,
        hi = series.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (series[mid].tMs < minMs) lo = mid + 1;
        else hi = mid;
      }
      const start = Math.max(0, lo - 1);

      lo = 0;
      hi = series.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (series[mid].tMs <= maxMs) lo = mid + 1;
        else hi = mid;
      }
      const end = Math.min(series.length, lo + 1);
      return series.slice(start, end);
    }

    function drawSignedFill(
      ctx: CanvasRenderingContext2D,
      winPts: { tMs: number; value: number; invested: number }[],
      xScale: (tMs: number) => number,
      yScale: (value: number) => number,
      rect: { height: number },
    ) {
      const padTop = chartMeta.padTop;
      const padBottom = chartMeta.padBottom;

      function makeFillGradient(isPositive: boolean) {
        const g = ctx.createLinearGradient(0, padTop, 0, rect.height - padBottom);
        if (isPositive) {
          g.addColorStop(0, 'rgba(0,229,160,0.22)');
          g.addColorStop(1, 'rgba(0,229,160,0.00)');
        } else {
          g.addColorStop(0, 'rgba(255,92,122,0.22)');
          g.addColorStop(1, 'rgba(255,92,122,0.00)');
        }
        return g;
      }

      function addRegionPath(region: { tMs: number; value: number; invested: number }[]) {
        ctx.beginPath();
        for (let i = 0; i < region.length; i++) {
          const x = xScale(region[i].tMs);
          const y = yScale(region[i].value);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = region.length - 1; i >= 0; i--) {
          const x = xScale(region[i].tMs);
          const y = yScale(region[i].invested);
          ctx.lineTo(x, y);
        }
        ctx.closePath();
      }

      const regionsPos = [];
      const regionsNeg = [];
      let cur = <any>[];
      let curSign = null;

      function signOf(pt: { value: number; invested: number }) {
        const d = pt.value - pt.invested;
        if (d > 0) return 1;
        if (d < 0) return -1;
        return 0;
      }

      for (let i = 0; i < winPts.length; i++) {
        const pt = winPts[i];
        const s: number = signOf(pt) || curSign || 1;

        if (curSign === null) {
          curSign = s;
          cur.push(pt);
          continue;
        }

        const prev = winPts[i - 1];
        const prevSign = signOf(prev);
        const thisSign = signOf(pt);

        if ((prevSign > 0 && thisSign < 0) || (prevSign < 0 && thisSign > 0)) {
          const d1 = prev.value - prev.invested;
          const d2 = pt.value - pt.invested;
          const ratio = d1 / (d1 - d2);

          const tMs = prev.tMs + (pt.tMs - prev.tMs) * ratio;
          const value = prev.value + (pt.value - prev.value) * ratio;
          const invested = prev.invested + (pt.invested - prev.invested) * ratio;
          const inter = { tMs, value, invested };

          cur.push(inter);
          if (curSign > 0) regionsPos.push(cur);
          else regionsNeg.push(cur);

          cur = [inter, pt];
          curSign = thisSign;
        } else {
          cur.push(pt);
          if (thisSign !== 0) curSign = thisSign;
        }
      }

      if (cur.length && curSign !== null) {
        if (curSign > 0) regionsPos.push(cur);
        else regionsNeg.push(cur);
      }

      if (regionsPos.length) {
        ctx.save();
        ctx.fillStyle = makeFillGradient(true);
        for (const region of regionsPos) {
          addRegionPath(region);
          ctx.fill();
        }
        ctx.restore();
      }
      if (regionsNeg.length) {
        ctx.save();
        ctx.fillStyle = makeFillGradient(false);
        for (const region of regionsNeg) {
          addRegionPath(region);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    function drawChart(series: { tMs: number; value: number; invested: number }[], trades: any[]) {
      const canvas = document.getElementById('portfolioCanvas') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      const rect = canvas.getBoundingClientRect();

      canvas.width = rect.width * window.devicePixelRatio;
      canvas.height = rect.height * window.devicePixelRatio;
      ctx.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      chartMeta.rect = rect;

      if (!series || series.length < 2) {
        ctx.fillStyle = '#8b90a4';
        ctx.font = '12px system-ui';
        ctx.fillText('Keine Historie verfügbar (API/Key prüfen).', 12, rect.height / 2);
        chartMeta.points = [];
        return;
      }

      chartMeta.allMinX = series[0].tMs;
      chartMeta.allMaxX = series[series.length - 1].tMs;

      if (view.minX == null || view.maxX == null) {
        view.minX = chartMeta.allMinX;
        view.maxX = chartMeta.allMaxX;
      }

      let minX = clamp(view.minX, chartMeta.allMinX, chartMeta.allMaxX);
      let maxX = clamp(view.maxX, chartMeta.allMinX, chartMeta.allMaxX);

      const minWindow = 7 * 86400 * 1000;
      if (maxX - minX < minWindow)
        maxX = clamp(minX + minWindow, chartMeta.allMinX, chartMeta.allMaxX);

      view.minX = minX;
      view.maxX = maxX;

      const win = sliceByTime(series, minX, maxX);

      let minY = Math.min(win[0].value, win[0].invested);
      let maxY = Math.max(win[0].value, win[0].invested);
      for (const p of win) {
        if (p.value < minY) minY = p.value;
        if (p.value > maxY) maxY = p.value;
        if (p.invested < minY) minY = p.invested;
        if (p.invested > maxY) maxY = p.invested;
      }
      if (minY === maxY) {
        minY *= 0.95;
        maxY *= 1.05;
      }
      const yPad = (maxY - minY) * 0.08;
      minY -= yPad;
      maxY += yPad;

      chartMeta.minX = minX;
      chartMeta.maxX = maxX;
      chartMeta.minY = minY;
      chartMeta.maxY = maxY;

      const padLeft = chartMeta.padLeft,
        padRight = chartMeta.padRight,
        padTop = chartMeta.padTop,
        padBottom = chartMeta.padBottom;
      const plotW = rect.width - padLeft - padRight;
      const plotH = rect.height - padTop - padBottom;

      function xScale(t: number) {
        return padLeft + ((t - minX) / (maxX - minX)) * plotW;
      }
      function yScale(v: number) {
        return padTop + plotH * (1 - (v - minY) / (maxY - minY));
      }

      // Grid + y-axis labels
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      const yGridSteps = 3;
      for (let g = 0; g <= yGridSteps; g++) {
        const val = minY + ((maxY - minY) * g) / yGridSteps;
        const y = yScale(val);
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(rect.width - padRight, y);
        ctx.stroke();

        ctx.fillStyle = '#8b90a4';
        ctx.font = '10px system-ui';
        ctx.textAlign = 'left';
        ctx.fillText(fmtEur(val), 10, y - 2);
      }
      ctx.setLineDash([]);

      // X axis baseline
      const yBottom = rect.height - padBottom;
      ctx.beginPath();
      ctx.moveTo(padLeft, yBottom);
      ctx.lineTo(rect.width - padRight, yBottom);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.stroke();

      // X ticks
      ctx.fillStyle = '#8b90a4';
      ctx.font = '10px system-ui';
      ctx.textAlign = 'center';
      const ticks = 6;
      for (let i = 0; i < ticks; i++) {
        const r = i / (ticks - 1);
        const t = minX + r * (maxX - minX);
        const x = xScale(t);

        ctx.beginPath();
        ctx.moveTo(x, yBottom);
        ctx.lineTo(x, yBottom + 4);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.stroke();

        const d = new Date(t);
        const opt: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit' };
        if (new Date(maxX).getFullYear() - new Date(minX).getFullYear() >= 1) opt.year = '2-digit';
        ctx.fillText(new Intl.DateTimeFormat('de-DE', opt).format(d), x, yBottom + 16);
      }

      // Hover points
      chartMeta.points = win.map((p) => ({
        time: p.tMs,
        x: xScale(p.tMs),
        y: yScale(p.value),
        value: p.value,
        invested: p.invested,
        date: new Date(p.tMs),
      }));

      // Invested line (dashed)
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      for (let i = 0; i < win.length; i++) {
        const x = xScale(win[i].tMs);
        const y = yScale(win[i].invested);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Fill P/L area with fading (red/green)
      drawSignedFill(ctx, win, xScale, yScale, rect);

      // Portfolio line color: red↔green based on delta
      let maxAbs = 1;
      for (const p of win) {
        const d = Math.abs(p.value - p.invested);
        if (d > maxAbs) maxAbs = d;
      }
      const red = { r: 255, g: 92, b: 122 };
      const green = { r: 0, g: 229, b: 160 };
      const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

      function colorForDelta(delta: number) {
        let d = delta / maxAbs;
        if (d > 1) d = 1;
        if (d < -1) d = -1;
        const t = (d + 1) / 2;
        const r = Math.round(lerp(red.r, green.r, t));
        const g = Math.round(lerp(red.g, green.g, t));
        const b = Math.round(lerp(red.b, green.b, t));
        return `rgb(${r},${g},${b})`;
      }

      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (let i = 0; i < chartMeta.points.length - 1; i++) {
        const p1 = chartMeta.points[i];
        const p2 = chartMeta.points[i + 1];
        const deltaMid = (p1.value - p1.invested + (p2.value - p2.invested)) / 2;
        ctx.strokeStyle = colorForDelta(deltaMid);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      // Trade dots (orange); do NOT merge — offset multiple buys on same day
      if (trades && trades.length) {
        const groups = new Map();
        for (const t of trades) {
          const dayMs = normalizeMiddayUTC(t.dateNorm).getTime();
          if (!groups.has(dayMs)) groups.set(dayMs, []);
          groups.get(dayMs).push(t);
        }

        ctx.save();
        const dotColor =
          getComputedStyle(document.documentElement).getPropertyValue('--trade-dot').trim() ||
          '#ff9f0a';
        groups.forEach((grp, dayMs) => {
          if (dayMs < minX || dayMs > maxX) return;
          const p = nearestPoint(chartMeta.points, dayMs);
          if (!p) return;

          const n = grp.length;
          for (let idx = 0; idx < n; idx++) {
            const offset = (idx - (n - 1) / 2) * 8;
            const x = clamp(p.x + offset, padLeft + 2, rect.width - padRight - 2);
            const y = p.y;

            ctx.beginPath();
            ctx.arc(x, y, 4.2, 0, Math.PI * 2);
            ctx.fillStyle = dotColor;
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = 'rgba(0,0,0,0.55)';
            ctx.stroke();
          }
        });
        ctx.restore();
      }
    }

    // Hover + touch + zoom (and scroll lock on touch)
    function setupHoverAndZoom(seriesRef: {
      current: { tMs: number; value: number; invested: number }[];
      trades: any[];
    }) {
      const canvas = document.getElementById('portfolioCanvas') as HTMLCanvasElement;
      const tooltip = document.getElementById('chartTooltip') as HTMLDivElement;
      const marker = document.getElementById('chartMarker') as HTMLDivElement;
      const vline = document.getElementById('chartVLine') as HTMLDivElement;
      const xdot = document.getElementById('chartXDot') as HTMLDivElement;
      const card = document.getElementById('chartCard') as HTMLDivElement;
      card.style.position = 'relative';

      let scrollLocked = false;
      let prevOverflow = '';

      function lockScroll() {
        if (scrollLocked) return;
        scrollLocked = true;
        prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
      }
      function unlockScroll() {
        if (!scrollLocked) return;
        scrollLocked = false;
        document.body.style.overflow = prevOverflow || '';
      }

      function hide() {
        tooltip.style.opacity = '0';
        tooltip.style.visibility = 'hidden';
        marker.style.opacity = '0';
        vline.style.opacity = '0';
        xdot.style.opacity = '0';
      }

      function handlePos(clientX: number) {
        if (!chartMeta.rect || !chartMeta.points.length) {
          hide();
          return;
        }

        const rect = canvas.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();

        const xLocal = clientX - rect.left;
        const padLeft = chartMeta.padLeft;
        const plotW = chartMeta.rect.width - chartMeta.padLeft - chartMeta.padRight;

        if (xLocal < padLeft || xLocal > padLeft + plotW) {
          hide();
          return;
        }

        const t = chartMeta.minX + ((xLocal - padLeft) / plotW) * (chartMeta.maxX - chartMeta.minX);
        const p = nearestPoint(chartMeta.points, t);
        if (!p) {
          hide();
          return;
        }

        const delta = p.value - p.invested;
        const dateLabel = new Intl.DateTimeFormat('de-DE', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        }).format(p.date);
        const sign = delta >= 0 ? '+' : '';

        // shorter + 2-line tooltip (mobile-friendly)
        tooltip.textContent = `${dateLabel}
${fmtEur(p.value)} • Investiert ${fmtEur(p.invested)} (${sign}${fmtEur(delta)})`;

        const xCardRaw = rect.left - cardRect.left + p.x;
        const yCard = rect.top - cardRect.top + p.y;

        // marker stays at the true point
        marker.style.left = xCardRaw + 'px';
        marker.style.top = yCard + 'px';
        marker.style.opacity = '1';

        // --- TOOLTIP CLAMPING (fix: no edge clipping on mobile) ---
        tooltip.style.visibility = 'hidden';
        tooltip.style.opacity = '0';
        tooltip.style.transform = 'translate(-50%,-140%)';
        tooltip.style.left = xCardRaw + 'px';
        tooltip.style.top = yCard - 14 + 'px';

        const cardW = card.clientWidth;
        const pad = 8;
        const halfW = tooltip.offsetWidth / 2;

        // clamp X to keep tooltip fully inside the card
        const xCard = Math.max(halfW + pad, Math.min(cardW - halfW - pad, xCardRaw));

        // place below if not enough space above
        const needBelow = yCard - tooltip.offsetHeight - 24 < 0;

        if (needBelow) {
          tooltip.style.transform = 'translate(-50%, 14px)';
          tooltip.style.top = yCard + 'px';
        } else {
          tooltip.style.transform = 'translate(-50%,-140%)';
          tooltip.style.top = yCard - 14 + 'px';
        }

        tooltip.style.left = xCard + 'px';
        tooltip.style.visibility = 'visible';
        tooltip.style.opacity = '1';

        // vertical dashed line + x-dot (stay on the real x)
        vline.style.left = xCardRaw + 'px';
        vline.style.top = rect.top - cardRect.top + 'px';
        vline.style.height = rect.height + 'px';
        vline.style.opacity = '1';

        xdot.style.left = xCardRaw + 'px';
        xdot.style.top = rect.top - cardRect.top + rect.height - chartMeta.padBottom + 'px';
        xdot.style.opacity = '1';
      }

      canvas.addEventListener('mousemove', (e) => handlePos(e.clientX));
      canvas.addEventListener('mouseleave', hide);

      // Wheel zoom (desktop)
      canvas.addEventListener(
        'wheel',
        (e) => {
          if (!chartMeta.rect || !chartMeta.points.length) return;
          e.preventDefault();

          const rect = canvas.getBoundingClientRect();
          const padLeft = chartMeta.padLeft;
          const plotW = chartMeta.rect.width - chartMeta.padLeft - chartMeta.padRight;

          let xLocal = e.clientX - rect.left;
          xLocal = clamp(xLocal, padLeft, padLeft + plotW);
          const tCenter =
            chartMeta.minX + ((xLocal - padLeft) / plotW) * (chartMeta.maxX - chartMeta.minX);

          const factor = e.deltaY > 0 ? 1.15 : 0.87;
          if (!view.maxX || !view.minX) return;
          let win = (view.maxX - view.minX) * factor;
          const minWin = 7 * 86400 * 1000;
          win = Math.max(minWin, win);

          let newMin = tCenter - win / 2;
          let newMax = tCenter + win / 2;

          const allMin = chartMeta.allMinX,
            allMax = chartMeta.allMaxX;
          if (newMin < allMin) {
            newMax += allMin - newMin;
            newMin = allMin;
          }
          if (newMax > allMax) {
            newMin -= newMax - allMax;
            newMax = allMax;
          }
          newMin = Math.max(allMin, newMin);
          newMax = Math.min(allMax, newMax);

          view.minX = newMin;
          view.maxX = newMax;
          view.activeRange = 'custom';
          setActiveRangeUI('');

          drawChart(seriesRef.current, seriesRef.trades);
          handlePos(e.clientX);
        },
        { passive: false },
      );

      // Touch hover + pinch zoom
      let pinch = { active: false, startDist: 0, startMin: 0, startMax: 0, startCenter: 0 };

      const dist = (t1: Touch, t2: Touch) => {
        const dx = t1.clientX - t2.clientX;
        const dy = t1.clientY - t2.clientY;
        return Math.sqrt(dx * dx + dy * dy);
      };
      const midX = (t1: Touch, t2: Touch) => (t1.clientX + t2.clientX) / 2;

      canvas.addEventListener(
        'touchstart',
        (e: TouchEvent) => {
          if (!chartMeta.rect || !chartMeta.points.length) return;
          lockScroll();

          if (e.touches.length === 1) {
            e.preventDefault();
            handlePos(e.touches[0].clientX);
          } else if (e.touches.length === 2) {
            e.preventDefault();
            pinch.active = true;
            pinch.startDist = dist(e.touches[0], e.touches[1]);
            pinch.startMin = view.minX ?? 0;
            pinch.startMax = view.maxX ?? 0;

            const rect = canvas.getBoundingClientRect();
            const padLeft = chartMeta.padLeft;
            const plotW = chartMeta.rect.width - chartMeta.padLeft - chartMeta.padRight;

            let mx = midX(e.touches[0], e.touches[1]) - rect.left;
            mx = clamp(mx, padLeft, padLeft + plotW);
            pinch.startCenter =
              chartMeta.minX + ((mx - padLeft) / plotW) * (chartMeta.maxX - chartMeta.minX);
          }
        },
        { passive: false },
      );

      canvas.addEventListener(
        'touchmove',
        (e) => {
          if (!chartMeta.rect || !chartMeta.points.length) return;

          if (e.touches.length === 1 && !pinch.active) {
            e.preventDefault();
            handlePos(e.touches[0].clientX);
            return;
          }

          if (e.touches.length === 2) {
            e.preventDefault();

            const dNow = dist(e.touches[0], e.touches[1]);
            const scale = pinch.startDist / Math.max(10, dNow);
            const baseWin = pinch.startMax - pinch.startMin;

            let newWin = baseWin * scale;
            const minWin = 7 * 86400 * 1000;
            newWin = Math.max(minWin, newWin);

            const center = pinch.startCenter || (pinch.startMin + pinch.startMax) / 2;
            let newMin = center - newWin / 2;
            let newMax = center + newWin / 2;

            const allMin = chartMeta.allMinX,
              allMax = chartMeta.allMaxX;
            if (newMin < allMin) {
              newMax += allMin - newMin;
              newMin = allMin;
            }
            if (newMax > allMax) {
              newMin -= newMax - allMax;
              newMax = allMax;
            }
            newMin = Math.max(allMin, newMin);
            newMax = Math.min(allMax, newMax);

            view.minX = newMin;
            view.maxX = newMax;
            view.activeRange = 'custom';
            setActiveRangeUI('');

            drawChart(seriesRef.current, seriesRef.trades);
            handlePos(midX(e.touches[0], e.touches[1]));
          }
        },
        { passive: false },
      );

      canvas.addEventListener(
        'touchend',
        (e) => {
          if (e.touches.length === 0) {
            pinch.active = false;
            hide();
            unlockScroll();
          } else if (e.touches.length === 1) {
            pinch.active = false;
            handlePos(e.touches[0].clientX);
          }
        },
        { passive: true },
      );

      canvas.addEventListener(
        'touchcancel',
        () => {
          pinch.active = false;
          hide();
          unlockScroll();
        },
        { passive: true },
      );

      return { hide };
    }

    // =========================
    // 7) MAIN
    // =========================
    async function main() {
      const tradesRaw = await loadTrades();
      if (!tradesRaw) return;

      // normalize trades
      let trades = tradesRaw
        .map((t: any) => ({
          date: t.date,
          dateNorm: normalizeMiddayUTC(t.date),
          btc: Number(t.btc),
          eur: Number(t.eur),
        }))
        .filter(
          (t: any) =>
            isFinite(t.btc) &&
            isFinite(t.eur) &&
            t.btc > 0 &&
            t.eur > 0 &&
            !isNaN(t.dateNorm.getTime()),
        );

      if (!trades.length) {
        document.getElementById('status')!.innerHTML =
          '<div class="statusChip">Keine Trades in JSON gefunden (Datum/Format prüfen)</div>';
        return;
      }

      trades.sort((a: any, b: any) => a.dateNorm - b.dateNorm);

      const totalInvested = trades.reduce((s: number, t: any) => s + t.eur, 0);
      const totalBtc = trades.reduce((s: number, t: any) => s + t.btc, 0);
      const avgEntryPrice = totalInvested / totalBtc;
      const firstTradeMs = normalizeMiddayUTC(trades[0].dateNorm).getTime();

      // Build trades table
      const body = document.getElementById('tradesBody');
      body!.innerHTML = '';
      for (let i = 0; i < trades.length; i++) {
        const t = trades[i];
        const pricePerBtc = t.eur / t.btc;
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td>' +
          fmtDate(t.date) +
          '</td>' +
          '<td>' +
          fmtBtc(t.btc) +
          '</td>' +
          '<td>' +
          fmtEur(t.eur) +
          '</td>' +
          '<td>' +
          fmtEur(pricePerBtc) +
          ' / BTC</td>' +
          '<td><span class="pill">' +
          (i === 0 ? 'Erster Kauf' : 'DCA #' + (i + 1)) +
          '</span></td>';
        body!.appendChild(tr);
      }

      // Static snapshot parts
      document.getElementById('totalBtc')!.textContent = fmtBtc(totalBtc);
      document.getElementById('totalInvested')!.textContent = fmtEur(totalInvested);
      document.getElementById('avgPrice')!.textContent = fmtEur(avgEntryPrice) + ' / BTC';

      // FIFO tax-free (simple: amount held >= 366 days; no sells modeled)
      function calcTaxFree(nowDate: Date, price: number) {
        const cutoff = new Date(nowDate);
        cutoff.setDate(cutoff.getDate() - 366);
        let tfBtc = 0;
        let nextUnlock = null;

        for (const t of trades) {
          if (t.dateNorm <= cutoff) tfBtc += t.btc;
          else {
            const unlock = new Date(t.dateNorm);
            unlock.setDate(unlock.getDate() + 366);
            if (!nextUnlock || unlock < nextUnlock) nextUnlock = unlock;
          }
        }

        tfBtc = Math.max(0, Math.min(totalBtc, tfBtc));
        return { tfBtc, tfValue: tfBtc * price, nextUnlock };
      }

      // IMPORTANT FIX: history must start at first trade date (also in manual mode)
      function filterHistoryToFirstTrade(hist: { t: number; p: number }[]) {
        if (!hist || !hist.length) return [];
        const startSec = Math.floor(normalizeMiddayUTC(new Date(firstTradeMs)).getTime() / 1000);
        const endSec = Math.floor(normalizeMiddayUTC(new Date(Date.now())).getTime() / 1000);
        return hist.filter(
          (pt) =>
            isFinite(pt.t) && isFinite(pt.p) && pt.p > 0 && pt.t >= startSec && pt.t <= endSec,
        );
      }

      // Build portfolio series: cumulative BTC & invested at each history point
      function buildPortfolioSeries(histSec: { t: number; p: number }[], spotPrice: number) {
        histSec.sort((a, b) => a.t - b.t);

        const tradeTimes = trades.map((t: any) => t.dateNorm.getTime());
        let ti = 0;
        let cumBtc = 0;
        let cumInv = 0;

        const series = [];
        for (const pt of histSec) {
          const tMs = pt.t * 1000;
          const price = pt.p;

          while (ti < trades.length && tradeTimes[ti] <= tMs) {
            cumBtc += trades[ti].btc;
            cumInv += trades[ti].eur;
            ti++;
          }

          series.push({ tMs, value: cumBtc * price, invested: cumInv });
        }

        // add "today" point with spot price
        const nowMs = normalizeMiddayUTC(new Date(Date.now())).getTime();
        const lastMs = series.length ? series[series.length - 1].tMs : 0;
        if (spotPrice && isFinite(spotPrice) && nowMs > lastMs + 12 * 3600 * 1000) {
          while (ti < trades.length && tradeTimes[ti] <= nowMs) {
            cumBtc += trades[ti].btc;
            cumInv += trades[ti].eur;
            ti++;
          }
          series.push({ tMs: nowMs, value: cumBtc * spotPrice, invested: cumInv });
        }

        return series;
      }

      // Range buttons
      const seriesRef: {
        current: { tMs: number; value: number; invested: number }[];
        trades: any;
      } = { current: [], trades };
      const hover = setupHoverAndZoom(seriesRef);

      function applyRange(rangeVal: string) {
        if (!seriesRef.current.length) return;

        const allMin = chartMeta.allMinX,
          allMax = chartMeta.allMaxX;
        if (rangeVal === 'all' || rangeVal === 'reset') {
          view.minX = null;
          view.maxX = null;
          view.activeRange = 'all';
          setActiveRangeUI('all');
          drawChart(seriesRef.current, trades);
          return;
        }

        const days = Number(rangeVal);
        if (!isFinite(days) || days <= 0) return;

        const winMs = days * 86400 * 1000;
        view.minX = Math.max(allMin, allMax - winMs);
        view.maxX = allMax;
        view.activeRange = rangeVal;

        setActiveRangeUI(rangeVal);
        drawChart(seriesRef.current, trades);
      }

      document.getElementById('rangeControls')!.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement).closest('.rbtn') as HTMLElement;
        if (!btn) return;
        if (btn.dataset['range'] === 'reset') {
          applyRange('all');
          return;
        }
        applyRange(btn.dataset['range']!);
      });

      // Render
      let lastKnownPrice: number | null = null;

      function renderWithPrice(
        price: number,
        sourceText: string,
        hintText: string,
        tagText: string,
        histSec: { t: number; p: number }[],
      ) {
        const portfolioValue = price * totalBtc;
        const pl = portfolioValue - totalInvested;
        const plPercent = (pl / totalInvested) * 100;

        document.getElementById('currentPrice')!.textContent = fmtEur(price) + ' / BTC';
        document.getElementById('portfolioValueBig')!.textContent = fmtEur(portfolioValue);

        const plValueEl = document.getElementById('plValue')!;
        const plPercentEl = document.getElementById('plPercent')!;
        plValueEl.textContent = fmtEur(pl);
        plPercentEl.textContent = (pl >= 0 ? '+' : '') + plPercent.toFixed(2) + ' %';
        plValueEl.className = pl >= 0 ? 'pl-positive' : 'pl-negative';
        plPercentEl.className = pl >= 0 ? 'pl-positive' : 'pl-negative';

        document.getElementById('priceSource')!.textContent = sourceText;
        document.getElementById('priceHint')!.textContent = hintText;

        // tax-free
        const tf = calcTaxFree(new Date(), price);
        const tfPct = totalBtc > 0 ? (tf.tfBtc / totalBtc) * 100 : 0;
        document.getElementById('taxFreeBtc')!.textContent =
          fmtBtc(tf.tfBtc) + ' (' + tfPct.toFixed(1) + '%)';
        document.getElementById('taxFreeValue')!.textContent = fmtEur(tf.tfValue);
        let tfHint =
          'Haltedauer ≥ 366 Tage (aus Käufen). Ohne Verkäufe – FIFO wird relevant, wenn du verkaufst.';
        if (tf.nextUnlock) tfHint += ' Nächster „Unlock“: ' + fmtDate(tf.nextUnlock) + '.';
        document.getElementById('taxFreeHint')!.textContent = tfHint;

        // chart
        const filtered = filterHistoryToFirstTrade(histSec || []);
        if (filtered.length >= 2) {
          const series = buildPortfolioSeries(filtered, price);
          seriesRef.current = series;

          if (view.activeRange === 'all') {
            view.minX = null;
            view.maxX = null;
            setActiveRangeUI('all');
          }

          drawChart(series, trades);

          if (view.activeRange && view.activeRange !== 'all' && view.activeRange !== 'custom') {
            applyRange(view.activeRange);
          }
        } else {
          seriesRef.current = [];
          drawChart([], trades);
        }

        const base = new Intl.DateTimeFormat('de-DE', {
          dateStyle: 'short',
          timeStyle: 'medium',
        }).format(new Date());
        document.getElementById('lastUpdated')!.textContent = tagText
          ? base + ' – ' + tagText
          : 'Zuletzt aktualisiert: ' + base;
      }

      async function updateDashboard() {
        const priceSourceEl = document.getElementById('priceSource')!;
        const priceHintEl = document.getElementById('priceHint')!;
        const manualHintEl = document.getElementById('manualHint')!;

        priceSourceEl.textContent = 'Kurs wird geladen…';
        priceHintEl.textContent = 'Verbinde mit Kurs-APIs…';
        document.getElementById('currentPrice')!.textContent = '…';
        manualHintEl.classList.remove('manual-hint-error');
        manualHintEl.textContent = 'Wird nur genutzt, wenn du ihn setzt.';

        try {
          const price = await fetchCurrentPriceEUR();
          lastKnownPrice = price;

          const hist = await getHistoricalDailyPricesEUR(new Date(firstTradeMs), new Date());
          renderWithPrice(
            price,
            'Live BTC/EUR (Spot) + Historie',
            'Chart startet ab deinem ersten Kaufdatum.',
            'Live + History',
            hist,
          );
        } catch (err) {
          console.error('API-Fehler:', err);

          // Try cache fallback for history
          let hist = [];
          try {
            const c = readHistoryCache();
            if (c && Array.isArray(c.points)) {
              hist = c.points
                .map((r: [number, number]) => ({ t: Number(r[0]), p: Number(r[1]) }))
                .filter((pt: { t: number; p: number }) => isFinite(pt.t) && isFinite(pt.p));
            }
          } catch (_) {}

          if (lastKnownPrice !== null) {
            renderWithPrice(
              lastKnownPrice,
              'APIs aktuell nicht erreichbar – letzter Kurs',
              'Chart nutzt Cache-Historie (ab erstem Kaufdatum gefiltert).',
              'fallback',
              hist,
            );
          } else {
            document.getElementById('currentPrice')!.textContent = 'Kein Kurs verfügbar';
            document.getElementById('portfolioValueBig')!.textContent = '–';
            document.getElementById('plValue')!.textContent = '–';
            document.getElementById('plPercent')!.textContent = '–';
            priceSourceEl.textContent = 'Keine Kursdaten';
            priceHintEl.textContent = 'APIs nicht erreichbar. Bitte Kurs oben manuell eingeben.';

            drawChart([], trades);

            manualHintEl.classList.add('manual-hint-error');
            manualHintEl.textContent =
              'APIs sind down. Gib oben einen Kurs in EUR/BTC ein und klicke auf „Setzen“.';
          }
        }
      }

      function applyManualPrice() {
        const input = document.getElementById('manualPrice')! as HTMLInputElement;
        const manualHintEl = document.getElementById('manualHint')!;
        const value = parseFloat(String(input.value).replace(',', '.'));

        if (!isFinite(value) || value <= 0) {
          manualHintEl.classList.add('manual-hint-error');
          manualHintEl.textContent = 'Bitte einen gültigen Kurs in EUR/BTC eingeben.';
          return;
        }

        lastKnownPrice = value;
        manualHintEl.classList.remove('manual-hint-error');
        manualHintEl.textContent = 'Manueller Kurs ist aktiv.';

        // Even in manual mode, history is filtered to first trade date.
        let hist = [];
        try {
          const c = readHistoryCache();
          if (c && Array.isArray(c.points)) {
            hist = c.points
              .map((r: [number, number]) => ({ t: Number(r[0]), p: Number(r[1]) }))
              .filter((pt: { t: number; p: number }) => isFinite(pt.t) && isFinite(pt.p));
          }
        } catch (_) {}

        renderWithPrice(
          value,
          'Manuell gesetzter Kurs',
          'Chart startet ab deinem ersten Kaufdatum.',
          'manuell',
          hist,
        );
      }

      // expose API
      (window as any).refreshBitcoinDashboard = updateDashboard;

      // Events
      document.getElementById('refreshButton')!.addEventListener('click', updateDashboard);
      document.getElementById('applyManual')!.addEventListener('click', applyManualPrice);

      window.addEventListener('resize', () => {
        if (seriesRef.current.length) drawChart(seriesRef.current, trades);
        hover.hide();
      });

      // Init
      updateDashboard();
      setInterval(updateDashboard, 5 * 60 * 1000);
    }

    main();
  }
}
