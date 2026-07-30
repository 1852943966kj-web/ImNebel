import assert from 'node:assert/strict';
import { createChartPointMapper } from './dashboardInteractionPointGeometry.mjs';

const mapper = createChartPointMapper(
  { left: 20, top: 200, width: 600, height: 300 },
  { width: 960, height: 480 },
);

assert.equal(mapper.scaleX, 0.625);
assert.equal(mapper.scaleY, 0.625);
assert.deepEqual(
  mapper.localToClient({ x: 240, y: 120 }),
  { x: 170, y: 275 },
  'CSS 缩放后的图表逻辑坐标必须映射到真实浏览器点击坐标',
);
assert.deepEqual(
  mapper.clientToLocal({ x: 170, y: 275 }),
  { x: 240, y: 120 },
  '命中检测必须把浏览器坐标还原为 ECharts 逻辑坐标',
);

console.log('dashboard interaction point geometry tests passed');
