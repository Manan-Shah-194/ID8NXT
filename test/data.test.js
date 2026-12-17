import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanUsageRecords, loadUsageDataset, queryUsage } from '../src/data.js';

test('cleanUsageRecords deduplicates, normalizes casing, and isolates invalid latency/cost', () => {
  const sample = [
    { date: '2026-10-01', service: 'auth-api', region: 'ap-south-1', requests: 1000, errors: 10, p95_ms: 100, cost_usd: 20 },
    // Exact duplicate
    { date: '2026-10-01', service: 'auth-api', region: 'ap-south-1', requests: 1000, errors: 10, p95_ms: 100, cost_usd: 20 },
    // Null latency
    { date: '2026-10-02', service: 'auth-api', region: 'ap-south-1', requests: 1000, errors: 10, p95_ms: null, cost_usd: 20 },
    // Negative cost
    { date: '2026-10-01', service: 'search', region: 'us-east-1', requests: 500, errors: 5, p95_ms: 200, cost_usd: -50 },
    // Conflicting casing duplicate
    { date: '2026-10-02', service: 'Search', region: 'us-east-1', requests: 9999, errors: 99, p95_ms: 999, cost_usd: 99 },
    { date: '2026-10-02', service: 'search', region: 'us-east-1', requests: 600, errors: 6, p95_ms: 220, cost_usd: 15 },
  ];

  const { records, dataQuality } = cleanUsageRecords(sample);

  assert.equal(records.length, 4);
  assert.equal(dataQuality.exactDuplicatesRemoved.length, 1);
  assert.equal(dataQuality.conflictingDuplicates.length, 1);
  assert.equal(dataQuality.nullLatencyRecords.length, 1);
  assert.equal(dataQuality.invalidCostRecords.length, 1);

  const authSummary = queryUsage({ records, dataQuality }, { service: 'auth-api' }).summary;
  // Latency average should be 100 (null on 10-02 excluded, not treated as 0)
  assert.equal(authSummary.avgP95Ms, 100);
  assert.equal(authSummary.totalCostUsd, 40);

  const searchSummary = queryUsage({ records, dataQuality }, { service: 'search' }).summary;
  // Negative cost on 10-01 excluded; canonical lowercase row kept on 10-02 (cost 15)
  assert.equal(searchSummary.totalCostUsd, 15);
  assert.equal(searchSummary.totalRequests, 1100);
});

test('real dataset cleaning and degradation detection flags search', () => {
  const dataset = loadUsageDataset();
  assert.equal(dataset.dataQuality.rawCount, 241);
  assert.equal(dataset.records.length, 239);
  assert.equal(dataset.dataQuality.exactDuplicatesRemoved.length, 1);
  assert.equal(dataset.dataQuality.conflictingDuplicates.length, 1);
  assert.equal(dataset.dataQuality.invalidCostRecords.length, 1);
  assert.equal(dataset.dataQuality.nullLatencyRecords.length, 2);
  assert.equal(dataset.dataQuality.missingServiceDays.length, 1);

  const result = queryUsage(dataset);
  const searchAlert = result.alerts.find((a) => a.service === 'search');
  assert.ok(searchAlert, 'Expected search to be flagged as degrading');
  assert.equal(searchAlert.severity, 'critical');
  assert.equal(result.serviceBreakdown[0].service, 'search');

  // Verify date range and search filters
  const filtered = queryUsage(dataset, { from: '2026-10-24', to: '2026-10-30', search: 'eu-west-1' });
  assert.equal(filtered.meta.filteredRecords, 7);
  assert.equal(filtered.serviceBreakdown[0].service, 'reports');
});
