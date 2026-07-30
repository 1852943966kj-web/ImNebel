export function createChartPointMapper(hostRect, logicalSize) {
  const logicalWidth = Math.max(1, Number(logicalSize?.width || hostRect?.width || 1));
  const logicalHeight = Math.max(1, Number(logicalSize?.height || hostRect?.height || 1));
  const scaleX = Number(hostRect?.width || logicalWidth) / logicalWidth;
  const scaleY = Number(hostRect?.height || logicalHeight) / logicalHeight;
  return {
    scaleX,
    scaleY,
    localToClient(point) {
      return {
        x: Number(hostRect?.left || 0) + Number(point?.x || 0) * scaleX,
        y: Number(hostRect?.top || 0) + Number(point?.y || 0) * scaleY,
      };
    },
    clientToLocal(point) {
      return {
        x: (Number(point?.x || 0) - Number(hostRect?.left || 0)) / scaleX,
        y: (Number(point?.y || 0) - Number(hostRect?.top || 0)) / scaleY,
      };
    },
  };
}
