import os, re

DIR = os.path.dirname(os.path.abspath(__file__))
fp = os.path.join(DIR, "AnalysisTableEditorView.vue")

with open(fp, "r", encoding="utf-8") as f:
    content = f.read()

# Find chartPreviewOption computed and replace it
old_start = content.find("const chartPreviewOption = computed")
# Find the end: the closing "})" of the computed
end_marker = content.find("const configTab = ref", old_start)
if end_marker < 0:
    end_marker = content.find("const labelPosition = ref", old_start)

old_block = content[old_start:end_marker]

# Build the new chartPreviewOption
new_block = '''const chartPreviewOption = computed(() => {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return {};
  const cfg = (currentStep.value.config as any) || {};
  const xField = cfg.xField || '';
  const yFields: Array<{ field: string; aggregation: string; color?: string; unit?: string; unitSuffix?: string; decimalPlaces?: number }> = (cfg.yFields || []) as any[];
  const sortOrder = cfg.sortOrder || 'none';
  const chartType = cfg.chartType || 'bar';
  const title = cfg.title || '';
  const rows = chartDataRows.value;

  if (!xField || yFields.length === 0 || rows.length === 0) return {};

  // Helper: aggregate values
  function aggregate(values: number[], method: string): number {
    if (values.length === 0) return 0;
    switch (method) {
      case 'SUM': return values.reduce((a, b) => a + b, 0);
      case 'AVG': return values.reduce((a, b) => a + b, 0) / values.length;
      case 'MAX': return Math.max(...values);
      case 'MIN': return Math.min(...values);
      case 'COUNT': return values.length;
      default: return values.reduce((a, b) => a + b, 0);
    }
  }

  // Format value with unit
  function fmtVal(val: number, yf: any): string {
    const dps = yf.decimalPlaces ?? 2;
    const unit = yf.unit;
    const suffix = yf.unitSuffix || '';
    let v = val;
    if (unit === 'wan' || unit === '\u4e07') v = val / 10000;
    else if (unit === 'yi' || unit === '\u4ebf') v = val / 100000000;
    else if (unit === 'qian' || unit === '\u5343') v = val / 1000;
    else if (unit === '%') v = val * 100;
    return v.toFixed(dps) + (suffix || (unit && unit !== 'custom' ? unit : ''));
  }

  // Group and aggregate rows
  const groups = new Map<string, Record<string, number[]>>();
  for (const r of rows) {
    const xVal = String(r[xField] ?? '');
    if (!groups.has(xVal)) groups.set(xVal, {});
    const entry = groups.get(xVal)!;
    for (const yf of yFields) {
      if (!entry[yf.field]) entry[yf.field] = [];
      entry[yf.field].push(Number(r[yf.field]) || 0);
    }
  }

  const aggData = Array.from(groups.entries()).map(([xVal, vals]) => {
    const item: any = { _x: xVal };
    for (const yf of yFields) {
      item[yf.field] = aggregate(vals[yf.field] || [], yf.aggregation || 'SUM');
    }
    return item;
  });

  // Apply sorting
  if (sortOrder !== 'none' && yFields.length > 0) {
    const firstY = yFields[0].field;
    aggData.sort((a: any, b: any) => sortOrder === 'asc' ? a[firstY] - b[firstY] : b[firstY] - a[firstY]);
  }

  const categories = aggData.map((d: any) => d._x);
  const showLabel = cfg.showLabel || false;
  const labelPos = cfg.labelPosition || 'top';
  const lineSmooth = cfg.lineSmooth !== false;

  // ===== GAUGE / GAUGEFULL =====
  if (chartType === 'gauge' || chartType === 'gaugeFull') {
    const gVal = Number(aggData[0]?.[yFields[0].field]) || 0;
    const gName = aggData[0]?._x || yFields[0].field;
    return {
      series: [{
        type: 'gauge',
        center: ['50%', '55%'],
        radius: '85%',
        startAngle: 210,
        endAngle: -30,
        min: 0,
        max: Math.max(gVal * 1.5, 100),
        progress: { show: chartType === 'gauge', width: 12, roundCap: true, itemStyle: { color: yFields[0].color || '#1677ff' } },
        axisLine: { lineStyle: { width: 12, color: [[1, '#f0f0f0']] } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        pointer: { show: chartType === 'gaugeFull', length: '60%', width: 4 },
        detail: { valueAnimation: true, fontSize: 28, offsetCenter: [0, '40%'], formatter: (v: number) => fmtVal(v, yFields[0]) },
        title: { show: true, offsetCenter: [0, '70%'], fontSize: 14 },
        data: [{ value: gVal, name: title || gName }],
      }],
    };
  }

  // ===== METRIC CARD =====
  if (chartType === 'metricCard') {
    const mVal = Number(aggData[0]?.[yFields[0].field]) || 0;
    return { _type: 'metricCard', value: fmtVal(mVal, yFields[0]), title: title || yFields[0].field };
  }

  // ===== TABLE =====
  if (chartType === 'table') {
    const cols = [xField, ...yFields.map((yf: any) => yf.field)];
    return { _type: 'table', columns: cols, rows: aggData };
  }

  // ===== PIE =====
  if (chartType === 'pie') {
    return {
      title: { text: title, left: 'center', textStyle: { fontSize: 13 } },
      tooltip: { trigger: 'item' as const },
      legend: { bottom: 0, textStyle: { fontSize: 11 } },
      series: [{
        type: 'pie' as const,
        radius: ['35%', '60%'],
        data: aggData.map((d: any) => ({ name: d._x, value: Number(d[yFields[0].field]) || 0 })),
        label: { show: showLabel, fontSize: 10 },
      }],
    };
  }

  // ===== HORIZONTAL BAR =====
  if (chartType === 'horizontalBar') {
    const isHBar = true;
    const seriesArr = yFields.map((yf, idx) => ({
      name: yf.field + '(' + yf.aggregation + ')',
      type: 'bar' as const,
      data: aggData.map((d: any) => Number(d[yf.field]) || 0),
      barMaxWidth: 30,
      label: { show: showLabel, position: 'right' as const, fontSize: 10, formatter: (p: any) => fmtVal(p.value, yf) },
      itemStyle: yf.color ? { color: yf.color } : undefined,
    }));
    return {
      title: { text: title, left: 'center', textStyle: { fontSize: 13 } },
      tooltip: { trigger: 'axis' as const },
      legend: { bottom: 0, textStyle: { fontSize: 11 } },
      grid: { left: 80, right: 60, top: 40, bottom: 40 },
      xAxis: { type: 'value' as const, axisLabel: { fontSize: 10 } },
      yAxis: { type: 'category' as const, data: categories, axisLabel: { fontSize: 10 } },
      series: seriesArr,
    };
  }

  // ===== COMBO =====
  if (chartType === 'combo') {
    const seriesArr = yFields.map((yf, idx) => ({
      name: yf.field + '(' + yf.aggregation + ')',
      type: (idx === 0 ? 'bar' : 'line') as 'bar' | 'line',
      data: aggData.map((d: any) => Number(d[yf.field]) || 0),
      barMaxWidth: 30,
      smooth: idx > 0 ? lineSmooth : undefined,
      label: { show: showLabel, position: labelPos as any, fontSize: 10, formatter: (p: any) => fmtVal(p.value, yf) },
      itemStyle: yf.color ? { color: yf.color } : undefined,
    }));
    return {
      title: { text: title, left: 'center', textStyle: { fontSize: 13 } },
      tooltip: { trigger: 'axis' as const },
      legend: { bottom: 0, textStyle: { fontSize: 11 } },
      grid: { left: 60, right: 20, top: 40, bottom: 40 },
      xAxis: { type: 'category' as const, data: categories, axisLabel: { fontSize: 10, rotate: categories.length > 6 ? 30 : 0 } },
      yAxis: { type: 'value' as const, axisLabel: { fontSize: 10 } },
      series: seriesArr,
    };
  }

  // ===== BAR / LINE (default) =====
  const seriesArr = yFields.map((yf) => ({
    name: yf.field + '(' + yf.aggregation + ')',
    type: chartType as string,
    data: aggData.map((d: any) => Number(d[yf.field]) || 0),
    barMaxWidth: 30,
    smooth: chartType === 'line' ? lineSmooth : undefined,
    label: { show: showLabel, position: labelPos as any, fontSize: 10, formatter: (p: any) => fmtVal(p.value, yf) },
    itemStyle: yf.color ? { color: yf.color } : undefined,
  }));
  return {
    title: { text: title, left: 'center', textStyle: { fontSize: 13 } },
    tooltip: { trigger: 'axis' as const },
    legend: { bottom: 0, textStyle: { fontSize: 11 } },
    grid: { left: 60, right: 20, top: 40, bottom: 40 },
    xAxis: { type: 'category' as const, data: categories, axisLabel: { fontSize: 10, rotate: categories.length > 6 ? 30 : 0 } },
    yAxis: { type: 'value' as const, axisLabel: { fontSize: 10 } },
    series: seriesArr,
  };
})
'''

if old_block in content:
    content = content.replace(old_block, new_block)
    with open(fp, "w", encoding="utf-8") as f:
        f.write(content)
    print("chartPreviewOption replaced successfully")
    print(f"New block: {len(new_block)} chars")
else:
    print("ERROR: could not find old block to replace")
