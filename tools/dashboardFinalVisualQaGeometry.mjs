export function createDashboardFinalVisualQaGeometry() {
  const CARTESIAN_CHART_TYPES = new Set(['bar', 'horizontalBar', 'line', 'area', 'combo']);

  const round = (value) => Math.round(Number(value || 0) * 100) / 100;

  function toEvidenceRect(item, metrics) {
    const localRect = item?.getBoundingRect?.();
    const rect = localRect?.clone?.() || localRect;
    const hasTransformMethod = typeof item?.getComputedTransform === 'function';
    const transform = hasTransformMethod ? item.getComputedTransform() : undefined;
    const transformVerified = Boolean(rect && hasTransformMethod);
    if (rect && transform) rect.applyTransform(transform);
    const scaleX = Number(metrics?.logicalWidth) > 0
      ? Number(metrics.cssWidth) / Number(metrics.logicalWidth)
      : 1;
    const scaleY = Number(metrics?.logicalHeight) > 0
      ? Number(metrics.cssHeight) / Number(metrics.logicalHeight)
      : 1;
    const x = round(Number(rect?.x || 0) * scaleX);
    const y = round(Number(rect?.y || 0) * scaleY);
    const width = round(Number(rect?.width || 0) * Math.abs(scaleX));
    const height = round(Number(rect?.height || 0) * Math.abs(scaleY));
    const styleFontSize = Number(item?.style?.fontSize)
      || Number(String(item?.style?.font || '').match(/([\d.]+)px/)?.[1]);
    return {
      x,
      y,
      globalX: round(Number(metrics?.hostX || 0) + x),
      globalY: round(Number(metrics?.hostY || 0) + y),
      width,
      height,
      globalWidth: width,
      globalHeight: height,
      transformVerified,
      ...(styleFontSize > 0 ? { fontSize: round(styleFontSize * Math.abs(scaleY)) } : {}),
    };
  }

  function resolvePlotBounds(instance, metrics) {
    const coordinateRect = instance
      ?.getModel?.()
      ?.getComponent?.('grid', 0)
      ?.coordinateSystem
      ?.getRect?.();
    if (!coordinateRect || !(Number(coordinateRect.width) > 0) || !(Number(coordinateRect.height) > 0)) {
      return undefined;
    }
    const scaleX = Number(metrics?.logicalWidth) > 0
      ? Number(metrics.cssWidth) / Number(metrics.logicalWidth)
      : 1;
    const scaleY = Number(metrics?.logicalHeight) > 0
      ? Number(metrics.cssHeight) / Number(metrics.logicalHeight)
      : 1;
    return {
      x: round(Number(coordinateRect.x || 0) * scaleX),
      y: round(Number(coordinateRect.y || 0) * scaleY),
      width: round(Number(coordinateRect.width || 0) * Math.abs(scaleX)),
      height: round(Number(coordinateRect.height || 0) * Math.abs(scaleY)),
    };
  }

  function resolveSemanticFootprint(width, height, rects) {
    const canvasWidth = Math.max(0, Number(width || 0));
    const canvasHeight = Math.max(0, Number(height || 0));
    if (!(canvasWidth > 0) || !(canvasHeight > 0)) return { bounds: null, areaRatio: 0 };
    const clipped = (rects || []).flatMap((rect) => {
      const x = Number(rect?.x);
      const y = Number(rect?.y);
      const rectWidth = Number(rect?.width);
      const rectHeight = Number(rect?.height);
      if (![x, y, rectWidth, rectHeight].every(Number.isFinite) || rectWidth <= 0 || rectHeight <= 0) {
        return [];
      }
      const left = Math.max(0, Math.min(canvasWidth, x));
      const top = Math.max(0, Math.min(canvasHeight, y));
      const right = Math.max(0, Math.min(canvasWidth, x + rectWidth));
      const bottom = Math.max(0, Math.min(canvasHeight, y + rectHeight));
      return right > left && bottom > top ? [{ left, top, right, bottom }] : [];
    });
    if (clipped.length === 0) return { bounds: null, areaRatio: 0 };
    const left = Math.min(...clipped.map((rect) => rect.left));
    const top = Math.min(...clipped.map((rect) => rect.top));
    const right = Math.max(...clipped.map((rect) => rect.right));
    const bottom = Math.max(...clipped.map((rect) => rect.bottom));
    return {
      bounds: {
        x: round(left),
        y: round(top),
        width: round(right - left),
        height: round(bottom - top),
      },
      areaRatio: ((right - left) * (bottom - top)) / (canvasWidth * canvasHeight),
    };
  }

  function labelHostOf(element) {
    if (!element) return null;
    if (element.getTextContent?.()) return element;
    let host = null;
    element.traverse?.((child) => {
      if (!host && child?.getTextContent?.()) host = child;
    });
    return host;
  }

  function visibleTextEvidence(textElement, metrics) {
    const children = typeof textElement?.childrenRef === 'function'
      ? textElement.childrenRef()
      : textElement?._children;
    const allTextSpans = Array.isArray(children)
      ? children.filter((child) => child?.type === 'tspan')
      : [];
    if (allTextSpans.length === 0) {
      return {
        text: String(textElement?.style?.text ?? '').trim(),
        rect: toEvidenceRect(textElement, metrics),
      };
    }
    const visibleTextSpans = allTextSpans.filter((child) => !child.ignore && !child.invisible);
    const text = visibleTextSpans
      .map((child) => String(child?.style?.text ?? '').trim())
      .filter(Boolean)
      .join('');
    const rects = visibleTextSpans
      .filter((child) => String(child?.style?.text ?? '').trim())
      .map((child) => toEvidenceRect(child, metrics));
    if (rects.length === 0) return { text, rect: null };
    const left = Math.min(...rects.map((rect) => rect.x));
    const top = Math.min(...rects.map((rect) => rect.y));
    const right = Math.max(...rects.map((rect) => rect.x + rect.width));
    const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
    const fontSizes = rects.map((rect) => Number(rect.fontSize || 0)).filter((fontSize) => fontSize > 0);
    const unionRect = {
      x: round(left),
      y: round(top),
      globalX: round(Number(metrics?.hostX || 0) + left),
      globalY: round(Number(metrics?.hostY || 0) + top),
      width: round(right - left),
      height: round(bottom - top),
      globalWidth: round(right - left),
      globalHeight: round(bottom - top),
      transformVerified: rects.every((rect) => rect.transformVerified),
      ...(fontSizes.length > 0 ? { fontSize: round(Math.min(...fontSizes)) } : {}),
    };
    return { text, rect: unionRect };
  }

  function collectSeriesGeometry(seriesModel, metrics, seriesType = '', visibleDataRange, evidenceOptions = {}) {
    const data = seriesModel?.getData?.();
    const dataCount = Number(data?.count?.() || 0);
    const rangeStart = Number(visibleDataRange?.start);
    const rangeEnd = Number(visibleDataRange?.end);
    const hasVisibleRange = Number.isFinite(rangeStart) && Number.isFinite(rangeEnd);
    const firstVisibleIndex = hasVisibleRange
      ? Math.max(0, Math.ceil(Math.min(rangeStart, rangeEnd)))
      : 0;
    const lastVisibleIndex = hasVisibleRange
      ? Math.floor(Math.max(rangeStart, rangeEnd))
      : dataCount - 1;
    const items = [];
    let expectedLabelCount = 0;
    for (let insideDataIndex = 0; insideDataIndex < dataCount; insideDataIndex += 1) {
      const rawDataIndex = Number(data?.getRawIndex?.(insideDataIndex) ?? insideDataIndex);
      if (rawDataIndex < firstVisibleIndex || rawDataIndex > lastVisibleIndex) continue;
      if (data?.hasValue && !data.hasValue(insideDataIndex)) continue;
      expectedLabelCount += 1;
      const element = data?.getItemGraphicEl?.(insideDataIndex);
      const labelHost = labelHostOf(element);
      const textElement = labelHost?.getTextContent?.();
      const textEvidence = visibleTextEvidence(textElement, metrics);
      const text = textEvidence.text;
      const optionExpectedText = evidenceOptions?.expectedLabelTexts?.[rawDataIndex];
      const modelExpectedText = seriesModel?.getFormattedLabel?.(insideDataIndex, 'normal');
      const expectedText = typeof optionExpectedText === 'string' && optionExpectedText
        ? optionExpectedText
        : typeof modelExpectedText === 'string' && modelExpectedText
          ? modelExpectedText
          : undefined;
      const labelVisible = Boolean(
        text
        && textElement
        && !element?.ignore
        && !element?.invisible
        && !labelHost?.ignore
        && !labelHost?.invisible
        && !textElement.ignore
        && !textElement.invisible
      );
      const label = labelVisible ? textEvidence.rect : null;
      const shape = labelHost ? toEvidenceRect(labelHost, metrics) : null;
      const guideLine = labelHost?.getTextGuideLine?.();
      const guideLinePoints = guideLine?.shape?.points;
      const hasGuideLine = Boolean(
        Array.isArray(guideLinePoints)
        && guideLinePoints.length >= 2
        && !guideLine?.ignore
        && !guideLine?.invisible
      );
      items.push({
        dataIndex: rawDataIndex,
        insideDataIndex,
        text,
        expectedText,
        label,
        shape,
        hasGuideLine,
      });
    }
    return {
      seriesType,
      totalDataCount: Number(evidenceOptions?.sourceDataCount ?? dataCount),
      visibleDataRange: expectedLabelCount > 0 && firstVisibleIndex <= lastVisibleIndex
        ? { start: firstVisibleIndex, end: lastVisibleIndex }
        : null,
      expectedLabelCount,
      renderedLabelCount: items.filter((item) => item.label && item.label.width > 0 && item.label.height > 0).length,
      items,
    };
  }

  function validateChartGeometry(chart) {
    const issues = [];
    const barLabelPairs = [];
    const localLabelPairs = [];
    const labelOverlapPairs = [];
    const textOverlapPairs = [];
    const navigatorOverlapPairs = [];
    const cartesian = CARTESIAN_CHART_TYPES.has(chart.chartType);
    const validatesItemLabels = cartesian || new Set(['pie', 'funnel', 'scatter', 'bubble']).has(chart.chartType);
    if (!validatesItemLabels) {
      return {
        issues,
        barLabelPairs,
        localLabelPairs,
        labelOverlapPairs,
        textOverlapPairs,
        navigatorOverlapPairs,
      };
    }
    const width = Number(chart.width || 0);
    const height = Number(chart.height || 0);
    const hasPlotBounds = Boolean(chart.plotBounds);
    const plotBounds = hasPlotBounds
      ? {
          x: Number(chart.plotBounds.x || 0),
          y: Number(chart.plotBounds.y || 0),
          width: Number(chart.plotBounds.width || 0),
          height: Number(chart.plotBounds.height || 0),
        }
      : { x: 0, y: 0, width, height };
    const currentVisibleCategoryCount = Math.max(
      1,
      Number(chart.currentVisibleCategoryCount || 0),
      ...(chart.seriesGeometry || []).map((series) => Number(series.expectedLabelCount || 0)),
    );
    const categorySlotWidth = plotBounds.width / currentVisibleCategoryCount;
    const boundaryAwareCenterX = (markCenterX, labelWidth) => Math.max(
      plotBounds.x + labelWidth / 2,
      Math.min(plotBounds.x + plotBounds.width - labelWidth / 2, markCenterX),
    );
    (chart.seriesGeometry || []).forEach((series, seriesIndex) => {
      if (series.renderedLabelCount !== series.expectedLabelCount) {
        issues.push(`系列 ${seriesIndex} 标签数量 ${series.renderedLabelCount}/${series.expectedLabelCount}`);
      }
      series.items.forEach((item) => {
        if (typeof item.expectedText === 'string' && item.text !== item.expectedText) {
          issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 绘制文本与格式化原值不一致：${item.text}/${item.expectedText}`);
        }
        if (!item.label) return;
        if (!item.label.transformVerified) {
          issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 标签缺少全局变换`);
          return;
        }
        if (item.label.x < plotBounds.x - 1 || item.label.y < plotBounds.y - 1) {
          issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 标签左侧或顶部越界`);
        }
        if (item.label.x + item.label.width > plotBounds.x + plotBounds.width + 1) {
          issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 标签右侧越界`);
        }
        if (item.label.y + item.label.height > plotBounds.y + plotBounds.height + 1) {
          issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 标签底部越界`);
        }
        if (
          cartesian
          && hasPlotBounds
          && chart.chartType !== 'horizontalBar'
          && (series.seriesType === 'bar' || series.seriesType === 'line')
        ) {
          if (!item.shape || !item.shape.transformVerified) {
            issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 缺少可验证的数据点几何`);
          } else {
            const labelCenterX = item.label.x + item.label.width / 2;
            const markCenterX = item.shape.x + item.shape.width / 2;
            const expectedCenterX = boundaryAwareCenterX(markCenterX, item.label.width);
            const centerOffset = labelCenterX - expectedCenterX;
            const pair = {
              seriesIndex,
              dataIndex: item.dataIndex,
              text: item.text,
              label: item.label,
              mark: item.shape,
              labelCenterX,
              markCenterX,
              expectedCenterX,
              centerOffset,
              categorySlotWidth,
              fontSize: Number(item.label.fontSize || 0),
            };
            localLabelPairs.push(pair);
            if (!item.hasGuideLine && Math.abs(centerOffset) > categorySlotWidth * 0.48 + 0.02) {
              issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 标签离开所属类目邻域`);
            }
            if (!(pair.fontSize >= 9)) {
              issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 标签字号低于 9px 或缺少字号证据`);
            }
          }
        }
        if (!cartesian || chart.chartType !== 'horizontalBar' || series.seriesType !== 'bar') return;
        if (!item.shape || !item.shape.transformVerified) {
          issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 横条缺少可验证几何`);
          return;
        }
        const labelCenterX = item.label.x + item.label.width / 2;
        const barLeft = Math.min(item.shape.x, item.shape.x + item.shape.width);
        const barRight = Math.max(item.shape.x, item.shape.x + item.shape.width);
        const barWidth = barRight - barLeft;
        const barCenterX = (barLeft + barRight) / 2;
        const expectedCenterX = boundaryAwareCenterX(barCenterX, item.label.width);
        const labelLeft = item.label.x;
        const labelRight = item.label.x + item.label.width;
        const outsideAtRight = labelLeft >= barRight - 1;
        const outsideAtLeft = labelRight <= barLeft + 1;
        const placement = outsideAtRight || outsideAtLeft ? 'outside-end' : 'inside-end';
        const endGap = placement === 'outside-end'
          ? Math.min(Math.abs(labelLeft - barRight), Math.abs(barLeft - labelRight))
          : Math.min(Math.abs(labelLeft - barLeft), Math.abs(barRight - labelRight));
        const pair = {
          seriesIndex,
          dataIndex: item.dataIndex,
          text: item.text,
          label: item.label,
          bar: item.shape,
          labelCenterX,
          expectedCenterX,
          centerOffset: labelCenterX - expectedCenterX,
          placement,
          endGap: round(endGap),
        };
        barLabelPairs.push(pair);
        if (placement === 'outside-end') {
          if (endGap > 8) issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 横条外侧标签脱离数据末端`);
        } else if (barWidth >= item.label.width) {
          const labelContained = labelLeft >= barLeft - 1 && labelRight <= barRight + 1;
          if (!labelContained) issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 横条内侧标签未完整落在条形内`);
        } else if (Math.abs(labelCenterX - expectedCenterX) > 1) {
          issues.push(`系列 ${seriesIndex} 数据 ${item.dataIndex} 短横条标签脱离数值锚点`);
        }
      });
      if (
        chart.chartType === 'horizontalBar'
        && series.seriesType === 'bar'
        && series.expectedLabelCount > 0
        && barLabelPairs.filter((pair) => pair.seriesIndex === seriesIndex).length !== series.expectedLabelCount
      ) {
        issues.push(`系列 ${seriesIndex} 横条与标签配对数量不一致`);
      }
    });
    const labels = (chart.seriesGeometry || []).flatMap((series, seriesIndex) => (
      (series.items || []).filter((item) => item.label).map((item) => ({
        seriesIndex,
        dataIndex: item.dataIndex,
        text: item.text,
        label: item.label,
      }))
    ));
    for (let leftIndex = 0; leftIndex < labels.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < labels.length; rightIndex += 1) {
        const left = labels[leftIndex];
        const right = labels[rightIndex];
        const overlapWidth = Math.min(left.label.x + left.label.width, right.label.x + right.label.width)
          - Math.max(left.label.x, right.label.x);
        const overlapHeight = Math.min(left.label.y + left.label.height, right.label.y + right.label.height)
          - Math.max(left.label.y, right.label.y);
        if (overlapWidth <= 0.5 || overlapHeight <= 0.5) continue;
        labelOverlapPairs.push({
          left: { seriesIndex: left.seriesIndex, dataIndex: left.dataIndex, text: left.text, label: left.label },
          right: { seriesIndex: right.seriesIndex, dataIndex: right.dataIndex, text: right.text, label: right.label },
          overlapWidth: round(overlapWidth),
          overlapHeight: round(overlapHeight),
        });
      }
    }

    const textLayers = [
      { kind: 'axis', label: '坐标轴文本', items: chart.axisTexts || [] },
      { kind: 'legend', label: '图例文本', items: chart.legendTexts || [] },
      {
        kind: 'series',
        label: '数据标签',
        items: labels.map((item) => ({
          text: item.text,
          seriesIndex: item.seriesIndex,
          dataIndex: item.dataIndex,
          ...item.label,
        })),
      },
    ];
    const textEntries = textLayers.flatMap((layer) => layer.items.map((item) => ({ ...item, layer })));
    textEntries.forEach((entry) => {
      const rect = entry;
      if (!rect.transformVerified) {
        issues.push(`${entry.layer.label} ${entry.text || ''} 缺少全局变换`);
        return;
      }
      const boundaryTolerance = entry.layer.kind === 'series'
        ? 1
        : Math.max(1, Number(rect.fontSize || 0) * 0.55 + 0.5);
      if (rect.x < -boundaryTolerance || rect.y < -boundaryTolerance) issues.push(`${entry.layer.label} ${entry.text || ''} 左侧或顶部越界`);
      if (rect.x + rect.width > width + boundaryTolerance) issues.push(`${entry.layer.label} ${entry.text || ''} 右侧越界`);
      if (rect.y + rect.height > height + boundaryTolerance) issues.push(`${entry.layer.label} ${entry.text || ''} 底部越界`);
      if (!(Number(rect.fontSize) >= 9)) {
        issues.push(`${entry.layer.label} ${entry.text || ''} 字号低于 9px 或缺少字号证据`);
      }
    });
    for (let leftIndex = 0; leftIndex < textEntries.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < textEntries.length; rightIndex += 1) {
        const left = textEntries[leftIndex];
        const right = textEntries[rightIndex];
        const overlapWidth = Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x);
        const overlapHeight = Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y);
        if (overlapWidth <= 0.5 || overlapHeight <= 0.5) continue;
        const layerPair = [left.layer.kind, right.layer.kind].sort().join(':');
        const message = layerPair === 'axis:axis'
          ? '坐标轴文本相交'
          : layerPair === 'axis:legend'
            ? '图例文本与坐标轴文本相交'
            : layerPair === 'axis:series'
              ? '数据标签与坐标轴文本相交'
              : layerPair === 'legend:legend'
                ? '图例文本相交'
                : layerPair === 'legend:series'
                  ? '数据标签与图例文本相交'
                  : '数据标签相交';
        textOverlapPairs.push({
          left: { layer: left.layer.kind, text: left.text, x: left.x, y: left.y, width: left.width, height: left.height },
          right: { layer: right.layer.kind, text: right.text, x: right.x, y: right.y, width: right.width, height: right.height },
          overlapWidth: round(overlapWidth),
          overlapHeight: round(overlapHeight),
        });
        issues.push(`${message}: ${left.text || ''}/${right.text || ''}`);
      }
    }

    const intersection = (left, right) => ({
      width: Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x),
      height: Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y),
    });
    const navigatorTargets = [
      ...(chart.axisTexts || []).map((rect) => ({ kind: 'axis', label: '坐标轴文本', text: rect.text, rect })),
      ...(chart.legendBounds ? [{ kind: 'legend', label: '图例', text: '', rect: chart.legendBounds }] : []),
      ...labels.map((item) => ({ kind: 'series-label', label: '数据标签', text: item.text, rect: item.label })),
      ...(hasPlotBounds ? [{ kind: 'plot', label: '绘图区', text: '', rect: plotBounds }] : []),
      ...(chart.seriesGeometry || []).flatMap((series, seriesIndex) => (
        (series.items || []).filter((item) => item.shape).map((item) => ({
          kind: 'series-mark',
          label: '数据图形',
          text: `${seriesIndex}:${item.dataIndex}`,
          rect: item.shape,
        }))
      )),
    ];
    (chart.navigatorBounds || []).forEach((navigatorRect, navigatorIndex) => {
      navigatorTargets.forEach((target) => {
        const overlap = intersection(navigatorRect, target.rect);
        if (overlap.width <= 0 || overlap.height <= 0) return;
        const pair = {
          navigatorIndex,
          targetKind: target.kind,
          targetText: target.text,
          navigator: navigatorRect,
          target: target.rect,
          overlapWidth: round(overlap.width),
          overlapHeight: round(overlap.height),
        };
        navigatorOverlapPairs.push(pair);
        issues.push(
          `导航器与${target.label}相交: ${target.text || ''} (${pair.overlapWidth}x${pair.overlapHeight})`,
        );
      });
    });
    return {
      issues,
      barLabelPairs,
      localLabelPairs,
      labelOverlapPairs,
      textOverlapPairs,
      navigatorOverlapPairs,
    };
  }

  function validateLabelFontRecovery(compactPairs, expandedPairs, { requireStrictGrowth = true } = {}) {
    const issues = [];
    const expandedByKey = new Map((expandedPairs || []).map((item) => [
      `${item.seriesIndex}:${item.dataIndex}`,
      item,
    ]));
    const pairs = [];
    let strictlyRecovered = false;
    (compactPairs || []).forEach((compact) => {
      const key = `${compact.seriesIndex}:${compact.dataIndex}`;
      const expanded = expandedByKey.get(key);
      if (!expanded) {
        issues.push(`标签 ${key} 放大后缺少同一数据点证据`);
        return;
      }
      pairs.push({ key, compact, expanded });
      const compactFontSize = Number(compact.fontSize || 0);
      const expandedFontSize = Number(expanded.fontSize || 0);
      if (expandedFontSize < compactFontSize) {
        issues.push(`标签 ${key} 放大后字号未恢复`);
      }
      if (expandedFontSize > compactFontSize) strictlyRecovered = true;
    });
    if (requireStrictGrowth && pairs.length > 0 && !strictlyRecovered) {
      issues.push('放大后字号未恢复：没有标签严格增大');
    }
    return { issues, pairs, strictlyRecovered };
  }

  function validateComboSemantics(combo) {
    const issues = [];
    const series = combo?.series || [];
    if (!series.every((item) => item.labelVisible)) issues.push('组合图存在未开启全量数据标签的系列');
    if (!series.filter((item) => item.type === 'bar').every((item) => item.yAxisIndex === 0)) {
      issues.push('组合图柱体存在非左轴系列');
    }
    if (!series.filter((item) => item.type === 'line').every((item) => item.yAxisIndex === 1)) {
      issues.push('组合图折线存在非右轴系列');
    }
    return issues;
  }

  return {
    cartesianChartTypes: [...CARTESIAN_CHART_TYPES],
    toEvidenceRect,
    resolvePlotBounds,
    resolveSemanticFootprint,
    collectSeriesGeometry,
    validateChartGeometry,
    validateLabelFontRecovery,
    validateComboSemantics,
  };
}
