import { Injectable } from '@nestjs/common';

export type AnalysisCacheMetricName =
  | 'warmHit'
  | 'coverageMiss'
  | 'expiredMiss'
  | 'singleColdMiss'
  | 'admittedBuild'
  | 'buildTimeout'
  | 'eviction'
  | 'singleFlightWait'
  | 'staleGenerationDiscard';

export type AnalysisCacheMetricsSnapshot = Record<
  AnalysisCacheMetricName,
  number
> & {
  entries: number;
  bytes: number;
  inflightBuilds: number;
  oldestEntryAgeMs: number;
  admissionRejections: Record<string, number>;
  buildLatencyMs: LatencySnapshot;
  queryLatencyMs: LatencySnapshot;
  generation: number;
};

export type LatencySnapshot = {
  count: number;
  p50Ms: number;
  p95Ms: number;
};

const METRIC_NAMES: AnalysisCacheMetricName[] = [
  'warmHit',
  'coverageMiss',
  'expiredMiss',
  'singleColdMiss',
  'admittedBuild',
  'buildTimeout',
  'eviction',
  'singleFlightWait',
  'staleGenerationDiscard',
];

@Injectable()
export class AnalysisCacheMetricsService {
  private readonly counters = new Map<AnalysisCacheMetricName, number>(
    METRIC_NAMES.map((name) => [name, 0]),
  );
  private state = {
    entries: 0,
    bytes: 0,
    inflightBuilds: 0,
    oldestEntryAgeMs: 0,
    generation: 0,
  };
  private readonly admissionRejections = new Map<string, number>();
  private readonly buildLatencies: number[] = [];
  private readonly queryLatencies: number[] = [];

  increment(name: AnalysisCacheMetricName, by = 1) {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  setState(state: Partial<typeof this.state>) {
    this.state = { ...this.state, ...state };
  }

  recordAdmissionRejection(reason: string, by = 1) {
    const key = String(reason || 'unknown');
    this.admissionRejections.set(
      key,
      (this.admissionRejections.get(key) ?? 0) + by,
    );
  }

  recordBuildLatency(ms: number) {
    this.pushLatency(this.buildLatencies, ms);
  }

  recordQueryLatency(ms: number) {
    this.pushLatency(this.queryLatencies, ms);
  }

  snapshot(): AnalysisCacheMetricsSnapshot {
    return {
      warmHit: this.counters.get('warmHit') ?? 0,
      coverageMiss: this.counters.get('coverageMiss') ?? 0,
      expiredMiss: this.counters.get('expiredMiss') ?? 0,
      singleColdMiss: this.counters.get('singleColdMiss') ?? 0,
      admittedBuild: this.counters.get('admittedBuild') ?? 0,
      buildTimeout: this.counters.get('buildTimeout') ?? 0,
      eviction: this.counters.get('eviction') ?? 0,
      singleFlightWait: this.counters.get('singleFlightWait') ?? 0,
      staleGenerationDiscard: this.counters.get('staleGenerationDiscard') ?? 0,
      ...this.state,
      admissionRejections: Object.fromEntries(
        [...this.admissionRejections.entries()].sort(([a], [b]) =>
          a.localeCompare(b),
        ),
      ),
      buildLatencyMs: this.summarizeLatency(this.buildLatencies),
      queryLatencyMs: this.summarizeLatency(this.queryLatencies),
    };
  }

  reset() {
    METRIC_NAMES.forEach((name) => this.counters.set(name, 0));
    this.state = {
      entries: 0,
      bytes: 0,
      inflightBuilds: 0,
      oldestEntryAgeMs: 0,
      generation: 0,
    };
    this.admissionRejections.clear();
    this.buildLatencies.splice(0, this.buildLatencies.length);
    this.queryLatencies.splice(0, this.queryLatencies.length);
  }

  private pushLatency(target: number[], ms: number) {
    if (!Number.isFinite(ms) || ms < 0) return;
    target.push(ms);
    if (target.length > 512) target.splice(0, target.length - 512);
  }

  private summarizeLatency(values: number[]): LatencySnapshot {
    if (values.length === 0) return { count: 0, p50Ms: 0, p95Ms: 0 };
    const sorted = [...values].sort((a, b) => a - b);
    return {
      count: sorted.length,
      p50Ms: this.percentile(sorted, 50),
      p95Ms: this.percentile(sorted, 95),
    };
  }

  private percentile(sortedValues: number[], percentile: number): number {
    if (sortedValues.length === 0) return 0;
    const index = Math.min(
      sortedValues.length - 1,
      Math.max(0, Math.ceil((percentile / 100) * sortedValues.length) - 1),
    );
    return sortedValues[index];
  }
}
