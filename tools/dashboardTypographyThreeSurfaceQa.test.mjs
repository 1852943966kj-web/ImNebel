import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('tools/dashboardTypographyThreeSurfaceQa.mjs', 'utf8');
const runtimeRendererSource = await readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8');

assert.match(source, /QA_TYPOGRAPHY_DASHBOARD_CODE/, 'QA must locate the dedicated fixture by stable code');
assert.match(source, /\/api\/admin\/dashboards\?pageNo=/, 'QA must resolve the fixture id through the dashboard API');
assert.doesNotMatch(source, /QA_DASHBOARD_ID\s*\|\|\s*'20'/, 'typography QA must not default to the business dashboard');
assert.match(source, /function\s+switchSurfacePage/, 'QA must use one explicit three-surface page switcher');
assert.match(source, /\.page-tab-btn/, 'editor page traversal must target editor page tabs');
assert.match(source, /\.preview-page-bar/, 'preview page traversal must target preview page tabs');
assert.match(source, /\.page-switcher__tabs/, 'Portal page traversal must target Portal page tabs');
assert.match(source, /function\s+collectSurfaceMatrix/, 'QA must collect every fixture page on one loaded surface');
assert.match(source, /\[50,\s*65,\s*75,\s*100\]/, 'editor matrix must retain all four observation zooms');
assert.match(source, /pageSlug|pageName/, 'screenshots and evidence must identify the fixture page');
assert.match(source, /const\s+hostRect\s*=\s*host\.getBoundingClientRect\(\)/, 'screen projection must measure the complete component host');
assert.match(source, /screenSize:\s*{\s*width:\s*hostRect\.width,\s*height:\s*hostRect\.height\s*}/, 'screen projection must not divide an inner chart height by the full component height');
assert.match(source, /previewActualSizeViolations/, 'preview 1:1 failures must report the exact semantic paths and screen sizes');
assert.match(source, /analysis-editor/, 'QA must include the real analysis table editor surface');
assert.match(source, /portal-adaptive/, 'QA must collect Portal adaptive reading evidence');
assert.match(source, /portal-authored/, 'QA must collect Portal authored 1:1 evidence');
assert.match(source, /width:\s*1280,\s*height:\s*720/, 'QA must include the required 1280x720 desktop viewport');
assert.match(source, /titleSemanticViolations/, 'QA must assert DOM and option title font sizes are semantically equal');
assert.match(source, /crossSurfaceSemanticViolations/, 'QA must compare equal logical component sizes across Admin and Portal authored surfaces');
assert.match(source, /horizontalBarTypographyViolations/, 'QA must compare horizontal-bar DOM labels, option labels, and shared geometry typography');
assert.match(source, /runtimeContainer/, 'QA evidence must record the actual runtime container used for typography resolution');
assert.match(source, /runtimeTypography/, 'QA evidence must record the single resolved semantic typography object');
assert.match(source, /analysisRuntimeContainerViolations/, 'QA must compare the Analysis runtime container with the rendered runtime host');
assert.match(source, /typographyTierForSize/, 'QA must compare Analysis typography with the same shared semantic size tier');
assert.match(source, /clippingAncestors/, 'QA must record every clipping ancestor that limits a DOM label');
assert.match(source, /visibleIntersection/, 'QA must record the label rectangle remaining after all clipping intersections');
assert.match(source, /safeRailReadabilityViolations/, 'QA must fail when a safe rail is too narrow to read or operate');
assert.match(source, /surfaceMatrixCompletenessViolations/, 'QA must fail when any required surface is missing a fixture member');
assert.match(source, /cartesianLabelLayoutViolations/, 'QA must require complete collision-free shared Cartesian layouts');
assert.match(source, /renderedAxisTextBounds/, 'QA must collect real rendered ECharts axis text bounds');
assert.match(source, /axisTextBoundsViolations/, 'QA must fail when rendered axis text crosses the chart canvas');
assert.match(
  runtimeRendererSource,
  /data-runtime-text-bounds/,
  'runtime renderer must expose every rendered ECharts text rectangle to three-surface QA',
);
assert.match(
  runtimeRendererSource,
  /collectChartRenderedTextBounds\(chart\)/,
  'runtime renderer must collect full ECharts text bounds after rendering finishes',
);
assert.match(source, /renderedTextBounds/, 'QA must collect every rendered ECharts text rectangle');
assert.match(source, /renderedTextBoundsViolations/, 'QA must fail on real canvas text overlap or clipping');
assert.match(source, /safeRailScrollCoverageViolations/, 'QA must require a real scrollable safe-rail sample on every runtime surface');
assert.match(source, /scrollLeft/, 'QA must actually move the safe rail instead of trusting overflow styles');
assert.match(source, /scrollTop/, 'QA must bring vertically overflowed safe-rail labels into the rail viewport and restore it');
assert.match(source, /accessibilityScroll/, 'QA evidence must distinguish accessible rail overflow from destructive clipping');
assert.match(source, /scrollIntoView/, 'QA must bring each component into view before asserting final ancestor visibility');
assert.match(source, /portalAdaptiveCompletenessViolations/, 'Portal adaptive mode must have its own explicit completeness gate');
assert.match(source, /admin-preview-actual.*portal-authored.*portal-adaptive/s, 'QA completeness must cover preview actual and both Portal reading modes');

console.log('dashboard typography three-surface QA contract passed');
