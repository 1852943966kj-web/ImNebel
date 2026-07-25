import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as echarts from 'echarts';

function transformedRect(item) {
  const rect = item.getBoundingRect().clone();
  const transform = item.getComputedTransform();
  if (transform) rect.applyTransform(transform);
  return rect;
}

function intersect(left, right) {
  const x = Math.max(left.x, right.x);
  const y = Math.max(left.y, right.y);
  return {
    width: Math.max(0, Math.min(left.x + left.width, right.x + right.width) - x),
    height: Math.max(0, Math.min(left.y + left.height, right.y + right.height) - y),
  };
}

function unionRects(rects) {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function parseHex(color) {
  const match = String(color || '').trim().match(/^#([0-9a-f]{6})$/i);
  assert.ok(match, `contrast fixture requires an opaque hex color: ${color}`);
  return match[1].match(/.{2}/g).map((channel) => parseInt(channel, 16) / 255);
}

function contrastRatio(foreground, background) {
  const luminance = (color) => {
    const linear = parseHex(color).map((channel) => (
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    ));
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function fillColors(fill) {
  if (typeof fill === 'string') return [fill];
  return (fill?.colorStops || []).map((stop) => stop.color).filter(Boolean);
}

function overlappingLabels(labels) {
  const overlaps = [];
  for (let leftIndex = 0; leftIndex < labels.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < labels.length; rightIndex += 1) {
      const overlap = intersect(labels[leftIndex].labelRect, labels[rightIndex].labelRect);
      if (overlap.width > 0.5 && overlap.height > 0.5) {
        overlaps.push({ left: labels[leftIndex], right: labels[rightIndex], overlap });
      }
    }
  }
  return overlaps;
}

function render(option, size, expectedPlacements) {
  option.animation = false;
  const placements = new Map();
  option.series.forEach((series, seriesIndex) => {
    if (typeof series.labelLayout !== 'function') return;
    const raw = series.labelLayout;
    series.labelLayout = (params) => {
      const layout = raw(params);
      if (layout?.placement) placements.set(`${seriesIndex}:${params.dataIndex}`, layout.placement);
      return layout;
    };
  });
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, ...size });
  try {
    chart.setOption(option);
    const plot = chart.getModel().getComponent('grid', 0)?.coordinateSystem?.getRect?.();
    assert.ok(plot, 'real ECharts render must expose the plot rectangle');
    const labels = [];
    chart.getModel().getSeries().forEach((model, seriesIndex) => {
      const data = model.getData();
      for (let renderIndex = 0; renderIndex < data.count(); renderIndex += 1) {
        const dataIndex = data.getRawIndex(renderIndex);
        const host = data.getItemGraphicEl(renderIndex);
        const text = host?.getTextContent?.();
        if (!host || !text || text.ignore || !String(text.style?.text || '')) continue;
        const children = typeof text.childrenRef === 'function' ? text.childrenRef() : text._children;
        const tspans = Array.isArray(children)
          ? children.filter((item) => item?.type === 'tspan' && String(item.style?.text || ''))
          : [];
        assert.equal(tspans.length > 0, true, `${seriesIndex}:${dataIndex} must paint text spans`);
        const labelRect = unionRects(tspans.map(transformedRect));
        labels.push({
          key: `${seriesIndex}:${dataIndex}`,
          seriesIndex,
          dataIndex,
          text: tspans.map((item) => String(item.style.text)).join('\n'),
          color: tspans[0].style.fill,
          font: String(tspans[0].style.font || ''),
          stroke: tspans[0].style.stroke,
          lineWidth: Number(tspans[0].style.lineWidth || 0),
          shadowBlur: Number(tspans[0].style.shadowBlur || 0),
          labelRect,
          markRect: transformedRect(host),
          markFill: host.style?.fill,
        });
      }
    });
    const displayList = chart.getZr().storage.getDisplayList(true);
    const tooltipBackgroundRects = displayList.filter((item) => (
      item.type === 'rect' && item.style?.fill === option.tooltip.backgroundColor
    ));
    if (expectedPlacements) {
      assert.deepEqual(new Set(placements.values()), expectedPlacements, `unexpected placement coverage: ${JSON.stringify([...placements])}`);
    }
    return {
      labels,
      placements,
      plot: { x: plot.x, y: plot.y, width: plot.width, height: plot.height },
      tooltipBackgroundRects,
    };
  } finally {
    chart.dispose();
  }
}

const outdir = await mkdtemp(join(tmpdir(), 'bi-horizontal-label-'));
try {
  const chartConfigOutfile = join(outdir, 'chartConfig.mjs');
  const themeOutfile = join(outdir, 'dashboardTheme.mjs');
  await build({
    entryPoints: ['apps/shared/chartConfig.ts'],
    outfile: chartConfigOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  await build({
    entryPoints: ['packages/schemas/src/dashboard-theme.ts'],
    outfile: themeOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  const { buildAxisChartOption } = await import(pathToFileURL(chartConfigOutfile).href);
  const { resolveDashboardThemeSnapshot } = await import(pathToFileURL(themeOutfile).href);

  const size = { width: 400, height: 240 };
  const suffix = '超长标签安全区完整核心数据内容';
  const expectedTexts = [`12.00${suffix}`, `98.00${suffix}`, `50.00${suffix}`];
  const themeEvidence = [];
  for (const themeId of ['clean-light', 'default-dark']) {
    const tokens = resolveDashboardThemeSnapshot({ themeId });
    const option = buildAxisChartOption({
      config: {
        chartType: 'horizontalBar',
        xField: ['category'],
        yFields: [{ field: 'value', decimalPlaces: 2, unitSuffix: suffix }],
        labelPosition: 'auto',
      },
      rows: [
        { category: '短条', value: 12 },
        { category: '长条', value: 98 },
        { category: '安全区', value: 50 },
      ],
      renderTokens: tokens,
      size,
    });
    const evidence = render(option, size, new Set(['outside-end', 'inside-end', 'safe-band']));
    assert.equal(option.tooltip.backgroundColor, tokens.tooltip.background, `${themeId} tooltip background must remain themed`);
    assert.equal(evidence.tooltipBackgroundRects.length, 0, `${themeId} normal labels must not paint tooltip-colored rectangles`);
    assert.equal(evidence.labels.length, expectedTexts.length, `${themeId} must paint every datum label once`);
    for (const label of evidence.labels) {
      const placement = evidence.placements.get(label.key);
      const expected = expectedTexts[label.dataIndex];
      assert.equal(label.text.replaceAll('\n', ''), expected, `${themeId} must retain the complete formatted value`);
      assert.match(label.font, /SimSun|Songti SC|STSong/, `${themeId} label must use the shared Song typeface`);
      assert.equal(label.stroke == null || label.lineWidth === 0, true, `${themeId} label must not use an outline: ${JSON.stringify({ stroke: label.stroke, lineWidth: label.lineWidth })}`);
      assert.equal(label.shadowBlur, 0, `${themeId} label must not use a text shadow`);
      assert.equal(label.labelRect.x >= -0.5 && label.labelRect.y >= -0.5, true, `${themeId} label must stay inside the component`);
      assert.equal(label.labelRect.x + label.labelRect.width <= size.width + 0.5, true, `${themeId} label must not cross the component right edge`);
      assert.equal(label.labelRect.y + label.labelRect.height <= size.height + 0.5, true, `${themeId} label must not cross the component bottom edge`);
      const overlap = intersect(label.labelRect, label.markRect);
      if (placement === 'inside-end') {
        const ratios = fillColors(label.markFill).map((color) => contrastRatio(label.color, color));
        assert.equal(Math.min(...ratios) >= 4.5, true, `${themeId} inside label contrast is insufficient: ${JSON.stringify({ label, ratios })}`);
        themeEvidence.push({ themeId, placement, contrast: Math.min(...ratios), overlapArea: overlap.width * overlap.height });
      } else {
        assert.equal(overlap.width * overlap.height <= 0.5, true, `${themeId} ${placement} must use one isolated surface host: ${JSON.stringify({ label, overlap })}`);
        const contrast = contrastRatio(label.color, tokens.surface.component);
        assert.equal(contrast >= 4.5, true, `${themeId} ${placement} surface contrast is insufficient`);
        themeEvidence.push({ themeId, placement, contrast, overlapArea: overlap.width * overlap.height });
      }
    }
    const coordinates = evidence.labels.map(({ labelRect }) => `${labelRect.x.toFixed(2)},${labelRect.y.toFixed(2)}`);
    assert.equal(new Set(coordinates).size, coordinates.length, `${themeId} must not duplicate labels at one coordinate`);
    assert.equal(option.series[0].label.backgroundColor, undefined, `${themeId} series label must remain background-free`);
  }

  const darkTokens = resolveDashboardThemeSnapshot({ themeId: 'default-dark' });
  const mixedOption = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [
        { field: 'actual', displayName: '实际', decimalPlaces: 2 },
        { field: 'target', displayName: '目标', decimalPlaces: 2 },
      ],
      labelPosition: 'auto',
    },
    rows: [
      { category: '正数', actual: 15, target: 70 },
      { category: '负数', actual: -45, target: -20 },
      { category: '零值', actual: 0, target: 5 },
    ],
    renderTokens: darkTokens,
    size: { width: 520, height: 320 },
  });
  const mixed = render(mixedOption, { width: 520, height: 320 });
  assert.equal(mixed.labels.length, 6, 'positive, negative, zero, and multi-series labels must all render');
  assert.equal(mixed.tooltipBackgroundRects.length, 0, 'multi-series labels must remain background-free');

  const compactMeasures = Array.from({ length: 5 }, (_, seriesIndex) => ({
    field: `value${seriesIndex + 1}`,
    displayName: `销售额${seriesIndex + 1}`,
    decimalPlaces: 2,
    unitSuffix: '万',
  }));
  const compactTokens = structuredClone(resolveDashboardThemeSnapshot({ themeId: 'clean-light' }));
  compactTokens.chart.label.fontSize = 12;
  const compactOption = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: compactMeasures,
      labelPosition: 'auto',
    },
    rows: Array.from({ length: 21 }, (_, dataIndex) => ({
      category: `类目-${dataIndex + 1}`,
      ...Object.fromEntries(compactMeasures.map((measure, seriesIndex) => [
        measure.field,
        70 + seriesIndex * 6 + dataIndex % 3,
      ])),
    })),
    renderTokens: compactTokens,
    size: { width: 100, height: 100 },
  });
  const compact = render(compactOption, { width: 100, height: 100 });
  assert.equal(compact.labels.length, 5, 'compact navigator window must retain every series label');
  assert.deepEqual(overlappingLabels(compact.labels), [], 'compact multi-series datum lanes must not collide');

  const normalRows = Array.from({ length: 21 }, (_, dataIndex) => ({
    category: `主产品-${dataIndex + 1}`,
    value: 80 + dataIndex,
  }));
  const normalOption = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [{ field: 'value', displayName: '花费', decimalPlaces: 2 }],
      labelPosition: 'auto',
    },
    rows: normalRows,
    renderTokens: compactTokens,
    size: { width: 720, height: 420 },
  });
  const normal = render(normalOption, { width: 720, height: 420 });
  assert.equal(normalOption.series[0].data.length, normalRows.length, 'normal-size option must retain every original category');
  assert.equal(normal.labels.length >= 8, true, `normal-size category capacity regressed to ${normal.labels.length}`);

  for (const position of ['inside', 'right', 'none']) {
    const option = buildAxisChartOption({
      config: {
        chartType: 'horizontalBar',
        xField: ['category'],
        yFields: [{ field: 'value', decimalPlaces: 2 }],
        labelPosition: position,
      },
      rows: [{ category: '显式位置', value: 68 }],
      renderTokens: darkTokens,
      size: { width: 400, height: 240 },
    });
    const evidence = render(option, { width: 400, height: 240 });
    assert.equal(evidence.labels.length, 1, `${position} must preserve the product-wide visible-label contract`);
    if (position === 'none') {
      assert.equal(option.series[0].label.position, 'auto', 'retired none must normalize to the shared auto policy');
    }
    assert.equal(evidence.tooltipBackgroundRects.length, 0, `${position} must not create label background rectangles`);
    if (position === 'inside') {
      const label = evidence.labels[0];
      const ratios = fillColors(label.markFill).map((color) => contrastRatio(label.color, color));
      assert.equal(Math.min(...ratios) >= 4.5, true, `explicit inside label contrast is insufficient: ${JSON.stringify(ratios)}`);
    }
  }

  console.log('horizontal bar evidence', JSON.stringify({
    themes: themeEvidence.map((item) => ({
      ...item,
      contrast: Number(item.contrast.toFixed(3)),
      overlapArea: Number(item.overlapArea.toFixed(3)),
    })),
    compactVisibleLabels: compact.labels.length,
    normalVisibleCategories: normal.labels.length,
    normalTotalCategories: normalRows.length,
  }));
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('horizontal bar label background and host contrast tests passed');
