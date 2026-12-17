const state = {
  service: 'all',
  from: '',
  to: '',
  search: '',
  metric: 'errorRatePct',
  daysPreset: 30,
  lastData: null,
};

const els = {
  windowBadge: document.getElementById('windowBadge'),
  dqToggleBtn: document.getElementById('dqToggleBtn'),
  dqCount: document.getElementById('dqCount'),
  dqDrawer: document.getElementById('dqDrawer'),
  dqList: document.getElementById('dqList'),
  alertsSection: document.getElementById('alertsSection'),
  serviceFilter: document.getElementById('serviceFilter'),
  fromDate: document.getElementById('fromDate'),
  toDate: document.getElementById('toDate'),
  searchInput: document.getElementById('searchInput'),
  resetBtn: document.getElementById('resetBtn'),
  kpiErrorRate: document.getElementById('kpiErrorRate'),
  kpiErrorCount: document.getElementById('kpiErrorCount'),
  kpiAvgP95: document.getElementById('kpiAvgP95'),
  kpiMaxP95: document.getElementById('kpiMaxP95'),
  kpiRequests: document.getElementById('kpiRequests'),
  kpiRecordsCount: document.getElementById('kpiRecordsCount'),
  kpiCost: document.getElementById('kpiCost'),
  kpiCostPerM: document.getElementById('kpiCostPerM'),
  trendChart: document.getElementById('trendChart'),
  chartTooltip: document.getElementById('chartTooltip'),
  chartSubtitle: document.getElementById('chartSubtitle'),
  scorecardBody: document.getElementById('scorecardBody'),
  recordsBody: document.getElementById('recordsBody'),
  logCount: document.getElementById('logCount'),
};

const fmtInt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-US'));
const fmtUsd = (n) => (n === null || n === undefined ? '—' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

async function fetchAndRender() {
  const params = new URLSearchParams();
  if (state.service && state.service !== 'all') params.set('service', state.service);
  if (state.from) params.set('from', state.from);
  if (state.to) params.set('to', state.to);
  if (state.search.trim()) params.set('search', state.search.trim());

  const res = await fetch(`/api/usage?${params.toString()}`);
  const data = await res.json();
  state.lastData = data;

  populateControls(data.meta);
  renderDataQuality(data.dataQuality);
  renderAlerts(data.alerts);
  renderKpis(data.summary, data.meta);
  renderChart(data.dailyTrend);
  renderScorecard(data.serviceBreakdown);
  renderRecords(data.records);
}

function populateControls(meta) {
  if (els.serviceFilter.options.length <= 1) {
    for (const svc of meta.availableServices) {
      const opt = document.createElement('option');
      opt.value = svc;
      opt.textContent = svc;
      els.serviceFilter.appendChild(opt);
    }
  }
  els.serviceFilter.value = state.service;

  if (!state.from && meta.minDate) {
    state.from = meta.minDate;
  }
  if (!state.to && meta.maxDate) {
    state.to = meta.maxDate;
  }
  els.fromDate.min = meta.minDate || '';
  els.fromDate.max = meta.maxDate || '';
  els.toDate.min = meta.minDate || '';
  els.toDate.max = meta.maxDate || '';
  els.fromDate.value = state.from;
  els.toDate.value = state.to;
  els.windowBadge.textContent = `${state.from} to ${state.to}`;
}

function renderDataQuality(dq) {
  const items = [];
  if (dq.exactDuplicatesRemoved.length > 0) {
    items.push(`Removed ${dq.exactDuplicatesRemoved.length} exact duplicate row(s): ${dq.exactDuplicatesRemoved.map((d) => `${d.service} on ${d.date}`).join(', ')}.`);
  }
  if (dq.conflictingDuplicates.length > 0) {
    items.push(`Resolved ${dq.conflictingDuplicates.length} conflicting duplicate(s) after normalizing service casing (${dq.conflictingDuplicates.map((d) => `${d.dropped.rawService} on ${d.date}`).join(', ')}).`);
  }
  if (dq.invalidCostRecords.length > 0) {
    items.push(`Excluded ${dq.invalidCostRecords.length} negative/invalid cost value(s) from spend totals (${dq.invalidCostRecords.map((d) => `${d.service} ${d.date}: ${d.rawValue}`).join(', ')}).`);
  }
  if (dq.nullLatencyRecords.length > 0) {
    items.push(`Excluded ${dq.nullLatencyRecords.length} null p95 latency reading(s) from averages (${dq.nullLatencyRecords.map((d) => `${d.service} ${d.date}`).join(', ')}).`);
  }
  if (dq.missingServiceDays.length > 0) {
    items.push(`Detected ${dq.missingServiceDays.length} missing service-day gap(s): ${dq.missingServiceDays.map((d) => `${d.service} on ${d.date}`).join(', ')}.`);
  }

  els.dqCount.textContent = `${items.length} issues handled`;
  els.dqList.innerHTML = items.map((text) => `<li>${escapeHtml(text)}</li>`).join('');
}

function renderAlerts(alerts) {
  if (!alerts.length) {
    els.alertsSection.innerHTML = '';
    return;
  }
  els.alertsSection.innerHTML = alerts
    .map(
      (a) => `
      <div class="alert-card">
        <div>
          <div class="alert-title">Needs Attention: ${escapeHtml(a.title)}</div>
          <div class="alert-detail">${escapeHtml(a.detail)}</div>
        </div>
        <button type="button" class="btn-alert" data-inspect="${escapeHtml(a.service)}">
          Inspect ${escapeHtml(a.service)}
        </button>
      </div>`
    )
    .join('');

  els.alertsSection.querySelectorAll('[data-inspect]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.service = btn.dataset.inspect;
      fetchAndRender();
    });
  });
}

function renderKpis(summary, meta) {
  els.kpiErrorRate.textContent = `${summary.errorRatePct.toFixed(2)}%`;
  els.kpiErrorCount.textContent = `${fmtInt(summary.totalErrors)} failed requests`;

  els.kpiAvgP95.textContent = summary.avgP95Ms !== null ? `${summary.avgP95Ms} ms` : '—';
  els.kpiMaxP95.textContent = summary.maxP95Ms !== null ? `Peak p95: ${summary.maxP95Ms} ms` : 'No latency readings';

  els.kpiRequests.textContent = fmtInt(summary.totalRequests);
  els.kpiRecordsCount.textContent = `${meta.filteredRecords} service-days in view`;

  els.kpiCost.textContent = fmtUsd(summary.totalCostUsd);
  els.kpiCostPerM.textContent = `${fmtUsd(summary.costPerMillionReqs)} per 1M requests`;
}

function renderChart(trend) {
  const svg = els.trendChart;
  const metric = state.metric;
  const labels = {
    errorRatePct: { title: 'Daily Error Rate (%)', fmt: (v) => `${v.toFixed(2)}%`, color: '#ef4444' },
    avgP95Ms: { title: 'Daily Average p95 Latency (ms)', fmt: (v) => `${v.toFixed(1)} ms`, color: '#f59e0b' },
    costUsd: { title: 'Daily Cost (USD)', fmt: (v) => fmtUsd(v), color: '#10b981' },
    requests: { title: 'Daily Requests', fmt: (v) => fmtInt(v), color: '#3b82f6' },
  };
  const cfg = labels[metric];
  els.chartSubtitle.textContent = `${cfg.title} · ${state.service === 'all' ? 'All services' : state.service}`;

  const points = trend.filter((d) => d[metric] !== null && d[metric] !== undefined);
  if (points.length === 0) {
    svg.innerHTML = `<text x="450" y="110" text-anchor="middle" fill="#8ea0ba" font-size="14">No data for current filter</text>`;
    return;
  }

  const W = 900;
  const H = 220;
  const pad = { top: 18, right: 20, bottom: 28, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const vals = points.map((p) => p[metric]);
  const minVal = 0;
  const maxVal = Math.max(...vals) * 1.12 || 1;

  const xFor = (i) => pad.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const yFor = (v) => pad.top + plotH - ((v - minVal) / (maxVal - minVal)) * plotH;

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const y = pad.top + plotH * (1 - t);
      const val = minVal + (maxVal - minVal) * t;
      const label = metric === 'requests' ? `${Math.round(val / 1000)}k` : metric === 'errorRatePct' ? `${val.toFixed(1)}%` : Math.round(val);
      return `
        <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="#243148" stroke-dasharray="3 3" />
        <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="#8ea0ba" font-size="11">${label}</text>
      `;
    })
    .join('');

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p[metric]).toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${xFor(points.length - 1).toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`;

  const xLabels = [0, Math.floor((points.length - 1) / 2), points.length - 1]
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .map((i) => `<text x="${xFor(i)}" y="${H - 6}" text-anchor="middle" fill="#8ea0ba" font-size="11">${points[i].date.slice(5)}</text>`)
    .join('');

  const dots = points
    .map(
      (p, i) =>
        `<circle class="chart-dot" cx="${xFor(i).toFixed(1)}" cy="${yFor(p[metric]).toFixed(1)}" r="4" fill="${cfg.color}" stroke="#0b1018" stroke-width="1.5" data-date="${p.date}" data-val="${escapeHtml(cfg.fmt(p[metric]))}" />`
    )
    .join('');

  svg.innerHTML = `
    ${gridLines}
    <path d="${areaPath}" fill="${cfg.color}" fill-opacity="0.12" />
    <path d="${linePath}" fill="none" stroke="${cfg.color}" stroke-width="2.5" stroke-linejoin="round" />
    ${xLabels}
    ${dots}
  `;

  svg.querySelectorAll('.chart-dot').forEach((dot) => {
    dot.addEventListener('mouseenter', (e) => {
      const rect = svg.getBoundingClientRect();
      els.chartTooltip.textContent = `${dot.dataset.date}: ${dot.dataset.val}`;
      els.chartTooltip.classList.remove('hidden');
      els.chartTooltip.style.left = `${e.clientX - rect.left + 10}px`;
      els.chartTooltip.style.top = `${e.clientY - rect.top - 28}px`;
    });
    dot.addEventListener('mouseleave', () => {
      els.chartTooltip.classList.add('hidden');
    });
  });
}

function renderScorecard(rows) {
  if (!rows.length) {
    els.scorecardBody.innerHTML = '<tr><td colspan="9" class="muted">No services match current filters.</td></tr>';
    return;
  }

  els.scorecardBody.innerHTML = rows
    .map((r) => {
      const badgeClass =
        r.status === 'critical' ? 'badge-critical' : r.status === 'warning' ? 'badge-warning' : 'badge-healthy';
      const badgeText = r.status === 'critical' ? 'Degrading' : r.status === 'warning' ? 'Watch' : 'Healthy';
      const deltaText =
        r.errorRateDeltaPct === null
          ? '—'
          : `${r.errorRateDeltaPct > 0 ? '+' : ''}${r.errorRateDeltaPct}%`;
      const deltaClass = r.errorRateDeltaPct !== null && r.errorRateDeltaPct >= 50 ? 'delta-up-bad' : 'delta-flat';

      return `
        <tr>
          <td><span class="badge ${badgeClass}">${badgeText}</span></td>
          <td><button type="button" class="service-link" data-svc="${escapeHtml(r.service)}">${escapeHtml(r.service)}</button></td>
          <td>${escapeHtml(r.region)}</td>
          <td class="num">${fmtInt(r.requests)}</td>
          <td class="num">${r.errorRatePct.toFixed(2)}%</td>
          <td class="num ${deltaClass}">${deltaText}</td>
          <td class="num">${r.avgP95Ms !== null ? `${r.avgP95Ms} ms` : '—'}</td>
          <td class="num">${r.maxP95Ms !== null ? `${r.maxP95Ms} ms` : '—'}</td>
          <td class="num">${fmtUsd(r.costUsd)}</td>
        </tr>
      `;
    })
    .join('');

  els.scorecardBody.querySelectorAll('.service-link').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.service = state.service === btn.dataset.svc ? 'all' : btn.dataset.svc;
      fetchAndRender();
    });
  });
}

function renderRecords(records) {
  els.logCount.textContent = `Showing ${records.length} daily records`;
  if (!records.length) {
    els.recordsBody.innerHTML = '<tr><td colspan="8" class="muted">No records match current filters.</td></tr>';
    return;
  }

  els.recordsBody.innerHTML = records
    .map((r) => {
      const errPct = r.requests > 0 ? ((r.errors / r.requests) * 100).toFixed(2) : '0.00';
      return `
        <tr>
          <td>${escapeHtml(r.date)}</td>
          <td>${escapeHtml(r.service)}</td>
          <td>${escapeHtml(r.region)}</td>
          <td class="num">${fmtInt(r.requests)}</td>
          <td class="num">${fmtInt(r.errors)}</td>
          <td class="num">${errPct}%</td>
          <td class="num">${r.p95_ms !== null ? r.p95_ms : '—'}</td>
          <td class="num">${r.cost_usd !== null ? fmtUsd(r.cost_usd) : '—'}</td>
        </tr>
      `;
    })
    .join('');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Event listeners
els.dqToggleBtn.addEventListener('click', () => {
  const isHidden = els.dqDrawer.classList.toggle('hidden');
  els.dqToggleBtn.setAttribute('aria-expanded', String(!isHidden));
});

els.serviceFilter.addEventListener('change', (e) => {
  state.service = e.target.value;
  fetchAndRender();
});

els.fromDate.addEventListener('change', (e) => {
  state.from = e.target.value;
  document.querySelectorAll('.btn-chip').forEach((b) => b.classList.remove('active'));
  fetchAndRender();
});

els.toDate.addEventListener('change', (e) => {
  state.to = e.target.value;
  document.querySelectorAll('.btn-chip').forEach((b) => b.classList.remove('active'));
  fetchAndRender();
});

let searchTimer = null;
els.searchInput.addEventListener('input', (e) => {
  state.search = e.target.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(fetchAndRender, 150);
});

document.querySelectorAll('.btn-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    const days = Number(btn.dataset.days);
    const maxDate = state.lastData?.meta?.maxDate;
    const minDate = state.lastData?.meta?.minDate;
    if (!maxDate) return;

    document.querySelectorAll('.btn-chip').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    if (days >= 30 && minDate) {
      state.from = minDate;
      state.to = maxDate;
    } else {
      const end = new Date(`${maxDate}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() - (days - 1));
      state.from = end.toISOString().slice(0, 10);
      state.to = maxDate;
    }
    fetchAndRender();
  });
});

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    state.metric = tab.dataset.metric;
    if (state.lastData) {
      renderChart(state.lastData.dailyTrend);
    }
  });
});

els.resetBtn.addEventListener('click', () => {
  state.service = 'all';
  state.search = '';
  els.searchInput.value = '';
  state.from = state.lastData?.meta?.minDate || '';
  state.to = state.lastData?.meta?.maxDate || '';
  document.querySelectorAll('.btn-chip').forEach((b) => b.classList.toggle('active', b.dataset.days === '30'));
  fetchAndRender();
});

fetchAndRender();
