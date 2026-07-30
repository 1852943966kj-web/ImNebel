function finitePositiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function nonNegativeInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

export function projectCartesianLabelLayoutEvidence(option) {
  const layout = option?.__dashboardCartesianLabelLayout;
  if (!layout || typeof layout !== 'object') return { labelLayoutApplicable: false };
  const placements = Array.isArray(layout.placements) ? layout.placements : [];
  const guideByLabelId = Object.fromEntries(
    placements
      .filter((placement) => String(placement?.id || '').trim())
      .map((placement) => [String(placement.id), Boolean(placement.guide)]),
  );
  const projectedPlacements = placements
    .filter((placement) => String(placement?.id || '').trim())
    .map((placement) => ({
      id: String(placement.id),
      candidate: String(placement.candidate || ''),
      displacedByCollision: placement.displacedByCollision === true,
      guide: placement.guide || null,
      bounds: placement.bounds || null,
    }));

  return {
    labelLayoutApplicable: true,
    logicalWidth: finitePositiveNumber(layout.logicalWidth),
    logicalHeight: finitePositiveNumber(layout.logicalHeight),
    labelLayoutSignature: String(layout.signature || '').trim(),
    labelLayoutComplete: layout.complete === true,
    labelCount: placements.length,
    overlapCount: nonNegativeInteger(layout.overlapCount),
    guideCount: nonNegativeInteger(layout.guideCount),
    guideByLabelId,
    placements: projectedPlacements,
    displacedLabelIds: projectedPlacements
      .filter((placement) => placement.displacedByCollision)
      .map((placement) => placement.id),
    guidedLabelIds: projectedPlacements
      .filter((placement) => placement.guide)
      .map((placement) => placement.id),
    maximumVisibleCount: nonNegativeInteger(layout.maximumVisibleCount),
    geometryMaximumVisibleCount: nonNegativeInteger(layout.geometryMaximumVisibleCount),
    capacityLimitReason: String(layout.capacityLimitReason || ''),
    capacityLimitSource: String(layout.capacityLimitSource || ''),
    windowMaximal: layout.windowMaximal === true,
    nextLargerWindowComplete: layout.nextLargerWindowComplete === null
      ? null
      : layout.nextLargerWindowComplete === true,
  };
}
