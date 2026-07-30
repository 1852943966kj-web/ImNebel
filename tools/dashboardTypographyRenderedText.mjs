const DEFAULT_TOLERANCE = 1.5;

function recordIdentity(record) {
  return {
    surface: record.surface,
    zoom: record.zoom,
    pageName: record.pageName,
    componentId: record.componentId,
    chartType: record.chartType,
  };
}

function normalizedRect(source) {
  const values = [source?.x, source?.y, source?.width, source?.height].map(Number);
  if (!source || !values.every(Number.isFinite) || values[2] < 0 || values[3] < 0) return null;
  return { x: values[0], y: values[1], width: values[2], height: values[3] };
}

function enabledSeriesLabelIndexes(option) {
  const series = Array.isArray(option?.series) ? option.series : option?.series ? [option.series] : [];
  return series.flatMap((item, ownerIndex) => {
    const data = Array.isArray(item?.data) ? item.data : [];
    const hasLabelCandidate = data.some((datum) => (
      datum !== null
      && datum !== undefined
      && (typeof datum !== 'object' || datum?.label?.show !== false)
    ));
    return item?.label?.show === true && hasLabelCandidate ? [ownerIndex] : [];
  });
}

export function collectRenderedTextBoundsViolations(records, tolerance = DEFAULT_TOLERANCE) {
  return records.flatMap((record) => {
    const identity = recordIdentity(record);
    const measurement = record.renderedTextBounds;
    const canvas = normalizedRect(measurement?.canvasRect);
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
      return [{ ...identity, reason: 'missing-canvas-measurement', measurement: measurement || null }];
    }

    const violations = [];
    const validItems = [];
    const renderedSeriesOwners = new Set(
      (Array.isArray(measurement?.items) ? measurement.items : [])
        .filter((item) => item?.role === 'series')
        .map((item) => Number(item?.ownerIndex))
        .filter(Number.isInteger),
    );
    for (const ownerIndex of enabledSeriesLabelIndexes(record.option)) {
      if (renderedSeriesOwners.has(ownerIndex)) continue;
      violations.push({
        ...identity,
        reason: 'missing-series-text-measurement',
        ownerIndex,
      });
    }
    const canvasRight = canvas.x + canvas.width;
    const canvasBottom = canvas.y + canvas.height;
    for (const item of Array.isArray(measurement?.items) ? measurement.items : []) {
      const rect = normalizedRect(item?.rect);
      if (!rect) {
        violations.push({ ...identity, reason: 'invalid-text-rect', canvas, item });
        continue;
      }
      validItems.push({ item, rect });
      const right = rect.x + rect.width;
      const bottom = rect.y + rect.height;
      if (
        rect.x < canvas.x - tolerance
        || rect.y < canvas.y - tolerance
        || right > canvasRight + tolerance
        || bottom > canvasBottom + tolerance
      ) {
        violations.push({ ...identity, reason: 'text-outside-canvas', canvas, item });
      }
    }

    for (let leftIndex = 0; leftIndex < validItems.length; leftIndex += 1) {
      const left = validItems[leftIndex];
      for (let rightIndex = leftIndex + 1; rightIndex < validItems.length; rightIndex += 1) {
        const right = validItems[rightIndex];
        const overlapWidth = Math.min(left.rect.x + left.rect.width, right.rect.x + right.rect.width)
          - Math.max(left.rect.x, right.rect.x);
        const overlapHeight = Math.min(left.rect.y + left.rect.height, right.rect.y + right.rect.height)
          - Math.max(left.rect.y, right.rect.y);
        if (overlapWidth <= tolerance || overlapHeight <= tolerance) continue;
        violations.push({
          ...identity,
          reason: 'text-overlap',
          first: left.item,
          second: right.item,
          overlap: { width: overlapWidth, height: overlapHeight },
        });
      }
    }
    return violations;
  });
}
