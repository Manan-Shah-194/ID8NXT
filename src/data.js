import fs from 'node:fs';
import path from 'node:path';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidNumber(val) {
  return typeof val === 'number' && Number.isFinite(val);
}

/**
 * Cleans and normalizes raw service usage telemetry records.
 * Handles casing mismatches, exact and conflicting duplicates,
 * null latencies, negative costs, and missing service-day gaps.
 */
export function cleanUsageRecords(rawRecords) {
  if (!Array.isArray(rawRecords)) {
    throw new Error('Expected an array of usage records');
  }

  const dataQuality = {
    rawCount: rawRecords.length,
    cleanedCount: 0,
    exactDuplicatesRemoved: [],
    conflictingDuplicates: [],
    normalizedServices: [],
    nullLatencyRecords: [],
    invalidCostRecords: [],
    missingServiceDays: [],
  };

  const byKey = new Map();

  for (let idx = 0; idx < rawRecords.length; idx++) {
    const raw = rawRecords[idx];
    if (!raw || typeof raw !== 'object') continue;

    const date = String(raw.date ?? '').trim();
    if (!DATE_RE.test(date)) continue;

    const rawService = String(raw.service ?? '').trim();
    const service = rawService.toLowerCase();
    if (!service) continue;

    const hadNonCanonicalCasing = rawService !== service;
    if (hadNonCanonicalCasing) {
      dataQuality.normalizedServices.push({
        date,
        rawService,
        normalizedService: service,
      });
    }

    const region = String(raw.region ?? 'unknown').trim().toLowerCase();
    const requests = isValidNumber(raw.requests) && raw.requests >= 0 ? raw.requests : 0;
    const errors = isValidNumber(raw.errors) && raw.errors >= 0 ? raw.errors : 0;

    let p95_ms = null;
    if (isValidNumber(raw.p95_ms) && raw.p95_ms >= 0) {
      p95_ms = raw.p95_ms;
    } else {
      dataQuality.nullLatencyRecords.push({
        date,
        service,
        rawValue: raw.p95_ms ?? null,
      });
    }

    let cost_usd = null;
    if (isValidNumber(raw.cost_usd) && raw.cost_usd >= 0) {
      cost_usd = raw.cost_usd;
    } else {
      dataQuality.invalidCostRecords.push({
        date,
        service,
        rawValue: raw.cost_usd ?? null,
      });
    }

    const cleaned = {
      date,
      service,
      region,
      requests,
      errors,
      p95_ms,
      cost_usd,
      _canonicalRawService: !hadNonCanonicalCasing,
    };

    const key = `${date}::${service}`;
    if (!byKey.has(key)) {
      byKey.set(key, cleaned);
      continue;
    }

    const existing = byKey.get(key);
    const isExactMatch =
      existing.region === cleaned.region &&
      existing.requests === cleaned.requests &&
      existing.errors === cleaned.errors &&
      existing.p95_ms === cleaned.p95_ms &&
      existing.cost_usd === cleaned.cost_usd;

    if (isExactMatch) {
      dataQuality.exactDuplicatesRemoved.push({ date, service });
      continue;
    }

    // Conflicting duplicate for the same (date, service):
    // Prefer the record that already used canonical lowercase naming.
    if (!existing._canonicalRawService && cleaned._canonicalRawService) {
      dataQuality.conflictingDuplicates.push({
        date,
        service,
        kept: { requests: cleaned.requests, p95_ms: cleaned.p95_ms, cost_usd: cleaned.cost_usd },
        dropped: { rawService: existing._canonicalRawService ? service : rawService, requests: existing.requests, p95_ms: existing.p95_ms, cost_usd: existing.cost_usd },
      });
      byKey.set(key, cleaned);
    } else {
      dataQuality.conflictingDuplicates.push({
        date,
        service,
        kept: { requests: existing.requests, p95_ms: existing.p95_ms, cost_usd: existing.cost_usd },
        dropped: { rawService, requests: cleaned.requests, p95_ms: cleaned.p95_ms, cost_usd: cleaned.cost_usd },
      });
    }
  }

  const records = Array.from(byKey.values())
    .map(({ _canonicalRawService, ...rest }) => rest)
    .sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));

  dataQuality.cleanedCount = records.length;

  // Detect missing service-day combinations across the observed date span
  const allDates = Array.from(new Set(records.map((r) => r.date))).sort();
  const allServices = Array.from(new Set(records.map((r) => r.service))).sort();
  const presentKeys = new Set(records.map((r) => `${r.date}::${r.service}`));

  for (const svc of allServices) {
    for (const d of allDates) {
      if (!presentKeys.has(`${d}::${svc}`)) {
        dataQuality.missingServiceDays.push({ date: d, service: svc });
      }
    }
  }

  return { records, dataQuality };
}

/**
 * Loads and cleans service-usage.json from disk.
 */
export function loadUsageDataset(filePath = path.resolve(process.cwd(), 'service-usage.json')) {
  const rawText = fs.readFileSync(filePath, 'utf-8');
  const rawJson = JSON.parse(rawText);
  return cleanUsageRecords(rawJson);
}

function summarizeGroup(rows) {
  let totalRequests = 0;
  let totalErrors = 0;
  let latencySum = 0;
  let latencyCount = 0;
  let maxP95Ms = null;
  let totalCostUsd = 0;
  let costCount = 0;

  for (const r of rows) {
    totalRequests += r.requests;
    totalErrors += r.errors;
    if (r.p95_ms !== null) {
      latencySum += r.p95_ms;
      latencyCount += 1;
      if (maxP95Ms === null || r.p95_ms > maxP95Ms) {
        maxP95Ms = r.p95_ms;
      }
    }
    if (r.cost_usd !== null) {
      totalCostUsd += r.cost_usd;
      costCount += 1;
    }
  }

  const errorRatePct = totalRequests > 0 ? (totalErrors / totalRequests) * 100 : 0;
  const avgP95Ms = latencyCount > 0 ? latencySum / latencyCount : null;
  const costPerMillionReqs = totalRequests > 0 ? (totalCostUsd / totalRequests) * 1_000_000 : 0;

  return {
    totalRequests,
    totalErrors,
    errorRatePct: Number(errorRatePct.toFixed(3)),
    avgP95Ms: avgP95Ms !== null ? Number(avgP95Ms.toFixed(1)) : null,
    maxP95Ms,
    totalCostUsd: Number(totalCostUsd.toFixed(2)),
    costPerMillionReqs: Number(costPerMillionReqs.toFixed(2)),
    validCostDays: costCount,
    validLatencyDays: latencyCount,
  };
}

/**
 * Filters cleaned records and computes KPIs, daily trends,
 * per-service breakdown, and automated degradation alerts.
 */
export function queryUsage(dataset, filters = {}) {
  const { records, dataQuality } = dataset;
  const allServices = Array.from(new Set(records.map((r) => r.service))).sort();
  const allDates = Array.from(new Set(records.map((r) => r.date))).sort();
  const minDate = allDates[0] ?? null;
  const maxDate = allDates[allDates.length - 1] ?? null;

  const serviceFilter = filters.service && filters.service !== 'all' ? String(filters.service).trim().toLowerCase() : null;
  const fromDate = filters.from && DATE_RE.test(filters.from) ? filters.from : null;
  const toDate = filters.to && DATE_RE.test(filters.to) ? filters.to : null;
  const search = filters.search ? String(filters.search).trim().toLowerCase() : '';

  const filtered = records.filter((r) => {
    if (serviceFilter && r.service !== serviceFilter) return false;
    if (fromDate && r.date < fromDate) return false;
    if (toDate && r.date > toDate) return false;
    if (search) {
      const matches =
        r.service.includes(search) ||
        r.region.includes(search) ||
        r.date.includes(search);
      if (!matches) return false;
    }
    return true;
  });

  const summary = summarizeGroup(filtered);

  // Daily trend
  const byDate = new Map();
  for (const r of filtered) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }
  const dailyTrend = Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rows]) => {
      const s = summarizeGroup(rows);
      return {
        date,
        requests: s.totalRequests,
        errors: s.totalErrors,
        errorRatePct: s.errorRatePct,
        avgP95Ms: s.avgP95Ms,
        costUsd: s.totalCostUsd,
      };
    });

  // Per-service breakdown + degradation detection
  const byService = new Map();
  for (const r of filtered) {
    if (!byService.has(r.service)) byService.set(r.service, []);
    byService.get(r.service).push(r);
  }

  const alerts = [];
  const serviceBreakdown = Array.from(byService.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([service, rows]) => {
      const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
      const s = summarizeGroup(sorted);

      let errorRateDeltaPct = null;
      let p95DeltaPct = null;
      let status = 'healthy';
      const reasons = [];

      if (sorted.length >= 6) {
        const windowSize = Math.min(7, Math.floor(sorted.length / 2));
        const early = summarizeGroup(sorted.slice(0, windowSize));
        const recent = summarizeGroup(sorted.slice(-windowSize));

        if (early.errorRatePct > 0) {
          errorRateDeltaPct = Number(
            (((recent.errorRatePct - early.errorRatePct) / early.errorRatePct) * 100).toFixed(1)
          );
        }
        if (early.avgP95Ms && recent.avgP95Ms) {
          p95DeltaPct = Number(
            (((recent.avgP95Ms - early.avgP95Ms) / early.avgP95Ms) * 100).toFixed(1)
          );
        }

        const errSpike =
          recent.errorRatePct - early.errorRatePct >= 0.4 &&
          (errorRateDeltaPct === null || errorRateDeltaPct >= 50);
        const latSpike =
          early.avgP95Ms !== null &&
          recent.avgP95Ms !== null &&
          recent.avgP95Ms - early.avgP95Ms >= 100 &&
          p95DeltaPct >= 50;

        if (errSpike || latSpike) {
          status = 'critical';
          if (errSpike) {
            reasons.push(
              `Error rate rose from ${early.errorRatePct.toFixed(2)}% to ${recent.errorRatePct.toFixed(2)}% (last ${windowSize}d vs first ${windowSize}d)`
            );
          }
          if (latSpike) {
            reasons.push(
              `p95 latency jumped from ${early.avgP95Ms}ms to ${recent.avgP95Ms}ms (+${p95DeltaPct}%)`
            );
          }
          alerts.push({
            severity: 'critical',
            service,
            title: `${service} is degrading`,
            detail: reasons.join(' · '),
            recentErrorRatePct: recent.errorRatePct,
            recentAvgP95Ms: recent.avgP95Ms,
          });
        } else if (s.errorRatePct >= 0.8 || (s.avgP95Ms !== null && s.avgP95Ms >= 500)) {
          status = 'warning';
          if (s.errorRatePct >= 0.8) {
            reasons.push(`Elevated error rate (${s.errorRatePct.toFixed(2)}%)`);
          }
          if (s.avgP95Ms !== null && s.avgP95Ms >= 500) {
            reasons.push(`High baseline p95 (${s.avgP95Ms}ms)`);
          }
        }
      }

      return {
        service,
        region: sorted[0]?.region ?? 'unknown',
        days: sorted.length,
        requests: s.totalRequests,
        errors: s.totalErrors,
        errorRatePct: s.errorRatePct,
        avgP95Ms: s.avgP95Ms,
        maxP95Ms: s.maxP95Ms,
        costUsd: s.totalCostUsd,
        errorRateDeltaPct,
        p95DeltaPct,
        status,
        reasons,
      };
    });

  const severityRank = { critical: 0, warning: 1, healthy: 2 };
  serviceBreakdown.sort(
    (a, b) => severityRank[a.status] - severityRank[b.status] || a.service.localeCompare(b.service)
  );

  // Sort alerts: critical first, then by service
  alerts.sort((a, b) => a.service.localeCompare(b.service));

  return {
    meta: {
      availableServices: allServices,
      minDate,
      maxDate,
      totalCleanedRecords: records.length,
      filteredRecords: filtered.length,
    },
    summary,
    alerts,
    serviceBreakdown,
    dailyTrend,
    records: [...filtered].sort((a, b) => b.date.localeCompare(a.date) || a.service.localeCompare(b.service)),
    dataQuality,
  };
}
