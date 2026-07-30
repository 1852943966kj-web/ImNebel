import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const apiBase = (process.env.QA_API_BASE || process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.QA_ADMIN_BASE || process.env.ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || process.env.PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || process.env.DASHBOARD_ID || '20';
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';
const artifactDir = resolve('artifacts/chart-runtime-consistency');
const evidencePath = resolve(artifactDir, 'dashboard-interaction-three-surface-qa.json');
const PERSISTENT_SELECTION_PAINT_MS = 34;
const PERSISTENT_CLEAR_PAINT_MS = 60;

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

function unwrapApiData(json) {
  return json?.data ?? json;
}

function componentId(component) {
  return String(component?.id || component?.componentId || component?.componentCode || '').trim();
}

function validClickLinkageSources(components) {
  const ids = new Set((components || []).map(componentId).filter(Boolean));
  return (components || [])
    .filter((component) => {
      const id = componentId(component);
      const linkage = component?.viewConfig?.clickLinkage;
      if (!id || linkage?.enabled !== true) return false;
      const sourceField = String(linkage.sourceField || component?.viewConfig?.xField?.[0] || '').trim();
      if (!sourceField) return false;
      return (Array.isArray(linkage.targets) ? linkage.targets : []).some((target) => {
        const targetId = String(target?.componentId || target?.targetComponentId || '').trim();
        const targetField = String(target?.targetField || '').trim();
        return Boolean(targetId && targetField && ids.has(targetId));
      });
    })
    .map((component) => ({
      id: componentId(component),
      label: compactText(component?.label || component?.name || ''),
      pageId: String(component?.pageId || 'page_1'),
      chartType: String(component?.viewConfig?.chartType || ''),
    }));
}

async function fetchSurfaceLinkageSourceIds(token, surfaceName) {
  const path = surfaceName === 'portal'
    ? `/api/portal/dashboards/${dashboardId}`
    : `/api/admin/dashboards/${dashboardId}/config`;
  const { response, json } = await requestJson(`${apiBase}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(`${surfaceName} config fetch failed: ${response.status} ${JSON.stringify(json).slice(0, 500)}`);
  }
  const data = unwrapApiData(json);
  const components = Array.isArray(data?.components) ? data.components : [];
  const sources = validClickLinkageSources(components);
  const sourceIds = sources.map((source) => source.id);
  const pages = Array.isArray(data?.pages) ? data.pages : [];
  const pageNameById = new Map(pages.map((page) => [String(page?.id || ''), String(page?.name || '').trim()]));
  const pageNames = [...new Set(sources
    .map((source) => pageNameById.get(source.pageId))
    .filter(Boolean))];
  assert.ok(
    sourceIds.length > 0,
    `${surfaceName} must expose at least one clickLinkage.enabled source with a valid target`,
  );
  return {
    path,
    sourceIds,
    sources,
    pageNames,
    componentCount: components.length,
  };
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

async function installToken(page, base, token) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((value) => localStorage.setItem('accessToken', value), token);
}

async function settleTwoFrames(page) {
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
}

async function waitForRenderableCharts(page, timeout = 60_000) {
  await page.waitForFunction(() => {
    const canvases = Array.from(document.querySelectorAll('.runtime-chart-echarts canvas'));
    return canvases.some((canvas) => {
      const rect = canvas.getBoundingClientRect();
      return Number(canvas.width) > 0 && Number(canvas.height) > 0 && rect.width > 0 && rect.height > 0;
    });
  }, null, { timeout });
  await settleTwoFrames(page);
}

async function focusQaDashboardPage(page, pageName) {
  if (!pageName) return;
  const pageTab = page.locator('.page-switcher__tabs button').filter({ hasText: new RegExp(`^${pageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }).first();
  try {
    if (await pageTab.count()) {
      await pageTab.click({ force: true, timeout: 2500 });
    } else {
      await page.getByText(pageName, { exact: true }).first().click({ timeout: 2500 });
    }
    await settleTwoFrames(page);
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  } catch {
    // Some surfaces may already render the target page or may not expose page labels.
  }
}

function compactText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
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
    hasChartSelections: Boolean(parsed?.chartSelections && Object.keys(parsed.chartSelections).length),
    emptyInteractionFilters: Object.keys(interactionFilters).length === 0,
  };
}

async function installRuntimeProbe(page, linkageSourceIds) {
  await page.evaluate(async (allowedComponentIds) => {
    const allowedLinkageSourceIds = new Set((allowedComponentIds || []).map((id) => String(id)));
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) throw new Error('ECharts runtime module not found');
    const { getInstanceByDom } = await import(resourceUrl);

    const optionArray = (value) => Array.isArray(value) ? value : value ? [value] : [];
    const datumValue = (datum) => {
      if (datum && typeof datum === 'object' && !Array.isArray(datum)) return datum.value;
      return datum;
    };
    const ecDataForElement = (element) => {
      if (!element) return null;
      const directDataIndex = element.dataIndex ?? element.dataIndexInside ?? element.rawIndex;
      const directSeriesIndex = element.seriesIndex ?? element.componentIndex;
      if (Number.isFinite(Number(directSeriesIndex)) && Number.isFinite(Number(directDataIndex))) {
        return {
          seriesIndex: Number(directSeriesIndex),
          dataIndex: Number(directDataIndex),
          componentType: 'series',
          selfType: undefined,
        };
      }
      for (const key of Object.keys(element)) {
        if (!key.startsWith('__ec')) continue;
        const value = element[key];
        if (!value || typeof value !== 'object') continue;
        const eventData = value.eventData && typeof value.eventData === 'object' ? value.eventData : null;
        if (eventData?.selfType === 'area') {
          return { seriesIndex: null, dataIndex: null, componentType: 'series', selfType: 'area' };
        }
        const dataIndex = value.dataIndex ?? value.dataIndexInside ?? value.rawIndex ?? eventData?.dataIndex;
        const seriesIndex = value.seriesIndex ?? eventData?.seriesIndex;
        if (Number.isFinite(Number(seriesIndex)) && Number.isFinite(Number(dataIndex))) {
          return { seriesIndex: Number(seriesIndex), dataIndex: Number(dataIndex), componentType: 'series', selfType: eventData?.selfType };
        }
        if (eventData?.componentType === 'series' && Number.isFinite(Number(eventData.seriesIndex))) {
          return { seriesIndex: Number(eventData.seriesIndex), dataIndex: null, componentType: 'series', selfType: eventData.selfType };
        }
        if (eventData?.componentType && eventData.componentType !== 'series') {
          return { seriesIndex: null, dataIndex: null, componentType: String(eventData.componentType) };
        }
      }
      return null;
    };
    const ecDataForTree = (element) => {
      let current = element || null;
      for (let depth = 0; current && depth < 10; depth += 1) {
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
    const chartHostMetrics = (host) => {
      const rect = host.getBoundingClientRect();
      const localWidth = Number(host.clientWidth || rect.width || 1);
      const localHeight = Number(host.clientHeight || rect.height || 1);
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
        scaleX: rect.width / Math.max(1, localWidth),
        scaleY: rect.height / Math.max(1, localHeight),
      };
    };
    const clientPointForLocal = (hostRect, localX, localY) => ({
      x: hostRect.left + Number(localX) * (Number(hostRect.scaleX) || 1),
      y: hostRect.top + Number(localY) * (Number(hostRect.scaleY) || 1),
    });
    const hoverDataAt = (instance, hostRect, x, y) => {
      const localX = (x - hostRect.left) / (Number(hostRect.scaleX) || 1);
      const localY = (y - hostRect.top) / (Number(hostRect.scaleY) || 1);
      const hover = instance.getZr?.()?.handler?.findHover?.(localX, localY, null);
      const data = ecDataForTree(hover?.target || hover?.topTarget);
      if (data?.componentType !== 'series' || data.selfType === 'area') return null;
      if (!Number.isFinite(Number(data.seriesIndex)) || !Number.isFinite(Number(data.dataIndex))) return data;
      const renderIndex = Number(data.dataIndex);
      const rawIndex = rawIndexForRenderIndex(instance, Number(data.seriesIndex), renderIndex);
      return {
        ...data,
        dataIndex: rawIndex,
        renderIndex,
      };
    };
    const seriesDataFor = (instance, seriesIndex) => {
      const model = instance.getModel?.();
      const seriesModel = model?.getSeriesByIndex?.(seriesIndex) || model?.getSeries?.()?.[seriesIndex];
      return seriesModel?.getData?.() || null;
    };
    const rawIndexForRenderIndex = (instance, seriesIndex, renderIndex) => {
      const data = seriesDataFor(instance, seriesIndex);
      const rawIndex = data?.getRawIndex?.(renderIndex);
      return Number.isFinite(Number(rawIndex)) ? Number(rawIndex) : Number(renderIndex);
    };
    const elementPointFor = (instance, hostRect, element) => {
      const elementType = String(element?.type || '').toLowerCase();
      if (elementType === 'text' || elementType === 'tspan' || elementType === 'richtext') return null;
      if (element?.style && Object.prototype.hasOwnProperty.call(element.style, 'text')) return null;
      const data = ecDataForTree(element);
      if (!data || data.selfType === 'area') return null;
      if (!Number.isFinite(Number(data.seriesIndex)) || !Number.isFinite(Number(data.dataIndex))) return null;
      const renderIndex = Number(data.dataIndex);
      const rawIndex = rawIndexForRenderIndex(instance, Number(data.seriesIndex), renderIndex);
      if (typeof element?.getBoundingRect !== 'function') return null;
      const sourceRect = element.getBoundingRect();
      const rect = typeof sourceRect?.clone === 'function' ? sourceRect.clone() : sourceRect;
      const transform = element?.getComputedTransform?.() ?? element.transform;
      if (rect && transform && typeof rect.applyTransform === 'function') rect.applyTransform(transform);
      const width = Number(rect?.width || 0);
      const height = Number(rect?.height || 0);
      if (!(width > 1) || !(height > 1)) return null;
      const { x, y } = clientPointForLocal(hostRect, Number(rect.x || 0) + width / 2, Number(rect.y || 0) + height / 2);
      if (x < hostRect.left || x > hostRect.right || y < hostRect.top || y > hostRect.bottom) return null;
      return {
        x,
        y,
        dataIndex: rawIndex,
        seriesIndex: Number(data.seriesIndex),
        renderIndex,
        source: 'zrender-bounds',
        elementType,
      };
    };
    const highlightedState = (componentId) => {
      const component = document.querySelector(`[data-component-id="${componentId}"]`);
      const overlayHighlights = Array.from(component?.querySelectorAll('[data-runtime-immediate-selection-index]') || [])
        .map((node) => ({
          seriesIndex: -1,
          dataIndex: Number(node.getAttribute('data-runtime-immediate-selection-index')),
          source: 'immediate-feedback',
        }))
        .filter((item) => Number.isInteger(item.dataIndex) && item.dataIndex >= 0);
      const host = component?.querySelector('.runtime-chart-echarts');
      const instance = host ? getInstanceByDom(host) : null;
      const option = instance?.getOption?.() || {};
      const axisItems = (value) => Array.isArray(value) ? value : value ? [value] : [];
      const chartHighlights = optionArray(option.series).flatMap((serie, seriesIndex) => {
        const data = Array.isArray(serie?.data) ? serie.data : [];
        return data.flatMap((datum, dataIndex) => {
          const itemStyle = datum && typeof datum === 'object' && !Array.isArray(datum) ? datum.itemStyle : undefined;
          const selected = itemStyle?.opacity === 1 && Number(itemStyle?.borderWidth || 0) >= 2;
          return selected ? [{
            seriesIndex,
            dataIndex,
            value: datum?.value ?? datum,
            borderColor: itemStyle.borderColor || '',
            source: 'chart-option',
          }] : [];
        });
      });
      const seen = new Set();
      const highlights = [...overlayHighlights, ...chartHighlights].filter((item) => {
        const key = `${item.seriesIndex}:${item.dataIndex}:${item.source}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return {
        highlights,
        overlayHighlights,
        chartHighlights,
        optionDebug: {
          xCategories: axisItems(option.xAxis)[0]?.data?.slice?.(0, 5) || [],
          yCategories: axisItems(option.yAxis)[0]?.data?.slice?.(0, 5) || [],
          series: optionArray(option.series).slice(0, 3).map((serie, seriesIndex) => ({
            seriesIndex,
            type: serie?.type,
            data: (Array.isArray(serie?.data) ? serie.data : []).slice(0, 5).map((datum, dataIndex) => ({
              dataIndex,
              value: datum?.value ?? datum,
              name: datum?.name,
              itemStyle: datum?.itemStyle,
              symbolSize: datum?.symbolSize,
            })),
          })),
        },
        linked: document.querySelectorAll('.chart-component-linked').length,
        filtered: document.querySelectorAll('.chart-component-filtered').length,
        refreshing: document.querySelectorAll('.dashboard-canvas-renderer__widget--refreshing').length,
      };
    };
    const makePixelPoint = (instance, hostRect, option, series, seriesIndex, dataIndex) => {
      const xAxis = optionArray(option.xAxis)[0];
      const yAxis = optionArray(option.yAxis)[0];
      const categories = Array.isArray(xAxis?.data) ? xAxis.data : Array.isArray(yAxis?.data) ? yAxis.data : [];
      const value = datumValue(series.data[dataIndex]);
      try {
        let pixel;
        if (series.type === 'pie') {
          const angle = (Math.PI * 2 * (dataIndex + 0.5)) / Math.max(1, series.data.length);
          const center = Array.isArray(series.center) ? series.center : [hostRect.width / 2, hostRect.height / 2];
          const radius = Array.isArray(series.radius) ? series.radius[1] : series.radius || Math.min(hostRect.width, hostRect.height) / 3;
          const numericRadius = typeof radius === 'string' && radius.endsWith('%')
            ? Math.min(hostRect.width, hostRect.height) * Number(radius.slice(0, -1)) / 100
            : Number(radius);
          pixel = [
            Number(center[0]) + Math.cos(angle) * numericRadius * 0.68,
            Number(center[1]) + Math.sin(angle) * numericRadius * 0.68,
          ];
        } else if (series.type === 'bar' && yAxis?.type === 'category') {
          const valuePixel = instance.convertToPixel({ seriesIndex }, [value, categories[dataIndex]]);
          const zeroPixel = instance.convertToPixel({ seriesIndex }, [0, categories[dataIndex]]);
          pixel = Array.isArray(valuePixel) && Array.isArray(zeroPixel)
            ? [(Number(valuePixel[0]) + Number(zeroPixel[0])) / 2, Number(valuePixel[1])]
            : valuePixel;
        } else if (series.type === 'bar') {
          const valuePixel = instance.convertToPixel({ seriesIndex }, [categories[dataIndex], value]);
          const zeroPixel = instance.convertToPixel({ seriesIndex }, [categories[dataIndex], 0]);
          pixel = Array.isArray(valuePixel) && Array.isArray(zeroPixel)
            ? [Number(valuePixel[0]), (Number(valuePixel[1]) + Number(zeroPixel[1])) / 2]
            : valuePixel;
        } else if (yAxis?.type === 'category') {
          pixel = instance.convertToPixel({ seriesIndex }, [value, categories[dataIndex]]);
        } else {
          pixel = instance.convertToPixel({ seriesIndex }, [categories[dataIndex], value]);
        }
        if (!Array.isArray(pixel) || !Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) return null;
        const clientPoint = clientPointForLocal(hostRect, pixel[0], pixel[1]);
        return {
          componentPoint: [pixel[0], pixel[1]],
          x: clientPoint.x,
          y: clientPoint.y,
          dataIndex,
          seriesIndex,
          category: categories[dataIndex] ?? String(dataIndex),
          value,
          source: 'convertToPixel',
        };
      } catch {
        return null;
      }
    };
    const hitTestPoint = (instance, hostRect, point) => {
      const radii = [0, 2, 4, 8, 12, 16, 24, 32, 48, 64];
      const angles = [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4, Math.PI, 5 * Math.PI / 4, 3 * Math.PI / 2, 7 * Math.PI / 4];
      const radialOffsets = radii.flatMap((radius) => (
        radius === 0 ? [{ dx: 0, dy: 0 }] : angles.map((angle) => ({ dx: Math.cos(angle) * radius, dy: Math.sin(angle) * radius }))
      ));
      const gridOffsets = [];
      for (let dx = -96; dx <= 96; dx += 8) {
        for (let dy = -96; dy <= 96; dy += 8) {
          gridOffsets.push({ dx, dy });
        }
      }
      const offsets = [...radialOffsets, ...gridOffsets];
      for (const offset of offsets) {
        const x = Math.round(point.x + offset.dx);
        const y = Math.round(point.y + offset.dy);
        if (x < hostRect.left || x > hostRect.right || y < hostRect.top || y > hostRect.bottom) continue;
        const data = hoverDataAt(instance, hostRect, x, y);
        if (!data) continue;
        const sameSeries = Number(data.seriesIndex) === Number(point.seriesIndex);
        const sameDataIndex = data.dataIndex !== null
          && data.dataIndex !== undefined
          && Number(data.dataIndex) === Number(point.dataIndex);
        if (!sameSeries || !sameDataIndex) continue;
        return {
          ...point,
          x,
          y,
          hitElementType: data.elementType,
          hitDataIndex: data.dataIndex,
          hitSeriesIndex: data.seriesIndex,
        };
      }
      return null;
    };
    const scanHitPoints = (instance, hostRect) => {
      const points = new Map();
      const stepX = Math.max(3, Math.floor(hostRect.width / 72));
      const stepY = Math.max(3, Math.floor(hostRect.height / 72));
      const left = Math.ceil(hostRect.left + 2);
      const right = Math.floor(hostRect.right - 2);
      const top = Math.ceil(hostRect.top + 2);
      const bottom = Math.floor(hostRect.bottom - 2);
      for (let y = top; y <= bottom; y += stepY) {
        for (let x = left; x <= right; x += stepX) {
          const data = hoverDataAt(instance, hostRect, x, y);
          if (!data || !Number.isFinite(Number(data.seriesIndex)) || !Number.isFinite(Number(data.dataIndex))) continue;
          const rawIndex = Number(data.dataIndex);
          const renderIndex = Number.isFinite(Number(data.renderIndex)) ? Number(data.renderIndex) : rawIndex;
          const key = `${Number(data.seriesIndex)}:${rawIndex}`;
          if (points.has(key)) continue;
          points.set(key, {
            x,
            y,
            dataIndex: rawIndex,
            seriesIndex: Number(data.seriesIndex),
            renderIndex,
            source: 'echarts-hit-scan',
            hitElementType: data.elementType || 'series',
            hitDataIndex: rawIndex,
            hitSeriesIndex: Number(data.seriesIndex),
          });
          if (points.size >= 32) return [...points.values()];
        }
      }
      return [...points.values()];
    };
    const withDomTarget = (point) => {
      const element = document.elementFromPoint(point.x, point.y);
      return {
        ...point,
        domTarget: element ? {
          tag: element.tagName,
          className: typeof element.className === 'string' ? element.className : String(element.getAttribute('class') || ''),
          text: element.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) || '',
          pointerEvents: getComputedStyle(element).pointerEvents,
        } : null,
      };
    };
    const layoutPointFor = (instance, hostRect, seriesIndex, dataIndex) => {
      const data = seriesDataFor(instance, seriesIndex);
      let renderIndex = dataIndex;
      const count = Math.max(0, Number(data?.count?.()) || 0);
      for (let index = 0; index < count; index += 1) {
        if (rawIndexForRenderIndex(instance, seriesIndex, index) === Number(dataIndex)) {
          renderIndex = index;
          break;
        }
      }
      const graphicEl = data?.getItemGraphicEl?.(renderIndex);
      if (graphicEl && typeof graphicEl.getBoundingRect === 'function') {
        const sourceRect = graphicEl.getBoundingRect();
        const rect = typeof sourceRect?.clone === 'function' ? sourceRect.clone() : sourceRect;
        const transform = graphicEl?.getComputedTransform?.() ?? graphicEl.transform;
        if (rect && transform && typeof rect.applyTransform === 'function') rect.applyTransform(transform);
        const width = Number(rect?.width || 0);
        const height = Number(rect?.height || 0);
        const localX = Number(rect?.x || 0) + (Number.isFinite(width) ? width / 2 : 0);
        const localY = Number(rect?.y || 0) + (Number.isFinite(height) ? height / 2 : 0);
        if (Number.isFinite(localX) && Number.isFinite(localY)) {
          const { x, y } = clientPointForLocal(hostRect, localX, localY);
          if (x >= hostRect.left && x <= hostRect.right && y >= hostRect.top && y <= hostRect.bottom) {
            return {
              x,
              y,
              dataIndex,
              seriesIndex,
              renderIndex,
              source: 'echarts-graphic-el',
            };
          }
        }
      }
      const layout = data?.getItemLayout?.(renderIndex);
      let localX = null;
      let localY = null;
      if (Array.isArray(layout) && layout.length >= 2) {
        localX = Number(layout[0]);
        localY = Number(layout[1]);
      } else if (layout && typeof layout === 'object') {
        if (Number.isFinite(Number(layout.x)) && Number.isFinite(Number(layout.y))) {
          localX = Number(layout.x) + (Number.isFinite(Number(layout.width)) ? Number(layout.width) / 2 : 0);
          localY = Number(layout.y) + (Number.isFinite(Number(layout.height)) ? Number(layout.height) / 2 : 0);
        } else if (Array.isArray(layout.points) && layout.points[dataIndex]) {
          localX = Number(layout.points[dataIndex][0]);
          localY = Number(layout.points[dataIndex][1]);
        }
      }
      if (!Number.isFinite(localX) || !Number.isFinite(localY)) return null;
      const { x, y } = clientPointForLocal(hostRect, localX, localY);
      if (x < hostRect.left || x > hostRect.right || y < hostRect.top || y > hostRect.bottom) return null;
      return {
        x,
        y,
        dataIndex,
        seriesIndex,
        renderIndex,
        source: 'echarts-item-layout',
      };
    };
    const discoverClickablePoints = () => {
      const candidates = [];
      for (const component of document.querySelectorAll('[data-component-id]')) {
        const componentId = component.getAttribute('data-component-id') || '';
        if (allowedLinkageSourceIds.size > 0 && !allowedLinkageSourceIds.has(componentId)) continue;
        const host = component.querySelector('.runtime-chart-echarts');
        const instance = host ? getInstanceByDom(host) : null;
        if (!instance) continue;
        const option = instance.getOption();
        const hostRect = chartHostMetrics(host);
        const seriesItems = optionArray(option.series);
        const displayList = instance.getZr?.()?.storage?.getDisplayList?.() || [];
        const elementPoints = displayList
          .map((element) => elementPointFor(instance, hostRect, element))
          .filter(Boolean);
        const scannedHitPoints = scanHitPoints(instance, hostRect);
        for (const [seriesIndex, series] of seriesItems.entries()) {
          if (!Array.isArray(series?.data) || series.data.length < 2 || !['bar', 'line', 'pie'].includes(series.type)) continue;
          const zoom = optionArray(option.dataZoom).find((item) => item?.type === 'slider');
          const start = Number.isFinite(Number(zoom?.startValue)) ? Number(zoom.startValue) : 0;
          const end = Number.isFinite(Number(zoom?.endValue)) ? Number(zoom.endValue) : Math.min(series.data.length - 1, start + 4);
          const realHitIndexes = scannedHitPoints
            .filter((point) => Number(point.seriesIndex) === Number(seriesIndex))
            .map((point) => Number(point.dataIndex));
          const candidateIndexes = [...new Set([start, Math.round((start + end) / 2), end, ...realHitIndexes])]
            .filter((index) => index >= 0 && index < series.data.length);
          for (let index = 0; index < series.data.length && candidateIndexes.length < 3; index += 1) {
            if (!candidateIndexes.includes(index)) candidateIndexes.push(index);
          }
          const realPoints = [...scannedHitPoints, ...elementPoints];
          const points = candidateIndexes
            .flatMap((dataIndex) => {
              const fromElement = realPoints.find((point) =>
                Number(point.seriesIndex) === Number(seriesIndex)
                  && Number(point.dataIndex) === Number(dataIndex),
              );
              const fromLayout = layoutPointFor(instance, hostRect, seriesIndex, dataIndex);
              const fromPixel = makePixelPoint(instance, hostRect, option, series, seriesIndex, dataIndex);
              return [fromElement, fromLayout, fromPixel].filter(Boolean);
            })
            .filter(Boolean)
            .map((point) => hitTestPoint(instance, hostRect, point) || (
              point.source === 'zrender-bounds'
                || point.source === 'echarts-item-layout'
                || point.source === 'echarts-graphic-el'
                || point.source === 'convertToPixel'
                ? point
                : null
            ))
            .map((point) => (point ? withDomTarget(point) : null))
            .filter(Boolean);
          const pointScore = (point) => {
            const hasMatchingHit = point.hitElementType
              && Number(point.hitDataIndex) === Number(point.dataIndex)
              && Number(point.hitSeriesIndex) === Number(point.seriesIndex);
            if (hasMatchingHit && point.domTarget) return 0;
            if (hasMatchingHit) return 1;
            if (point.domTarget) return 2;
            return 3;
          };
          const uniquePoints = [];
          for (const point of points) {
            const existingIndex = uniquePoints.findIndex((item) => Number(item.dataIndex) === Number(point.dataIndex));
            if (existingIndex < 0) {
              uniquePoints.push(point);
            } else if (pointScore(point) < pointScore(uniquePoints[existingIndex])) {
              uniquePoints[existingIndex] = point;
            }
          }
          if (uniquePoints.length >= 2) {
            const hitTestedCount = uniquePoints.filter((point) => point.hitElementType).length;
            candidates.push({
              componentId,
              linkageEnabled: allowedLinkageSourceIds.has(componentId),
              chartType: component.querySelector('[data-chart-type]')?.getAttribute('data-chart-type') || series.type,
              seriesIndex,
              seriesType: series.type,
              hitTested: hitTestedCount >= 2,
              hitTestedCount,
              title: component.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) || '',
              points: uniquePoints,
            });
          }
        }
      }
      candidates.sort((a, b) => {
      const score = (item) => {
          if (item.title.includes('店铺销售') && item.hitTested) return 0;
          if (item.title.includes('店铺销售')) return 1;
          if (item.hitTested) return 2;
          if (Number(item.hitTestedCount || 0) > 0) return 2.5;
          if (item.seriesType === 'bar') return 3;
          if (item.seriesType === 'line') return 4;
          return 5;
      };
        return score(a) - score(b) || Number(b.hitTestedCount || 0) - Number(a.hitTestedCount || 0);
      });
      return candidates;
    };
    const linkageSourceDiagnostics = () => [...allowedLinkageSourceIds].map((componentId) => {
      const component = document.querySelector(`[data-component-id="${componentId}"]`);
      const host = component?.querySelector('.runtime-chart-echarts');
      const renderer = component?.querySelector('[data-runtime-chart-option]');
      const instance = host ? getInstanceByDom(host) : null;
      const option = instance?.getOption?.() || {};
        const hostRect = host ? chartHostMetrics(host) : null;
      const displayList = instance?.getZr?.()?.storage?.getDisplayList?.() || [];
      const elementPoints = hostRect
        ? displayList.map((element) => elementPointFor(instance, hostRect, element)).filter(Boolean)
        : [];
      const hitPoints = hostRect && instance
        ? elementPoints.map((point) => hitTestPoint(instance, hostRect, point)).filter(Boolean)
        : [];
      const seriesItems = optionArray(option.series);
      const layoutPoints = hostRect && instance
        ? seriesItems.flatMap((series, seriesIndex) => {
          const length = Array.isArray(series?.data) ? series.data.length : 0;
          return Array.from({ length: Math.min(length, 5) }, (_, dataIndex) =>
            layoutPointFor(instance, hostRect, seriesIndex, dataIndex),
          ).filter(Boolean);
        })
        : [];
      return {
        componentId,
        present: Boolean(component),
        hasHost: Boolean(host),
        hasRendererSnapshot: Boolean(renderer),
        hasInstance: Boolean(instance),
        displayListLength: displayList.length,
        elementPointCount: elementPoints.length,
        hitPointCount: hitPoints.length,
        layoutPointCount: layoutPoints.length,
        elementPointsBySeries: Object.fromEntries([...new Set(elementPoints.map((point) => point.seriesIndex))]
          .map((seriesIndex) => [seriesIndex, elementPoints.filter((point) => point.seriesIndex === seriesIndex).length])),
        hitPointsBySeries: Object.fromEntries([...new Set(hitPoints.map((point) => point.seriesIndex))]
          .map((seriesIndex) => [seriesIndex, hitPoints.filter((point) => point.seriesIndex === seriesIndex).length])),
        layoutPointsBySeries: Object.fromEntries([...new Set(layoutPoints.map((point) => point.seriesIndex))]
          .map((seriesIndex) => [seriesIndex, layoutPoints.filter((point) => point.seriesIndex === seriesIndex).length])),
        layoutPointSample: layoutPoints.slice(0, 3),
        title: component?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) || '',
        rect: hostRect ? {
          left: hostRect.left,
          top: hostRect.top,
          width: hostRect.width,
          height: hostRect.height,
        } : null,
        series: optionArray(option.series).map((series, seriesIndex) => ({
          seriesIndex,
          type: series?.type,
          dataLength: Array.isArray(series?.data) ? series.data.length : -1,
        })),
      };
    });
    const waitForHighlight = (componentId, mode, dataIndex) => new Promise((resolve, reject) => {
      const startedAt = performance.now();
      const deadline = startedAt + 1600;
      let observer = null;
      let settled = false;
      const pass = (state) => {
        if (mode === 'dataIndex') return state.highlights.some((item) => item.dataIndex === dataIndex);
        if (mode === 'persistentDataIndex') return state.chartHighlights.some((item) => item.dataIndex === dataIndex);
        if (mode === 'persistentClear') return state.chartHighlights.length === 0 && state.overlayHighlights.length === 0;
        if (mode === 'clear') return state.highlights.length === 0;
        return state.highlights.length > 0;
      };
      const finish = (state) => {
        if (settled) return;
        settled = true;
        observer?.disconnect();
        const pointerAt = window.__dashboardThreeSurfaceLastPointerAt || startedAt;
        resolve({
          paintMs: performance.now() - pointerAt,
          waitMs: performance.now() - startedAt,
          state,
        });
      };
      const tick = () => {
        if (settled) return;
        const state = highlightedState(componentId);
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
          attributeFilter: ['data-runtime-immediate-selection-index', 'data-runtime-chart-option', 'style'],
        });
      }
      requestAnimationFrame(tick);
    });
    document.addEventListener('pointerdown', () => {
      window.__dashboardThreeSurfaceLastPointerAt = performance.now();
    }, true);
    window.__dashboardThreeSurfaceQa = {
      discoverClickablePoints,
      linkageSourceDiagnostics,
      highlightedState,
      waitForHighlight,
    };
  }, linkageSourceIds);
}

async function clickAndWait(page, componentId, point, mode, dataIndex) {
  await page.mouse.move(point.x, point.y);
  await page.evaluate(
    ({ id, waitMode, expectedIndex }) => {
      window.__dashboardThreeSurfacePendingWait = window.__dashboardThreeSurfaceQa.waitForHighlight(id, waitMode, expectedIndex);
    },
    { id: componentId, waitMode: mode, expectedIndex: dataIndex },
  );
  await page.mouse.click(point.x, point.y);
  return page.evaluate(() => window.__dashboardThreeSurfacePendingWait);
}

async function waitForClickableLinkageCandidate(page, timeout = 60_000) {
  await page.waitForFunction(() => {
    const api = window.__dashboardThreeSurfaceQa;
    if (!api?.discoverClickablePoints) return false;
    return api.discoverClickablePoints().some((candidate) =>
      candidate?.linkageEnabled === true
        && Array.isArray(candidate.points)
        && candidate.points.length >= 2
        && Number(candidate.hitTestedCount || 0) >= 2,
    );
  }, null, { timeout });
  await settleTwoFrames(page);
}

async function runSurface(browser, token, surface) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const consoleMessages = [];
  const networkEvents = [];
  const dataRequests = [];
  const dataResponses = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      consoleMessages.push({ type: message.type(), text: message.text() });
    }
  });
  page.on('request', (request) => {
    if (request.method() !== 'POST') return;
    if (!/\/api\/(?:admin|portal)\/dashboards\/[^/]+\/(?:preview|data)(?:\?|$)/.test(request.url())) return;
    const rawBody = request.postData() || '';
    let parsed = null;
    try {
      parsed = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      parsed = null;
    }
    const compactBody = rawBody.length > 1200 ? `${rawBody.slice(0, 1200)}...` : rawBody;
    dataRequests.push({
      url: request.url(),
      requestStartMs: Date.now(),
      refreshReason: parsed?.refreshReason || '',
      componentIds: Array.isArray(parsed?.componentIds) ? parsed.componentIds : [],
      hasChartSelections: Boolean(parsed?.chartSelections && Object.keys(parsed.chartSelections).length),
      parsedSummary: summarizeRuntimePayload(parsed),
      body: compactBody,
    });
  });
  page.on('response', (response) => {
    const request = response.request();
    if (request.method() !== 'POST') return;
    if (!/\/api\/(?:admin|portal)\/dashboards\/[^/]+\/(?:preview|data)(?:\?|$)/.test(response.url())) return;
    const rawBody = request.postData() || '';
    let parsed = null;
    try {
      parsed = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      parsed = null;
    }
    dataResponses.push({
      url: response.url(),
      status: response.status(),
      responseEndMs: Date.now(),
      requestSummary: summarizeRuntimePayload(parsed),
    });
  });
  page.on('requestfailed', (request) => {
    networkEvents.push({ type: 'requestfailed', url: request.url(), failure: request.failure()?.errorText || '' });
  });
  try {
    await installToken(page, surface.base, token);
    await page.goto(surface.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
    await page.waitForSelector(surface.canvasSelector, { timeout: 60_000 });
    await waitForRenderableCharts(page, 60_000);
    await installRuntimeProbe(page, surface.linkage.sourceIds);
    const pageNamesToTry = ['', ...surface.linkage.pageNames];
    let selectedPageName = '';
    let candidates = [];
    const pageAttempts = [];
    for (const pageName of pageNamesToTry) {
      await focusQaDashboardPage(page, pageName);
      let pageReady = true;
      let pageReadyError = '';
      try {
        if (pageName) {
          await waitForClickableLinkageCandidate(page, 60_000);
        } else {
          await waitForRenderableCharts(page, 5_000);
        }
      } catch (error) {
        pageReady = false;
        pageReadyError = String(error?.message || error).slice(0, 500);
      }
      candidates = await page.evaluate(() => window.__dashboardThreeSurfaceQa.discoverClickablePoints());
      pageAttempts.push({
        pageName: pageName || '(initial)',
        pageReady,
        pageReadyError,
        candidateCount: candidates.length,
        candidateIds: candidates.map((candidate) => candidate.componentId),
        linkageSourceDiagnostics: await page.evaluate(() => window.__dashboardThreeSurfaceQa.linkageSourceDiagnostics()),
      });
      if (candidates.some((candidate) =>
        candidate?.linkageEnabled === true && Number(candidate.hitTestedCount || 0) >= 2,
      )) {
        selectedPageName = pageName || '(initial)';
        break;
      }
    }
    const candidate = candidates.find((item) =>
      item?.linkageEnabled === true && Number(item.hitTestedCount || 0) >= 2,
    ) || candidates.find((item) => item?.linkageEnabled === true) || candidates[0];
    assert.ok(candidate?.linkageEnabled, `${surface.name} selected candidate must be a configured clickLinkage source: ${JSON.stringify({ linkage: surface.linkage, pageAttempts, candidates })}`);
    assert.ok(candidate?.points?.length >= 2, `${surface.name} must expose at least two clickable chart points on a clickLinkage source: ${JSON.stringify(candidates)}`);
    const componentCandidates = candidates.filter((item) =>
      item?.linkageEnabled === true && String(item.componentId) === String(candidate.componentId),
    );
    const annotateCandidatePoint = (owner, point) => ({
      ...point,
      candidateSeriesType: owner.seriesType,
      candidateChartType: owner.chartType,
      candidateTitle: owner.title,
    });
    const componentPoints = componentCandidates.flatMap((owner) =>
      (Array.isArray(owner.points) ? owner.points : []).map((point) => annotateCandidatePoint(owner, point)),
    );
    const actualHitPoints = componentPoints.filter((point) =>
      point.hitElementType
        && Number(point.hitDataIndex) === Number(point.dataIndex)
        && Number.isFinite(Number(point.x))
        && Number.isFinite(Number(point.y))
        && point.domTarget,
    );
    assert.ok(
      actualHitPoints.length >= 2,
      `${surface.name} must expose at least two real hit-tested points for A/B switch verification: ${JSON.stringify({ candidate, componentCandidates, actualHitPoints, candidates, pageAttempts })}`,
    );
    const onscreenPoints = componentPoints.filter((point) =>
      Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y)) && point.domTarget,
    );
    const pointClickScore = (point) => {
      const hitType = String(point.hitElementType || '').toLowerCase();
      const seriesType = String(point.candidateSeriesType || '').toLowerCase();
      if (hitType === 'rect') return 0;
      if (seriesType === 'bar') return 1;
      if (hitType === 'sector') return 2;
      if (hitType === 'path' && seriesType !== 'line') return 3;
      if (hitType === 'path') return 4;
      if (hitType.includes('polyline') || hitType.includes('line')) return 5;
      if (point.hitElementType) return 6;
      return 7;
    };
    const clickPointPool = (actualHitPoints.length ? actualHitPoints : onscreenPoints.length ? onscreenPoints : candidate.points)
      .slice()
      .sort((a, b) =>
        pointClickScore(a) - pointClickScore(b)
          || Number(a.dataIndex) - Number(b.dataIndex)
          || Number(a.seriesIndex) - Number(b.seriesIndex),
      );
    const pointA = clickPointPool[0];
    const pointB = actualHitPoints
      .slice()
      .sort((a, b) =>
        pointClickScore(a) - pointClickScore(b)
          || Number(a.dataIndex) - Number(b.dataIndex)
          || Number(a.seriesIndex) - Number(b.seriesIndex),
      )
      .find((point) => String(point.dataIndex) !== String(pointA.dataIndex));
    assert.ok(pointB, `${surface.name} must expose a second real hit-tested point with a different dataIndex for A/B switch verification: ${JSON.stringify({ candidate, componentCandidates, pointA, actualHitPoints })}`);
    let aTiming;
    try {
      aTiming = await clickAndWait(page, candidate.componentId, pointA, 'persistentDataIndex', pointA.dataIndex);
    } catch (error) {
      throw new Error(`${error?.message || error}\n${surface.name} A click debug: ${JSON.stringify({ candidate, pointA, candidates, dataRequests })}`);
    }
    await page.waitForTimeout(320);
    const stateA = await page.evaluate((id) => window.__dashboardThreeSurfaceQa.highlightedState(id), candidate.componentId);
    assert.ok(
      stateA.chartHighlights.some((item) => item.dataIndex === pointA.dataIndex),
      `${surface.name} A must remain in chart-option after immediate overlay expires: ${JSON.stringify({ stateA, pointA })}`,
    );
    let bTiming = null;
    let stateB = stateA;
    try {
      bTiming = await clickAndWait(page, candidate.componentId, pointB, 'persistentDataIndex', pointB.dataIndex);
    } catch (error) {
      throw new Error(`${error?.message || error}\n${surface.name} B click debug: ${JSON.stringify({ candidate, pointA, pointB, stateA, dataRequests })}`);
    }
    await page.waitForTimeout(320);
    stateB = await page.evaluate((id) => window.__dashboardThreeSurfaceQa.highlightedState(id), candidate.componentId);
    assert.ok(
      stateB.chartHighlights.some((item) => item.dataIndex === pointB.dataIndex),
      `${surface.name} B must remain in chart-option after immediate overlay expires: ${JSON.stringify({ stateB, pointB })}`,
    );
    assert.notDeepEqual(
      stateB.chartHighlights.map((item) => item.dataIndex),
      stateA.chartHighlights.map((item) => item.dataIndex),
      `${surface.name} clicking B must replace A in one step: ${JSON.stringify({ candidate, pointA, pointB, stateA, stateB })}`,
    );
    const clickLinkageRequestsAfterB = dataRequests.filter((request) =>
      request.refreshReason === 'clickLinkage' || request.hasChartSelections || request.body.includes('clickLinkage'),
    );
    const hasPersistentStateEvidence = stateB.linked > 0 || stateB.filtered > 0;
    assert.ok(
      clickLinkageRequestsAfterB.length > 0 || hasPersistentStateEvidence,
      `${surface.name} must expose clickLinkage state or emit a clickLinkage data request after A/B clicks: ${JSON.stringify({ stateB, dataRequests })}`,
    );
    const clearPoint = pointB;
    const clearWaitStartedAt = Date.now();
    const clearBusinessResponsePromise = surface.name === 'portal'
      ? page.waitForResponse((response) => {
        const request = response.request();
        if (request.method() !== 'POST') return false;
        if (!/\/api\/portal\/dashboards\/[^/]+\/data(?:\?|$)/.test(response.url())) return false;
        const body = request.postData() || '';
        return response.status() < 400 && body.includes('"refreshReason":"clickLinkage"') && body.includes('"interactionFilters":{}');
      }, { timeout: 20_000 })
        .then((response) => ({
          url: response.url(),
          status: response.status(),
          responseEndMs: Date.now(),
          waitMs: Date.now() - clearWaitStartedAt,
          requestSummary: summarizeRuntimePayload(JSON.parse(response.request().postData() || '{}')),
        }))
        .catch((error) => ({ error: String(error?.message || error) }))
      : null;
    const clearTiming = await clickAndWait(page, candidate.componentId, clearPoint, 'persistentClear');
    const clearBusinessResponse = clearBusinessResponsePromise ? await clearBusinessResponsePromise : null;
    await settleTwoFrames(page);
    await page.waitForTimeout(320);
    await page.waitForFunction(() =>
      document.querySelectorAll('.dashboard-canvas-renderer__widget--refreshing').length === 0,
    null, { timeout: 10_000 });
    const stateClear = await page.evaluate((id) => window.__dashboardThreeSurfaceQa.highlightedState(id), candidate.componentId);
    assert.deepEqual(stateClear.chartHighlights, [], `${surface.name} clicking selected point again must clear persistent chart-option selection`);
    assert.deepEqual(stateClear.overlayHighlights, [], `${surface.name} clicking selected point again must clear immediate overlay selection`);
    const clickLinkageRequestsAfterClear = dataRequests.filter((request) =>
      request.refreshReason === 'clickLinkage' || request.hasChartSelections || request.body.includes('clickLinkage'),
    );
    if (surface.name === 'portal') {
      const clearRequests = clickLinkageRequestsAfterClear.slice(clickLinkageRequestsAfterB.length);
      assert.ok(
        clearRequests.some((request) => request.body.includes('"interactionFilters":{}')),
        `${surface.name} clicking selected point again must submit a business clear request, not only erase local highlight: ${JSON.stringify({ clickLinkageRequestsAfterB, clickLinkageRequestsAfterClear })}`,
      );
      assert.ok(
        clearBusinessResponse && !clearBusinessResponse.error && clearBusinessResponse.status < 400,
        `${surface.name} clicking selected point again must wait for a successful business clear response: ${JSON.stringify({ clearBusinessResponse, dataRequests, dataResponses })}`,
      );
      assert.equal(
        stateClear.refreshing,
        0,
        `${surface.name} clicking selected point again must finish refresh feedback after business clear: ${JSON.stringify({ stateClear, clearBusinessResponse })}`,
      );
    }
    return {
      name: surface.name,
      url: surface.url,
      ok: true,
      linkage: surface.linkage,
      selectedPageName,
      candidate: {
        componentId: candidate.componentId,
        linkageEnabled: candidate.linkageEnabled,
        chartType: candidate.chartType,
        seriesType: candidate.seriesType,
        title: compactText(candidate.title),
        pointA,
        pointB: pointB || null,
      },
      timings: {
        selectionPaintAms: aTiming.paintMs,
        selectionPaintBms: bTiming?.paintMs ?? null,
        clearPaintMs: clearTiming.paintMs,
      },
      states: { stateA, stateB, stateClear },
      visibleHitPointCount: actualHitPoints.length,
      switchVerified: true,
      dataRequests: clickLinkageRequestsAfterClear,
      dataResponses,
      clickLinkageRequestsAfterB,
      clickLinkageRequestsAfterClear,
      clearBusinessResponse,
      consoleMessages,
      networkEvents,
    };
  } finally {
    await context.close();
  }
}

await mkdir(artifactDir, { recursive: true });
const token = process.env.QA_AUTH_TOKEN || await login();
const surfaces = [
  {
    name: 'admin-editor',
    base: adminBase,
    url: `${adminBase}/dashboard-center/dashboards/${dashboardId}/editor`,
    canvasSelector: '[data-component-id]',
  },
  {
    name: 'portal',
    base: portalBase,
    url: `${portalBase}/dashboards/${dashboardId}`,
    canvasSelector: '[data-component-id]',
  },
];
for (const surface of surfaces) {
  surface.linkage = await fetchSurfaceLinkageSourceIds(token, surface.name);
}
const browser = await launchBrowser();

const evidence = {
  ok: false,
  dashboardId,
  generatedAt: new Date().toISOString(),
  linkageSources: Object.fromEntries(surfaces.map((surface) => [surface.name, surface.linkage])),
  surfaces: [],
};

try {
  for (const surface of surfaces) {
    const result = await runSurface(browser, token, surface);
    evidence.surfaces.push(result);
    assert.ok(result.timings.selectionPaintAms <= PERSISTENT_SELECTION_PAINT_MS, `${surface.name} A persistent selection did not settle within two frames: ${result.timings.selectionPaintAms}ms`);
    if (Number.isFinite(Number(result.timings.selectionPaintBms))) {
      assert.ok(result.timings.selectionPaintBms <= PERSISTENT_SELECTION_PAINT_MS, `${surface.name} B persistent selection did not settle within two frames: ${result.timings.selectionPaintBms}ms`);
    }
    assert.ok(result.timings.clearPaintMs <= PERSISTENT_CLEAR_PAINT_MS, `${surface.name} persistent clear did not settle within 60ms: ${result.timings.clearPaintMs}ms`);
  }
  evidence.ok = true;
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    ok: true,
    surfaces: evidence.surfaces.map((surface) => ({
      name: surface.name,
      componentId: surface.candidate.componentId,
      chartType: surface.candidate.chartType,
      visibleHitPointCount: surface.visibleHitPointCount,
      switchVerified: surface.switchVerified,
      timings: surface.timings,
    })),
    evidencePath,
  }, null, 2));
} catch (error) {
  evidence.error = String(error?.stack || error?.message || error);
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  throw error;
} finally {
  await browser.close();
}
