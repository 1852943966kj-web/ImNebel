import { chromium } from 'playwright';

const apiBase = 'http://localhost:3000';
const portalBase = 'http://localhost:5174';

async function login() {
  const response = await fetch(`${apiBase}/api/common/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'tmall_test', password: 'tmall123' }),
  });
  const payload = await response.json();
  return payload?.data?.accessToken || payload?.accessToken;
}

const token = await login();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  await page.goto(portalBase, { waitUntil: 'domcontentloaded' });
  await page.evaluate((value) => localStorage.setItem('accessToken', value), token);
  await page.goto(`${portalBase}/dashboards/20`, { waitUntil: 'networkidle' });
  await page.locator('.runtime-chart-echarts').first().waitFor({ state: 'attached', timeout: 45_000 });
  const report = await page.evaluate(async () => {
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    const { getInstanceByDom } = await import(resourceUrl);
    const reports = Array.from(document.querySelectorAll('.runtime-chart-renderer')).map((renderer) => {
      const node = renderer.querySelector('.runtime-chart-echarts');
      const instance = node ? getInstanceByDom(node) : null;
      const option = instance?.getOption() || {};
      const display = instance?.getZr().storage.getDisplayList() || [];
      const rect = node?.getBoundingClientRect();
      return {
        chartType: renderer.getAttribute('data-chart-type'),
        title: renderer.querySelector('.runtime-chart-title')?.textContent?.trim() || '',
        rect: rect ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null,
        grid: option.grid,
        xAxis: option.xAxis,
        yAxis: option.yAxis,
        categoryAxes: [...(option.xAxis || []), ...(option.yAxis || [])]
          .filter((axis) => axis?.type === 'category')
          .map((axis) => ({
            data: axis.data || [],
            axisLabel: axis.axisLabel,
            rendered: display.map((item) => String(item.style?.text || '')).filter(Boolean),
          })),
      };
    });
    const target = reports.find((item) => item.chartType === 'combo');
    const node = Array.from(document.querySelectorAll('.runtime-chart-renderer'))
      .find((renderer) => renderer.getAttribute('data-chart-type') === 'combo')
      ?.querySelector('.runtime-chart-echarts');
    const instance = node ? getInstanceByDom(node) : null;
    if (!instance || !target?.categoryAxes?.[0]) return { reports };
    const option = instance.getOption();
    const xAxisModel = instance.getModel().getComponent('xAxis', 0);
    const xAxisBuilder = xAxisModel?.axis?.axisBuilder;
    const xAxisView = instance.getViewOfComponentModel(xAxisModel);
    const builderEvidence = {
      exists: Boolean(xAxisBuilder),
      groupChildren: xAxisBuilder?.group?.children?.().map((item) => ({
        type: item.type,
        ignore: item.ignore,
        invisible: item.invisible,
        childCount: item.children?.().length,
        texts: item.children?.().map((child) => ({ text: String(child.style?.text || ''), ignore: child.ignore, invisible: child.invisible })) || [],
      })) || [],
      viewGroupChildren: xAxisView?.group?.children?.().map((item) => ({
        type: item.type,
        ignore: item.ignore,
        invisible: item.invisible,
        childCount: item.children?.().length,
        texts: item.children?.().map((child) => ({ text: String(child.style?.text || ''), ignore: child.ignore, invisible: child.invisible })) || [],
      })) || [],
    };
    const xAxis = option.xAxis?.[0] || {};
    const yAxes = option.yAxis || [];
    instance.setOption({
      grid: { ...(option.grid?.[0] || {}), top: 16, bottom: 58, left: 72, right: 72, containLabel: false, outerBoundsMode: 'none', outerBoundsContain: 'none' },
      xAxis: {
        ...xAxis,
        axisLabel: { ...(xAxis.axisLabel || {}), show: true, interval: 0, hideOverlap: false, rotate: 0, margin: 8 },
      },
      yAxis: yAxes.map((axis) => ({ ...axis, axisLabel: { ...(axis.axisLabel || {}), fontSize: 11 } })),
    }, { replaceMerge: ['grid', 'xAxis', 'yAxis'] });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const expected = target.categoryAxes[0].data.map((value) => String(value));
    const renderedAfterOuterBoundsRemoval = instance.getZr().storage.getDisplayList()
      .map((item) => String(item.style?.text || ''))
      .filter((text) => expected.includes(text));
    return { reports, builderEvidence, outerBoundsExperiment: { expected, renderedAfterOuterBoundsRemoval } };
  });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
