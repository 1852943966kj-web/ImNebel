import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createChartPointMapper } from './dashboardInteractionPointGeometry.mjs';

const apiBase = (process.env.QA_API_BASE || process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.QA_ADMIN_BASE || process.env.ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || process.env.DASHBOARD_ID || '20';
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';
const artifactDir = resolve('artifacts/chart-runtime-consistency');
const evidencePath = resolve(artifactDir, 'dashboard-interaction-real-page-qa.json');
const screenshotPath = resolve(artifactDir, 'dashboard-interaction-real-page-qa.png');

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  return { response, json: text ? JSON.parse(text) : {} };
}

async function login() {
  const { response, json } = await requestJson(`${apiBase}/api/common/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const token = json?.data?.accessToken ?? json?.accessToken;
  if (!response.ok || !token) {
    throw new Error(`login failed: ${response.status} ${JSON.stringify(json)}`);
  }
  return token;
}

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    return chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    });
  }
}

async function installToken(page, token) {
  await page.goto(`${adminBase}/login`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((value) => localStorage.setItem('accessToken', value), token);
}

async function settleTwoFrames(page) {
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
}

function compactText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function parseJsonBody(body) {
  try {
    return body ? JSON.parse(body) : null;
  } catch {
    return null;
  }
}

function summarizeRuntimePayload(parsed) {
  const interactionFilters = parsed?.interactionFilters && typeof parsed.interactionFilters === 'object'
    ? parsed.interactionFilters
    : {};
  const interactionValues = [...new Set(Object.values(interactionFilters)
    .flatMap((filters) => Array.isArray(filters) ? filters : [])
    .map((filter) => String(filter?.value ?? '').trim())
    .filter(Boolean))];
  return {
    refreshReason: parsed?.refreshReason || '',
    componentIds: Array.isArray(parsed?.componentIds) ? parsed.componentIds.map(String) : [],
    interactionTargetIds: Object.keys(interactionFilters),
    interactionValues,
    emptyInteractionFilters: Object.keys(interactionFilters).length === 0,
    hasChartSelections: Boolean(parsed?.chartSelections && Object.keys(parsed.chartSelections).length),
  };
}

function summarizeResponseComponents(json) {
  const components = json?.data?.components || json?.components || [];
  if (!Array.isArray(components)) return [];
  return components.map((component) => {
    const rows = Array.isArray(component?.rows) ? component.rows : [];
    const firstRow = rows[0] && typeof rows[0] === 'object' ? rows[0] : {};
    return {
      componentId: String(component?.id || component?.componentId || component?.componentCode || ''),
      rowCount: rows.length,
      total: component?.total ?? null,
      fields: Object.keys(firstRow).slice(0, 8),
      firstRow,
    };
  });
}

function runtimePayloadMatches(summary, { value, notValue, emptyInteractionFilters = false } = {}) {
  if (!summary || summary.refreshReason !== 'clickLinkage') return false;
  if (emptyInteractionFilters) return summary.emptyInteractionFilters === true;
  if (notValue !== undefined && notValue !== null && notValue !== '') {
    return !summary.emptyInteractionFilters && !summary.interactionValues.includes(String(notValue));
  }
  if (value === undefined || value === null || value === '') return !summary.emptyInteractionFilters;
  return summary.interactionValues.includes(String(value));
}

function responseEvidenceFrom(response) {
  const parsed = parseJsonBody(response.request().postData() || '');
  return {
    url: response.url(),
    status: response.status(),
    responseEndMs: Date.now(),
    requestStartMs: response.request().timing?.()?.startTime ?? null,
    requestSummary: summarizeRuntimePayload(parsed),
  };
}

async function waitForPreviewBusinessResponse(page, matcher, timeout = 10_000) {
  return page.waitForResponse((response) => {
    const request = response.request();
    if (request.method() !== 'POST') return false;
    if (!/\/api\/admin\/dashboards\/[^/]+\/preview(?:\?|$)/.test(response.url())) return false;
    if (response.status() >= 400) return false;
    const summary = summarizeRuntimePayload(parseJsonBody(request.postData() || ''));
    return runtimePayloadMatches(summary, matcher);
  }, { timeout }).then(responseEvidenceFrom);
}

async function waitForNodeCondition(predicate, timeout = 5_000, interval = 25) {
  const deadline = Date.now() + timeout;
  while (Date.now() <= deadline) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  return null;
}

function signatureMap(snapshot) {
  return Object.fromEntries((snapshot || []).map((item) => [item.componentId, item.signature]));
}

function pointBusinessValue(point) {
  return String(point?.category ?? point?.name ?? point?.value ?? point?.dataIndex ?? '').trim();
}

async function discoverClickablePoints(page) {
  return page.evaluate(async (pointMapperSource) => {
    const createPointMapper = (0, eval)(`(${pointMapperSource})`);
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) return { error: 'ECharts runtime module not found', points: [] };
    const { getInstanceByDom } = await import(resourceUrl);

    const optionArray = (value) => Array.isArray(value) ? value : value ? [value] : [];
    const datumValue = (datum) => {
      if (datum && typeof datum === 'object' && !Array.isArray(datum)) return datum.value;
      return datum;
    };
    const ecDataForElement = (element) => {
      const direct = {
        dataIndex: element?.dataIndex,
        seriesIndex: element?.seriesIndex,
      };
      if (Number.isFinite(Number(direct.dataIndex)) && Number.isFinite(Number(direct.seriesIndex))) return direct;
      for (const key of Object.keys(element || {})) {
        if (!key.startsWith('__ec')) continue;
        const value = element[key];
        if (!value || typeof value !== 'object') continue;
        const eventData = value.eventData && typeof value.eventData === 'object' ? value.eventData : null;
        if (eventData?.selfType === 'area') return { componentType: 'series', selfType: 'area' };
        const dataIndex = value.dataIndex ?? value.dataIndexInside ?? value.rawIndex;
        const seriesIndex = value.seriesIndex ?? value.componentIndex;
        if (Number.isFinite(Number(dataIndex)) && Number.isFinite(Number(seriesIndex))) {
          return { dataIndex, seriesIndex, componentType: 'series', selfType: eventData?.selfType };
        }
        if (eventData?.componentType === 'series' && Number.isFinite(Number(eventData.seriesIndex))) {
          return { dataIndex: eventData.dataIndex ?? null, seriesIndex: eventData.seriesIndex, componentType: 'series', selfType: eventData.selfType };
        }
      }
      return null;
    };
    const elementPointFor = (pointMapper, element) => {
      const elementType = String(element?.type || '').toLowerCase();
      if (elementType === 'text' || elementType === 'tspan' || elementType === 'richtext') return null;
      if (element?.style && Object.prototype.hasOwnProperty.call(element.style, 'text')) return null;
      const data = ecDataForElement(element);
      if (!data) return null;
      if (typeof element?.getBoundingRect !== 'function') return null;
      const sourceRect = element.getBoundingRect();
      const rect = typeof sourceRect?.clone === 'function' ? sourceRect.clone() : sourceRect;
      if (rect && element.transform && typeof rect.applyTransform === 'function') rect.applyTransform(element.transform);
      const width = Number(rect?.width || 0);
      const height = Number(rect?.height || 0);
      if (!(width > 1) || !(height > 1)) return null;
      const clientPoint = pointMapper.localToClient({
        x: Number(rect.x || 0) + width / 2,
        y: Number(rect.y || 0) + height / 2,
      });
      const { x, y } = clientPoint;
      const hostRect = pointMapper.hostRect;
      if (x < hostRect.left || x > hostRect.right || y < hostRect.top || y > hostRect.bottom) return null;
      return {
        dataIndex: Number(data.dataIndex),
        seriesIndex: Number(data.seriesIndex),
        x,
        y,
        source: 'zrender-bounds',
        elementType,
      };
    };
    const ecDataForTree = (element) => {
      let current = element || null;
      for (let depth = 0; current && depth < 8; depth += 1) {
        const data = ecDataForElement(current);
        if (data) {
          return {
            ...data,
            elementType: String(current.type || '').toLowerCase(),
          };
        }
        current = current.parent || null;
      }
      return null;
    };
    const hoverDataAt = (instance, pointMapper, x, y) => {
      const zr = instance.getZr?.();
      const localPoint = pointMapper.clientToLocal({ x, y });
      const hover = zr?.handler?.findHover?.(localPoint.x, localPoint.y, null);
      return ecDataForTree(hover?.target || hover?.topTarget);
    };
    const hitTestedPoint = (instance, pointMapper, point) => {
      const radii = [0, 2, 4, 8, 12, 16, 24, 32, 48, 64, 80, 112];
      const angles = [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4, Math.PI, 5 * Math.PI / 4, 3 * Math.PI / 2, 7 * Math.PI / 4];
      const offsets = radii.flatMap((radius) => (
        radius === 0
          ? [{ dx: 0, dy: 0 }]
          : angles.map((angle) => ({
            dx: Math.cos(angle) * radius,
            dy: Math.sin(angle) * radius,
          }))
      ));
      const hostRect = pointMapper.hostRect;
      const localOrigin = pointMapper.clientToLocal(point);
      for (const offset of offsets) {
        const { x, y } = pointMapper.localToClient({
          x: localOrigin.x + offset.dx,
          y: localOrigin.y + offset.dy,
        });
        if (x < hostRect.left || x > hostRect.right || y < hostRect.top || y > hostRect.bottom) continue;
        const data = hoverDataAt(instance, pointMapper, x, y);
        if (!data) continue;
        if (data.selfType === 'area') continue;
        if (Number(data.seriesIndex) !== Number(point.seriesIndex)) continue;
        if (data.dataIndex !== null && data.dataIndex !== undefined && Number(data.dataIndex) !== Number(point.dataIndex)) continue;
        return {
          ...point,
          x,
          y,
          source: `${point.source}:hit-tested`,
          hitElementType: data.elementType,
        };
      }
      return null;
    };

    const components = Array.from(document.querySelectorAll('[data-component-id]'));
    const candidates = [];
    for (const component of components) {
      const host = component.querySelector('.runtime-chart-echarts');
      const instance = host ? getInstanceByDom(host) : null;
      if (!instance) continue;
      const option = instance.getOption();
      const seriesItems = optionArray(option.series);
      const clickableSeries = seriesItems
        .map((series, seriesIndex) => ({ series, seriesIndex }))
        .filter(({ series }) =>
          Array.isArray(series?.data) && series.data.length >= 2 && ['bar', 'line', 'pie'].includes(series.type),
        );
      if (!clickableSeries.length) continue;
      const xAxis = optionArray(option.xAxis)[0];
      const yAxis = optionArray(option.yAxis)[0];
      const categories = Array.isArray(xAxis?.data) ? xAxis.data : Array.isArray(yAxis?.data) ? yAxis.data : [];
      const zoom = optionArray(option.dataZoom).find((item) => item?.type === 'slider');
      const hostRect = host.getBoundingClientRect();
      const pointMapper = createPointMapper(
        {
          left: hostRect.left,
          top: hostRect.top,
          right: hostRect.right,
          bottom: hostRect.bottom,
          width: hostRect.width,
          height: hostRect.height,
        },
        { width: instance.getWidth(), height: instance.getHeight() },
      );
      pointMapper.hostRect = hostRect;
      const displayList = instance.getZr?.()?.storage?.getDisplayList?.() || [];
      for (const { series, seriesIndex } of clickableSeries) {
        if (!categories.length && series.type !== 'pie') continue;
        const start = Number.isFinite(Number(zoom?.startValue)) ? Number(zoom.startValue) : 0;
        const end = Number.isFinite(Number(zoom?.endValue)) ? Number(zoom.endValue) : Math.min(categories.length - 1, start + 3);
        const indexes = [...new Set([
          start,
          Math.round((start + end) / 2),
          end,
        ])].filter((index) => index >= 0 && index < series.data.length);
        if (indexes.length < 2) {
          for (let index = 0; index < series.data.length && indexes.length < 2; index += 1) {
            if (!indexes.includes(index)) indexes.push(index);
          }
        }
        const elementPoints = displayList
          .map((element) => elementPointFor(pointMapper, element))
          .filter(Boolean)
          .filter((point) => point.seriesIndex === seriesIndex);
        const pointsFromElements = indexes
          .map((dataIndex) => elementPoints.find((point) => point.dataIndex === dataIndex))
          .filter(Boolean);
        const pointsFromPixels = indexes.flatMap((dataIndex) => {
          try {
            let pixel;
            const value = datumValue(series.data[dataIndex]);
            if (series.type === 'pie') {
              const angle = (Math.PI * 2 * (dataIndex + 0.5)) / Math.max(1, series.data.length);
              const center = Array.isArray(series.center) ? series.center : [hostRect.width / 2, hostRect.height / 2];
              const radius = Array.isArray(series.radius) ? series.radius[1] : series.radius || Math.min(hostRect.width, hostRect.height) / 3;
              const numericRadius = typeof radius === 'string' && radius.endsWith('%')
                ? Math.min(hostRect.width, hostRect.height) * Number(radius.slice(0, -1)) / 100
                : Number(radius);
              pixel = [
                Number(center[0]) + Math.cos(angle) * numericRadius * 0.7,
                Number(center[1]) + Math.sin(angle) * numericRadius * 0.7,
              ];
            } else if (series.type === 'bar' && yAxis?.type === 'category') {
              const valuePixel = instance.convertToPixel({ seriesIndex }, [value, categories[dataIndex]]);
              const zeroPixel = instance.convertToPixel({ seriesIndex }, [0, categories[dataIndex]]);
              pixel = Array.isArray(valuePixel) && Array.isArray(zeroPixel)
                ? [(Number(valuePixel[0]) + Number(zeroPixel[0])) / 2, Number(valuePixel[1])]
                : valuePixel;
            } else if (yAxis?.type === 'category') {
              pixel = instance.convertToPixel({ seriesIndex }, [value, categories[dataIndex]]);
            } else if (series.type === 'bar') {
              const valuePixel = instance.convertToPixel({ seriesIndex }, [categories[dataIndex], value]);
              const zeroPixel = instance.convertToPixel({ seriesIndex }, [categories[dataIndex], 0]);
              pixel = Array.isArray(valuePixel) && Array.isArray(zeroPixel)
                ? [Number(valuePixel[0]), (Number(valuePixel[1]) + Number(zeroPixel[1])) / 2]
                : valuePixel;
            } else {
              pixel = instance.convertToPixel({ seriesIndex }, [categories[dataIndex], value]);
            }
            if (!Array.isArray(pixel) || !Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) return [];
            const clientPoint = pointMapper.localToClient({ x: pixel[0], y: pixel[1] });
            return [{
              dataIndex,
              seriesIndex,
              value,
              category: categories[dataIndex] ?? String(dataIndex),
              x: clientPoint.x,
              y: clientPoint.y,
              source: 'convertToPixel',
            }];
          } catch {
            return [];
          }
        }).filter((point) =>
          point.x >= hostRect.left && point.x <= hostRect.right && point.y >= hostRect.top && point.y <= hostRect.bottom,
        );
        const rawPoints = series.type === 'bar'
          ? [...pointsFromElements, ...pointsFromPixels]
          : series.type === 'line'
            ? [...pointsFromPixels, ...pointsFromElements]
            : pointsFromElements.length >= 2 ? pointsFromElements : pointsFromPixels;
        const pointsByIndex = new Map();
        for (const point of rawPoints) {
          const hitPoint = hitTestedPoint(instance, pointMapper, point);
          if (!hitPoint) continue;
          if (!pointsByIndex.has(hitPoint.dataIndex)) pointsByIndex.set(hitPoint.dataIndex, hitPoint);
        }
        const hitTestedPoints = [...pointsByIndex.values()];
        const points = hitTestedPoints.length >= 2 ? hitTestedPoints : pointsFromElements;
        if (points.length >= 2) {
          candidates.push({
            componentId: component.getAttribute('data-component-id') || '',
            title: component.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) || '',
            chartType: component.querySelector('[data-chart-type]')?.getAttribute('data-chart-type') || series.type,
            seriesIndex,
            seriesType: series.type,
            hitTested: hitTestedPoints.length >= 2,
            points,
          });
        }
      }
    }
    candidates.sort((a, b) => {
      const score = (item) => {
        if (item.title.includes('店铺销售') && item.hitTested) return 0;
        if (item.title.includes('店铺销售') && item.seriesType === 'bar') return 1;
        if (item.seriesType === 'bar' && item.hitTested) return 2;
        if (item.title.includes('人员销售') && item.seriesType === 'bar') return 3;
        if (item.title.includes('店铺销售')) return 4;
        if (item.title.includes('人员销售')) return 5;
        return 6;
      };
      return score(a) - score(b);
    });
    return { points: candidates };
  }, createChartPointMapper.toString());
}

async function highlightedState(page, componentId) {
  return page.evaluate((id) => {
    const component = document.querySelector(`[data-component-id="${id}"]`);
    const overlayHighlights = Array.from(component?.querySelectorAll('[data-runtime-immediate-selection-index]') || [])
      .map((node) => ({
        seriesIndex: -1,
        dataIndex: Number(node.getAttribute('data-runtime-immediate-selection-index')),
        source: 'immediate-feedback',
      }))
      .filter((item) => Number.isInteger(item.dataIndex) && item.dataIndex >= 0);
    const chartHighlights = window.__dashboardInteractionQaChartHighlights?.(id);
    const nodes = Array.from(component?.querySelectorAll('[data-runtime-chart-option]') || []);
    const optionHighlights = chartHighlights?.length ? chartHighlights : nodes.flatMap((node) => {
      try {
        const option = JSON.parse(node.getAttribute('data-runtime-chart-option') || '{}');
        const series = Array.isArray(option.series) ? option.series : option.series ? [option.series] : [];
        return series.flatMap((serie, seriesIndex) => {
          const data = Array.isArray(serie?.data) ? serie.data : [];
          return data.flatMap((datum, dataIndex) => {
            const itemStyle = datum && typeof datum === 'object' && !Array.isArray(datum) ? datum.itemStyle : undefined;
            const selected = itemStyle?.opacity === 1 && Number(itemStyle?.borderWidth || 0) >= 2;
            return selected ? [{
              seriesIndex,
              dataIndex,
              value: datum?.value ?? datum,
              borderColor: itemStyle.borderColor || '',
            }] : [];
          });
        });
      } catch {
        return [];
      }
    });
    const seen = new Set();
    const highlights = [...overlayHighlights, ...optionHighlights].filter((item) => {
      const key = `${item.seriesIndex}:${item.dataIndex}:${item.source || 'chart'}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return {
      highlights,
      chip: document.querySelector('.preview-interaction-chip-bar')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      linked: document.querySelectorAll('.chart-component-linked').length,
      filtered: document.querySelectorAll('.chart-component-filtered').length,
      refreshing: document.querySelectorAll('.dashboard-canvas-renderer__widget--refreshing').length,
      body: document.body.innerText.replace(/\s+/g, ' ').slice(0, 800),
    };
  }, componentId);
}

async function runtimeDataSnapshot(page, componentIds = []) {
  return page.evaluate(async (ids) => {
    const wanted = new Set((ids || []).map((id) => String(id)).filter(Boolean));
    const compact = (value) => String(value || '').replace(/\s+/g, ' ').trim();
    const optionArray = (value) => Array.isArray(value) ? value : value ? [value] : [];
    const datumValue = (datum) => {
      if (datum && typeof datum === 'object' && !Array.isArray(datum)) return datum.value;
      return datum;
    };
    let getInstanceByDom = null;
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (resourceUrl) {
      try {
        ({ getInstanceByDom } = await import(resourceUrl));
      } catch {
        getInstanceByDom = null;
      }
    }
    return Array.from(document.querySelectorAll('[data-component-id]'))
      .map((component) => {
        const componentId = component.getAttribute('data-component-id') || '';
        return { component, componentId };
      })
      .filter(({ componentId }) => componentId && (!wanted.size || wanted.has(componentId)))
      .map(({ component, componentId }) => {
        const host = component.querySelector('.runtime-chart-echarts');
        const renderer = component.querySelector('[data-runtime-chart-option]');
        const instance = host && getInstanceByDom ? getInstanceByDom(host) : null;
        let option = instance?.getOption?.() || null;
        if (!option && renderer) {
          try {
            option = JSON.parse(renderer.getAttribute('data-runtime-chart-option') || '{}');
          } catch {
            option = null;
          }
        }
        const xAxis = optionArray(option?.xAxis)[0] || {};
        const yAxis = optionArray(option?.yAxis)[0] || {};
        const series = optionArray(option?.series).map((serie, seriesIndex) => {
          const data = Array.isArray(serie?.data) ? serie.data : [];
          const values = data.map(datumValue);
          const numericValues = values.map(Number).filter(Number.isFinite);
          return {
            seriesIndex,
            type: serie?.type || '',
            name: serie?.name || '',
            dataLength: data.length,
            valueSample: values.slice(0, 8),
            nameSample: data.slice(0, 8).map((datum) => (
              datum && typeof datum === 'object' && !Array.isArray(datum) ? datum.name : undefined
            )),
            numericSum: Number(numericValues.reduce((sum, value) => sum + value, 0).toFixed(4)),
          };
        });
        const signatureSource = {
          x: Array.isArray(xAxis.data) ? xAxis.data : [],
          y: Array.isArray(yAxis.data) ? yAxis.data : [],
          series: series.map((serie) => ({
            type: serie.type,
            name: serie.name,
            dataLength: serie.dataLength,
            valueSample: serie.valueSample,
            nameSample: serie.nameSample,
            numericSum: serie.numericSum,
          })),
        };
        return {
          componentId,
          title: compact(component.textContent).slice(0, 80),
          chartType: component.querySelector('[data-chart-type]')?.getAttribute('data-chart-type') || series[0]?.type || '',
          filtered: component.querySelector('.chart-component-filtered, .metric-card-adapter--filtered') !== null
            || component.classList.contains('chart-component-filtered')
            || component.classList.contains('metric-card-adapter--filtered'),
          linked: component.querySelector('.chart-component-linked') !== null || component.classList.contains('chart-component-linked'),
          refreshing: component.classList.contains('dashboard-canvas-renderer__widget--refreshing')
            || component.querySelector('.dashboard-canvas-renderer__widget--refreshing') !== null,
          hasRuntimeOption: Boolean(option),
          xCategorySample: Array.isArray(xAxis.data) ? xAxis.data.slice(0, 10) : [],
          yCategorySample: Array.isArray(yAxis.data) ? yAxis.data.slice(0, 10) : [],
          series,
          signature: JSON.stringify(signatureSource),
        };
      });
  }, componentIds);
}

async function waitForTargetDataSnapshot(page, componentIds, label) {
  const ids = [...new Set((componentIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  assert.ok(ids.length > 0, `${label} must have at least one target component id`);
  const startedAt = Date.now();
  await page.waitForFunction((targetIds) => {
    const components = Array.from(document.querySelectorAll('[data-component-id]'))
      .map((component) => ({
        component,
        componentId: component.getAttribute('data-component-id') || '',
      }))
      .filter((item) => targetIds.includes(item.componentId));
    if (components.length !== targetIds.length) return false;
    return components.every(({ component }) => {
      const refreshing = component.classList.contains('dashboard-canvas-renderer__widget--refreshing')
        || component.querySelector('.dashboard-canvas-renderer__widget--refreshing') !== null;
      if (refreshing) return false;
      return component.querySelector('[data-runtime-chart-option], .metric-card-adapter') !== null;
    });
  }, ids, { timeout: 10_000 });
  await settleTwoFrames(page);
  return {
    label,
    targetComponentIds: ids,
    targetApplyStartedMs: startedAt,
    targetApplyMs: Date.now() - startedAt,
    snapshot: await runtimeDataSnapshot(page, ids),
  };
}

async function installTimingProbe(page) {
  await page.evaluate(() => {
    window.__dashboardInteractionQaPointerAt = performance.now();
    const markPointer = () => {
      window.__dashboardInteractionQaPointerAt = performance.now();
    };
    document.addEventListener('pointerdown', markPointer, true);
    document.addEventListener('mousedown', markPointer, true);
    window.__dashboardInteractionQaState = (componentId) => {
      const component = document.querySelector(`[data-component-id="${componentId}"]`);
      const overlayHighlights = Array.from(component?.querySelectorAll('[data-runtime-immediate-selection-index]') || [])
        .map((node) => ({
          seriesIndex: -1,
          dataIndex: Number(node.getAttribute('data-runtime-immediate-selection-index')),
          source: 'immediate-feedback',
        }))
        .filter((item) => Number.isInteger(item.dataIndex) && item.dataIndex >= 0);
      const chartHighlights = window.__dashboardInteractionQaChartHighlights?.(componentId);
      if (overlayHighlights.length || chartHighlights?.length) {
        return {
          highlights: [
            ...overlayHighlights,
            ...(chartHighlights || []).map(({ seriesIndex, dataIndex }) => ({ seriesIndex, dataIndex })),
          ],
        };
      }
      const nodes = Array.from(component?.querySelectorAll('[data-runtime-chart-option]') || []);
      const highlights = nodes.flatMap((node) => {
        try {
          const option = JSON.parse(node.getAttribute('data-runtime-chart-option') || '{}');
          const series = Array.isArray(option.series) ? option.series : option.series ? [option.series] : [];
          return series.flatMap((serie, seriesIndex) => {
            const data = Array.isArray(serie?.data) ? serie.data : [];
            return data.flatMap((datum, dataIndex) => {
              const itemStyle = datum && typeof datum === 'object' && !Array.isArray(datum) ? datum.itemStyle : undefined;
              const selected = itemStyle?.opacity === 1 && Number(itemStyle?.borderWidth || 0) >= 2;
              return selected ? [{ seriesIndex, dataIndex }] : [];
            });
          });
        } catch {
          return [];
        }
      });
      return { highlights };
    };
    window.__dashboardInteractionQaWaitFor = (componentId, mode, dataIndex) => new Promise((resolve, reject) => {
      const waitStartedAt = performance.now();
      const deadline = performance.now() + 1500;
      let settled = false;
      let observer = null;
      const pass = (state) => {
        if (mode === 'any') return state.highlights.length > 0;
        if (mode === 'dataIndex') return state.highlights.some((item) => item.dataIndex === dataIndex);
        if (mode === 'clear') return state.highlights.length === 0;
        return false;
      };
      const finish = (state) => {
        if (settled) return;
        settled = true;
        observer?.disconnect();
        const matchingClicks = (window.__dashboardInteractionQaClicks || [])
          .filter((item) => item.componentId === componentId && item.at >= waitStartedAt - 1);
        const clickAt = matchingClicks.length
          ? matchingClicks[matchingClicks.length - 1].at
          : null;
        const pointerAt = window.__dashboardInteractionQaPointerAt || waitStartedAt;
        const paintedAt = performance.now();
        const observableStartAt = Number.isFinite(clickAt) ? clickAt : pointerAt;
        resolve({
          paintMs: paintedAt - pointerAt,
          clickToPaintMs: Number.isFinite(clickAt) ? paintedAt - clickAt : null,
          observablePaintMs: paintedAt - observableStartAt,
          waitStartedAt,
          pointerAt,
          clickAt,
          state,
        });
      };
      const tick = () => {
        if (settled) return;
        const state = window.__dashboardInteractionQaState(componentId);
        if (pass(state)) {
          finish(state);
          return;
        }
        if (performance.now() > deadline) {
          settled = true;
          observer?.disconnect();
          reject(new Error(`timed out waiting for ${mode}: ${JSON.stringify(state)}`));
          return;
        }
        requestAnimationFrame(tick);
      };
      const component = document.querySelector(`[data-component-id="${componentId}"]`);
      if (component && typeof MutationObserver !== 'undefined') {
        observer = new MutationObserver(() => tick());
        observer.observe(component, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-runtime-immediate-selection-index', 'style'],
        });
      }
      requestAnimationFrame(tick);
    });
  });
}

async function installClickProbe(page) {
  await page.evaluate(async () => {
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) return;
    const { getInstanceByDom } = await import(resourceUrl);
    window.__dashboardInteractionQaClicks = window.__dashboardInteractionQaClicks || [];
    window.__dashboardInteractionQaChartHighlights = (componentId) => {
      const component = document.querySelector(`[data-component-id="${componentId}"]`);
      const host = component?.querySelector('.runtime-chart-echarts');
      const instance = host ? getInstanceByDom(host) : null;
      const option = instance?.getOption?.() || {};
      const series = Array.isArray(option.series) ? option.series : option.series ? [option.series] : [];
      return series.flatMap((serie, seriesIndex) => {
        const data = Array.isArray(serie?.data) ? serie.data : [];
        return data.flatMap((datum, dataIndex) => {
          const itemStyle = datum && typeof datum === 'object' && !Array.isArray(datum) ? datum.itemStyle : undefined;
          const selected = itemStyle?.opacity === 1 && Number(itemStyle?.borderWidth || 0) >= 2;
          return selected ? [{
            seriesIndex,
            dataIndex,
            value: datum?.value ?? datum,
            borderColor: itemStyle.borderColor || '',
          }] : [];
        });
      });
    };
    for (const component of document.querySelectorAll('[data-component-id]')) {
      const host = component.querySelector('.runtime-chart-echarts');
      const instance = host ? getInstanceByDom(host) : null;
      if (!instance || instance.__dashboardInteractionQaClickProbeAttached) continue;
      const componentId = component.getAttribute('data-component-id') || '';
      instance.__dashboardInteractionQaClickProbeAttached = true;
      instance.on('click', (params) => {
        const optionArray = (value) => Array.isArray(value) ? value : value ? [value] : [];
        const option = instance.getOption?.() || {};
        const xAxes = optionArray(option.xAxis);
        const yAxes = optionArray(option.yAxis);
        const event = params?.event;
        const nativeEvent = event?.event;
        const hostRect = host.getBoundingClientRect();
        const offsetX = Number(event?.offsetX ?? event?.zrX ?? nativeEvent?.offsetX ?? nativeEvent?.layerX);
        const offsetY = Number(event?.offsetY ?? event?.zrY ?? nativeEvent?.offsetY ?? nativeEvent?.layerY);
        const clientX = Number(event?.clientX ?? nativeEvent?.clientX);
        const clientY = Number(event?.clientY ?? nativeEvent?.clientY);
        const localX = Number.isFinite(offsetX)
          ? offsetX
          : Number.isFinite(clientX) ? clientX - hostRect.left : Number.NaN;
        const localY = Number.isFinite(offsetY)
          ? offsetY
          : Number.isFinite(clientY) ? clientY - hostRect.top : Number.NaN;
        const convertProbe = (() => {
          try {
            const xCategoryIndex = xAxes.findIndex((axis) => Array.isArray(axis?.data) && axis.data.length > 0);
            const yCategoryIndex = yAxes.findIndex((axis) => Array.isArray(axis?.data) && axis.data.length > 0);
            const horizontal = yCategoryIndex >= 0;
            const axisIndex = horizontal ? yCategoryIndex : xCategoryIndex;
            if (axisIndex < 0 || !Number.isFinite(localX) || !Number.isFinite(localY)) return null;
            return {
              horizontal,
              axisIndex,
              raw: instance.convertFromPixel(
                horizontal ? { yAxisIndex: axisIndex } : { xAxisIndex: axisIndex },
                [localX, localY],
              ),
            };
          } catch (error) {
            return { error: String(error?.message || error) };
          }
        })();
        window.__dashboardInteractionQaClicks.push({
          at: performance.now(),
          componentId,
          seriesIndex: params?.seriesIndex,
          dataIndex: params?.dataIndex,
          dataIndexInside: params?.dataIndexInside,
          name: params?.name,
          value: params?.value,
          eventSnapshot: {
            offsetX: event?.offsetX,
            offsetY: event?.offsetY,
            zrX: event?.zrX,
            zrY: event?.zrY,
            clientX: event?.clientX,
            clientY: event?.clientY,
            nestedOffsetX: nativeEvent?.offsetX,
            nestedOffsetY: nativeEvent?.offsetY,
            nestedLayerX: nativeEvent?.layerX,
            nestedLayerY: nativeEvent?.layerY,
            nestedClientX: nativeEvent?.clientX,
            nestedClientY: nativeEvent?.clientY,
            localX,
            localY,
            hostRect: {
              left: hostRect.left,
              top: hostRect.top,
              width: hostRect.width,
              height: hostRect.height,
            },
          },
          convertProbe,
        });
      });
    }
  });
}

async function diagnosticSnapshot(page, componentId) {
  if (!page) return null;
  try {
    return await page.evaluate((id) => ({
      clicks: window.__dashboardInteractionQaClicks || [],
      state: window.__dashboardInteractionQaState?.(id) || null,
      highlightedOptionState: (() => {
        const component = document.querySelector(`[data-component-id="${id}"]`);
        const node = component?.querySelector('[data-runtime-chart-option]');
        if (!node) return null;
        try {
          const option = JSON.parse(node.getAttribute('data-runtime-chart-option') || '{}');
          const axisArray = (value) => Array.isArray(value) ? value : value ? [value] : [];
          const xAxis = axisArray(option.xAxis)[0];
          const yAxis = axisArray(option.yAxis)[0];
          return {
            xCategories: Array.isArray(xAxis?.data) ? xAxis.data.slice(0, 8) : [],
            yCategories: Array.isArray(yAxis?.data) ? yAxis.data.slice(0, 8) : [],
            dataZoom: axisArray(option.dataZoom).map((item) => ({
              id: item?.id,
              type: item?.type,
              orient: item?.orient,
              startValue: item?.startValue,
              endValue: item?.endValue,
            })),
          };
        } catch {
          return null;
        }
      })(),
      body: document.body.innerText.replace(/\s+/g, ' ').slice(0, 1200),
    }), componentId || '');
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

async function pointerTarget(page, point) {
  try {
    return await page.evaluate(({ x, y }) => {
      const element = document.elementFromPoint(x, y);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      const className = typeof element.className === 'string'
        ? element.className
        : String(element.getAttribute('class') || '');
      return {
        tag: element.tagName,
        className,
        id: element.id || '',
        text: element.textContent?.replace(/\s+/g, ' ').trim().slice(0, 120) || '',
        pointerEvents: getComputedStyle(element).pointerEvents,
        rect: {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        },
      };
    }, point);
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

async function clickPoint(page, componentId, point, mode, dataIndex) {
  await installClickProbe(page);
  await page.mouse.move(point.x, point.y);
  clickTargets.push({ componentId, point, target: await pointerTarget(page, point) });
  await page.evaluate(
    ({ id, expectedMode, expectedIndex }) => {
      window.__dashboardInteractionQaPendingWait = window.__dashboardInteractionQaWaitFor(id, expectedMode, expectedIndex);
      return true;
    },
    { id: componentId, expectedMode: mode, expectedIndex: dataIndex },
  );
  await page.mouse.click(point.x, point.y);
  return page.evaluate(() => window.__dashboardInteractionQaPendingWait);
}

await mkdir(artifactDir, { recursive: true });
const token = process.env.QA_AUTH_TOKEN || await login();
const browser = await launchBrowser();
const networkEvents = [];
const consoleMessages = [];
let delayedClickLinkageRequest = false;
let delayedRequestContinued = false;
let page = null;
let candidate = null;
let stateA = null;
let phaseEvidence = null;
let targetDataEvidence = null;
const bAttempts = [];
const clickTargets = [];
let discoveredCandidates = [];

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page = await context.newPage();
  page.on('console', (message) => consoleMessages.push({ type: message.type(), text: message.text() }));
  page.on('request', (request) => {
    if (/\/api\/admin\/dashboards\/[^/]+\/preview/.test(request.url())) {
      const rawBody = request.postData() || '';
      const parsed = parseJsonBody(rawBody);
      networkEvents.push({
        type: 'request',
        at: Date.now(),
        requestStartMs: Date.now(),
        method: request.method(),
        url: request.url(),
        parsedSummary: summarizeRuntimePayload(parsed),
        body: rawBody,
      });
    }
  });
  page.on('requestfailed', (request) => {
    if (/\/api\/admin\/dashboards\/[^/]+\/preview/.test(request.url())) {
      const rawBody = request.postData() || '';
      const parsed = parseJsonBody(rawBody);
      networkEvents.push({
        type: 'requestfailed',
        at: Date.now(),
        url: request.url(),
        failure: request.failure()?.errorText || '',
        parsedSummary: summarizeRuntimePayload(parsed),
      });
    }
  });
  page.on('response', async (response) => {
    if (/\/api\/admin\/dashboards\/[^/]+\/preview/.test(response.url())) {
      const rawBody = response.request().postData() || '';
      const parsed = parseJsonBody(rawBody);
      const event = {
        type: 'response',
        at: Date.now(),
        responseEndMs: Date.now(),
        url: response.url(),
        status: response.status(),
        requestSummary: summarizeRuntimePayload(parsed),
        responseComponents: [],
      };
      try {
        event.responseComponents = summarizeResponseComponents(await response.json());
      } catch {
        event.responseComponents = [];
      }
      networkEvents.push(event);
    }
  });

  await installToken(page, token);
  await page.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/preview`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
  await page.waitForSelector('[data-dashboard-canvas-renderer="true"]', { timeout: 60_000 });
  await page.waitForSelector('[data-runtime-chart-option]', { timeout: 60_000 });
  await installTimingProbe(page);
  await installClickProbe(page);

  await page.route(/\/api\/admin\/dashboards\/[^/]+\/preview$/, async (route) => {
    const request = route.request();
    const body = request.postData() || '';
    if (!delayedClickLinkageRequest && body.includes('clickLinkage')) {
      delayedClickLinkageRequest = true;
      networkEvents.push({
        type: 'delayed-first-click-linkage',
        at: Date.now(),
        url: request.url(),
        parsedSummary: summarizeRuntimePayload(parseJsonBody(body)),
      });
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    try {
      delayedRequestContinued = delayedRequestContinued || delayedClickLinkageRequest;
      await route.continue();
    } catch (error) {
      networkEvents.push({ type: 'route-continue-failed', at: Date.now(), url: request.url(), error: String(error?.message || error) });
    }
  });

  const discovered = await discoverClickablePoints(page);
  assert.equal(discovered.error, undefined, discovered.error);
  discoveredCandidates = discovered.points || [];
  candidate = discovered.points[0];
  assert.ok(candidate?.points?.length >= 2, `must discover at least two clickable chart points: ${JSON.stringify(discovered)}`);
  const [pointA, pointB] = candidate.points;
  const initialRuntimeSnapshot = await runtimeDataSnapshot(page);
  let pointAValue = pointBusinessValue(pointA);

  const paintAResult = await clickPoint(page, candidate.componentId, pointA, 'dataIndex', pointA.dataIndex);
  const delayedARequestEvidence = await waitForNodeCondition(() =>
    networkEvents.find((event) =>
      event.type === 'delayed-first-click-linkage'
        && runtimePayloadMatches(event.parsedSummary),
    ),
  5_000);
  assert.ok(
    delayedARequestEvidence,
    `QA must delay the first clickLinkage business request for A before testing latest-wins: ${JSON.stringify({ pointA, networkEvents })}`,
  );
  pointAValue = delayedARequestEvidence.parsedSummary?.interactionValues?.[0] || pointAValue;
  const paintA = paintAResult.observablePaintMs ?? paintAResult.paintMs;
  stateA = await highlightedState(page, candidate.componentId);
  assert.ok(stateA.highlights.length > 0, `click A must produce a local controlled highlight: ${JSON.stringify({ candidate, stateA })}`);

  const rediscoveredForB = await discoverClickablePoints(page);
  const candidateForB = rediscoveredForB.points
    ?.find((item) => item.componentId === candidate.componentId) || candidate;
  const bPoints = candidateForB.points.filter((point) => point.dataIndex !== pointA.dataIndex);
  let bEvidence = null;
  for (const point of bPoints) {
    let timing = null;
    let waitError = '';
    const target = await pointerTarget(page, point);
    const expectedValue = pointBusinessValue(point);
    const businessResponsePromise = waitForPreviewBusinessResponse(page, { notValue: pointAValue })
      .catch((error) => ({ error: String(error?.message || error), expectedValue, notValue: pointAValue }));
    try {
      timing = await clickPoint(page, candidate.componentId, point, 'dataIndex', point.dataIndex);
    } catch (error) {
      waitError = String(error?.message || error);
      await settleTwoFrames(page);
    }
    const businessResponse = await businessResponsePromise;
    const state = await highlightedState(page, candidate.componentId);
    const attempt = { point, target, timing, waitError, state, businessResponse };
    bAttempts.push(attempt);
    const aIndexes = stateA.highlights.map((item) => item.dataIndex).join(',');
    const nextIndexes = state.highlights.map((item) => item.dataIndex).join(',');
    if (state.highlights.length > 0 && nextIndexes !== aIndexes && !businessResponse.error) {
      bEvidence = attempt;
      break;
    }
  }
  assert.ok(bEvidence, `clicking a different visible point must replace A in one step: ${JSON.stringify({ candidate, stateA, bAttempts })}`);
  const pointBResolved = bEvidence.point;
  const paintB = bEvidence.timing?.paintMs ?? null;
  const observablePaintB = bEvidence.timing?.observablePaintMs ?? paintB;
  const stateB = bEvidence.state;
  assert.ok(stateB.highlights.length > 0, `click B must produce a local controlled highlight: ${JSON.stringify({ candidate, stateB })}`);
  assert.notDeepEqual(
    stateB.highlights.map((item) => item.dataIndex),
    stateA.highlights.map((item) => item.dataIndex),
    'clicking B must replace A in one step',
  );
  const bTargetIds = bEvidence.businessResponse?.requestSummary?.interactionTargetIds || [];
  assert.ok(
    bTargetIds.length > 0,
    `B clickLinkage response must identify target components: ${JSON.stringify({ pointBResolved, bEvidence })}`,
  );
  const bTargetData = await waitForTargetDataSnapshot(page, bTargetIds, 'B business target data applied');
  assert.ok(
    bTargetData.snapshot.some((item) => item.filtered === true),
    `B business target components must expose filtered state after response apply: ${JSON.stringify({ bTargetData, bEvidence })}`,
  );
  await page.waitForTimeout(760);
  const afterDelayedATargetData = await waitForTargetDataSnapshot(page, bTargetIds, 'after delayed A window');
  assert.deepEqual(
    signatureMap(afterDelayedATargetData.snapshot),
    signatureMap(bTargetData.snapshot),
    `delayed A response must not overwrite target business data after B has applied: ${JSON.stringify({ bTargetData, afterDelayedATargetData, networkEvents })}`,
  );

  const rediscoveredForClear = await discoverClickablePoints(page);
  const currentCandidate = rediscoveredForClear.points
    ?.find((item) => item.componentId === candidate.componentId) || candidate;
  const highlightedIndex = stateB.highlights[0]?.dataIndex;
  const clearPoint = currentCandidate.points.find((point) => point.dataIndex === highlightedIndex) || pointBResolved;
  const clearBusinessResponsePromise = waitForPreviewBusinessResponse(page, { emptyInteractionFilters: true })
    .catch((error) => ({ error: String(error?.message || error) }));
  const paintClearResult = await clickPoint(page, candidate.componentId, clearPoint, 'clear');
  const clearBusinessResponse = await clearBusinessResponsePromise;
  assert.ok(
    clearBusinessResponse && !clearBusinessResponse.error,
    `clear click must receive a successful clickLinkage business response with empty interactionFilters: ${JSON.stringify({ clearBusinessResponse, networkEvents })}`,
  );
  const paintClear = paintClearResult.observablePaintMs ?? paintClearResult.paintMs;
  const stateClear = await highlightedState(page, candidate.componentId);
  assert.deepEqual(stateClear.highlights, [], `clicking B again must clear the controlled highlight: ${JSON.stringify(stateClear)}`);
  const clearTargetIds = clearBusinessResponse.requestSummary?.componentIds?.length
    ? clearBusinessResponse.requestSummary.componentIds
    : bTargetIds;
  const clearTargetData = await waitForTargetDataSnapshot(page, clearTargetIds, 'clear business target data applied');
  assert.ok(
    clearTargetData.snapshot.every((item) => item.filtered === false && item.refreshing === false),
    `clear business response must remove filtered state and finish target refresh: ${JSON.stringify({ clearTargetData, stateClear })}`,
  );

  await page.waitForTimeout(900);
  const finalState = await highlightedState(page, candidate.componentId);
  const finalTargetData = await waitForTargetDataSnapshot(page, clearTargetIds, 'final target data after stale window');
  assert.deepEqual(finalState.highlights, [], 'late responses must not restore stale A or B highlight after clear');
  assert.deepEqual(
    signatureMap(finalTargetData.snapshot),
    signatureMap(clearTargetData.snapshot),
    `late responses must not overwrite cleared target business data: ${JSON.stringify({ clearTargetData, finalTargetData, networkEvents })}`,
  );
  assert.ok(
    finalTargetData.snapshot.every((item) => item.filtered === false && item.refreshing === false),
    `final target business data must remain clear and settled: ${JSON.stringify({ finalTargetData, finalState })}`,
  );
  const successfulAResponsesAfterB = networkEvents.filter((event) =>
    event.type === 'response'
      && event.status < 400
      && runtimePayloadMatches(event.requestSummary, { value: pointAValue })
      && Number(event.responseEndMs || 0) > Number(bEvidence.businessResponse?.responseEndMs || 0),
  );
  assert.deepEqual(
    successfulAResponsesAfterB,
    [],
    `stale A business response must not succeed after B response: ${JSON.stringify({ pointA, bEvidence, successfulAResponsesAfterB, networkEvents })}`,
  );
  assert.ok(delayedClickLinkageRequest, 'QA must delay the first clickLinkage request to exercise latest-wins behavior');
  assert.equal(delayedRequestContinued, true, 'delayed clickLinkage request must be observed by the route handler');
  targetDataEvidence = {
    initialRuntimeSnapshot,
    delayedARequestEvidence,
    bTargetData,
    afterDelayedATargetData,
    clearBusinessResponse,
    clearTargetData,
    finalTargetData,
    successfulAResponsesAfterB,
  };

  await page.screenshot({ path: screenshotPath, fullPage: true });
  const evidence = {
    ok: true,
    dashboardId,
    candidate: {
      componentId: candidate.componentId,
      title: compactText(candidate.title),
      chartType: candidate.chartType,
      pointA,
      pointB: pointBResolved,
      clearPoint,
    },
    timings: {
      selectionPaintAms: paintA,
      selectionPaintBms: observablePaintB,
      clearPaintMs: paintClear,
      selectionPaintA: paintAResult,
      selectionPaintB: bEvidence.timing,
      clearPaint: paintClearResult,
    },
    states: { stateA, stateB, stateClear, finalState },
    targetDataEvidence,
    bAttempts,
    clickTargets,
    latestWins: {
      delayedClickLinkageRequest,
      delayedRequestContinued,
      requestFailures: networkEvents.filter((event) => event.type === 'requestfailed' || event.type === 'route-continue-failed'),
      finalHighlightCount: finalState.highlights.length,
    },
    networkEvents: networkEvents.map((event) => ({ ...event, body: event.body ? event.body.slice(0, 400) : event.body })),
    consoleMessages: consoleMessages.filter((message) => message.type === 'error' || message.type === 'warning'),
    screenshot: screenshotPath,
  };
  phaseEvidence = evidence;
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  assert.ok(paintA <= 34, `A highlight must paint within two frames, got ${paintA}ms`);
  assert.ok(observablePaintB !== null && observablePaintB <= 34, `B highlight must paint within two frames, got ${observablePaintB}ms`);
  assert.ok(paintClear <= 60, `clearing highlight must paint within 60ms, got ${paintClear}ms`);
  console.log(JSON.stringify({
    ok: true,
    componentId: candidate.componentId,
    chartType: candidate.chartType,
    selectionPaintMs: { a: paintA, b: observablePaintB, clear: paintClear },
    delayedClickLinkageRequest,
    finalHighlightCount: finalState.highlights.length,
    evidencePath,
    screenshot: screenshotPath,
  }, null, 2));
} catch (error) {
  const failureEvidence = {
    ok: false,
    dashboardId,
    error: String(error?.stack || error?.message || error),
    candidate,
    discoveredCandidates,
    stateA,
    targetDataEvidence,
    bAttempts,
    clickTargets,
    phaseEvidence,
    latestWins: {
      delayedClickLinkageRequest,
      delayedRequestContinued,
    },
    diagnostic: await diagnosticSnapshot(page, candidate?.componentId),
    networkEvents: networkEvents.map((event) => ({ ...event, body: event.body ? event.body.slice(0, 400) : event.body })),
    consoleMessages: consoleMessages.filter((message) => message.type === 'error' || message.type === 'warning'),
  };
  await writeFile(evidencePath, `${JSON.stringify(failureEvidence, null, 2)}\n`, 'utf8');
  throw error;
} finally {
  await browser.close();
}
