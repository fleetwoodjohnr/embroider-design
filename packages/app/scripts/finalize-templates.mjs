// Shared by the generator and the review command for an existing trace.
export function finalize(engine, shape) {
  const groups = shape.parts.map((p) =>
    engine.groupRingsIntoRegions(engine.shapeToRings(engine.pathFromData(p.d))),
  );
  const fitted = engine.recoverFacets(groups);
  if (fitted === groups) return shape;
  return {
    ...shape,
    parts: shape.parts.map((p, i) => ({
      ...p,
      d: engine.pathDataFromRings(fitted[i].flatMap((r) => [r.outer, ...r.holes])),
    })),
  };
}
