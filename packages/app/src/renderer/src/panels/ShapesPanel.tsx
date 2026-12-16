import { useEffect, useMemo, useRef, useState } from 'react';

import {
  allShapes,
  groupRingsIntoRegions,
  libraryShapeBounds,
  pathFromData,
  populatedCategories,
  regionToRings,
  searchShapeList,
  shapeToOpenPaths,
  shapeToRings,
  type CategoryId,
  type LibraryShape,
  type Point,
} from '@embroider-design/engine';
import { useDocumentStore } from '../state/document-store.js';
import { useCustomShapeStore } from '../state/custom-shape-store.js';
import { useUiStore } from '../state/ui-store.js';
import { askText, confirmAction } from '../components/Dialog.js';
import { MenuButton } from '../components/MenuButton.js';
import { UiIcon } from '../components/UiIcon.js';

/**
 * The shape and icon library.
 *
 * Thumbnails are drawn from the same parsed path data that placement uses, so
 * a thumbnail can never show something different from what gets inserted.
 * That also means no image assets: 200 PNGs would have to be kept in step with
 * 200 path strings by hand, and they would drift.
 *
 * Removing something means two different things here and the panel keeps them
 * apart. A shape the user made can genuinely be deleted. A shipped icon cannot
 * — `CATALOGUE` is compiled into the bundle — so it is hidden, the word the UI
 * uses, with the way back always on screen.
 */

const THUMB_SIZE = 56;
const THUMB_PADDING = 5;

function drawShapeThumbnail(canvas: HTMLCanvasElement, shape: LibraryShape): void {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = THUMB_SIZE * ratio;
  canvas.height = THUMB_SIZE * ratio;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, THUMB_SIZE, THUMB_SIZE);

  const bounds = libraryShapeBounds(shape);
  if (!bounds) return;
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  if (width < 1e-6 || height < 1e-6) return;

  const scale = Math.min(
    (THUMB_SIZE - THUMB_PADDING * 2) / width,
    (THUMB_SIZE - THUMB_PADDING * 2) / height,
  );
  const offsetX = (THUMB_SIZE - width * scale) / 2 - bounds.minX * scale;
  const offsetY = (THUMB_SIZE - height * scale) / 2 - bounds.minY * scale;
  const project = (point: Point): Point => ({
    x: point.x * scale + offsetX,
    y: point.y * scale + offsetY,
  });

  for (const part of shape.parts) {
    const geometry = pathFromData(part.d);
    const colour = part.color ?? '#8ba3c7';
    context.fillStyle = colour;
    // One path per filled region. Even-odd within a region is what makes a
    // counter-ring read as the hole it is rather than filling over the thing
    // it is cut out of; keeping regions apart is what stops two overlapping
    // rings of one part — the three circles of a cloud — from cancelling each
    // other out into a stencil.
    for (const region of groupRingsIntoRegions(shapeToRings(geometry))) {
      context.beginPath();
      for (const ring of regionToRings(region)) {
        ring.forEach((point, index) => {
          const p = project(point);
          if (index === 0) context.moveTo(p.x, p.y);
          else context.lineTo(p.x, p.y);
        });
        context.closePath();
      }
      context.fill('evenodd');
    }
    for (const path of shapeToOpenPaths(geometry)) {
      context.beginPath();
      path.forEach((point, index) => {
        const p = project(point);
        if (index === 0) context.moveTo(p.x, p.y);
        else context.lineTo(p.x, p.y);
      });
      context.strokeStyle = colour;
      context.lineWidth = 1.5;
      context.stroke();
    }
  }
}

function ShapeThumbnail({ shape }: { shape: LibraryShape }): JSX.Element {
  const ref = useRef<HTMLCanvasElement | null>(null);
  // Drawn when scrolled into view: with the traced icons, drawing all 347 at
  // once held up the "All" tab for 0.4 s.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      drawShapeThumbnail(canvas, shape);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [shape]);
  return (
    <canvas
      ref={ref}
      className="shape-thumb"
      style={{ width: THUMB_SIZE, height: THUMB_SIZE }}
      aria-hidden="true"
    />
  );
}

/**
 * What the grid is showing.
 *
 * A collection is not a `CategoryId` and cannot become one — the union is
 * closed and `CATEGORIES` drives it — so the two kinds of grouping are
 * different cases here rather than one widened id.
 */
type Selection =
  | { kind: 'all' }
  | { kind: 'category'; id: CategoryId }
  | { kind: 'collection'; name: string };

function sameSelection(a: Selection, b: Selection): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'category' && b.kind === 'category') return a.id === b.id;
  if (a.kind === 'collection' && b.kind === 'collection') return a.name === b.name;
  return true;
}

const isCustom = (shape: LibraryShape): boolean => shape.category === 'custom';

export function ShapesPanel(): JSX.Element {
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<Selection>({ kind: 'all' });
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const pendingShapeId = useDocumentStore((state) => state.pendingShapeId);
  const setPendingShape = useDocumentStore((state) => state.setPendingShape);

  const customShapes = useCustomShapeStore((state) => state.shapes);
  const hidden = useCustomShapeStore((state) => state.hidden);
  const customLoaded = useCustomShapeStore((state) => state.loaded);
  const customError = useCustomShapeStore((state) => state.error);
  const loadCustom = useCustomShapeStore((state) => state.load);
  const removeCustom = useCustomShapeStore((state) => state.remove);
  const removeMany = useCustomShapeStore((state) => state.removeMany);
  const renameCustom = useCustomShapeStore((state) => state.rename);
  const moveToCollection = useCustomShapeStore((state) => state.moveToCollection);
  const hide = useCustomShapeStore((state) => state.hide);
  const unhideAll = useCustomShapeStore((state) => state.unhideAll);
  const openShapes = useUiStore((state) => state.openShapes);

  useEffect(() => {
    if (!customLoaded) void loadCustom();
  }, [customLoaded, loadCustom]);

  /**
   * The user's shapes sit at the front of the pool, so a search that matches
   * both finds theirs first — they named it, so they are looking for it.
   *
   * Hiding applies to the shipped catalogue only. A saved shape has a real
   * delete, and offering two ways to make one disappear would leave the user
   * guessing which of them they used.
   */
  const pool = useMemo(
    () => [...customShapes, ...allShapes().filter((shape) => !hidden.has(shape.id))],
    [customShapes, hidden],
  );

  const collections = useMemo(() => {
    const names = new Set<string>();
    for (const shape of customShapes) if (shape.collection) names.add(shape.collection);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [customShapes]);

  const looseCustomCount = useMemo(
    () => customShapes.filter((shape) => !shape.collection).length,
    [customShapes],
  );

  const results = useMemo(() => {
    if (query.trim()) {
      // A search spans everything: someone typing "pumpkin" while the Basic
      // category happens to be selected wants the pumpkin, not nothing.
      return searchShapeList(pool, query);
    }
    if (selection.kind === 'all') return pool;
    if (selection.kind === 'collection') {
      return pool.filter((shape) => shape.collection === selection.name);
    }
    if (selection.id === 'custom') {
      return pool.filter((shape) => isCustom(shape) && !shape.collection);
    }
    return pool.filter((shape) => shape.category === selection.id);
  }, [query, selection, pool]);

  /**
   * Shipped categories that still have something in them.
   *
   * Counted over the pool rather than taken from `populatedCategories()` alone,
   * because that is computed once over `CATALOGUE` and knows nothing about
   * hiding — hide every pumpkin and the Halloween chip would still be there,
   * leading to an empty grid.
   */
  const categories = useMemo(() => {
    const counts = new Map<CategoryId, number>();
    for (const shape of pool) counts.set(shape.category, (counts.get(shape.category) ?? 0) + 1);
    return populatedCategories().filter(
      (entry) => entry.id !== 'custom' && (counts.get(entry.id) ?? 0) > 0,
    );
  }, [pool]);

  const pickedShapes = useMemo(
    () => pool.filter((shape) => picked.has(shape.id)),
    [pool, picked],
  );
  const pickedCustom = pickedShapes.filter(isCustom);
  const pickedShipped = pickedShapes.filter((shape) => !isCustom(shape));

  const stopSelecting = (): void => {
    setSelecting(false);
    setPicked(new Set());
  };

  const toggle = (id: string): void =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const deletePicked = async (): Promise<void> => {
    if (pickedCustom.length === 0) return;
    const sure = await confirmAction({
      title: `Delete ${pickedCustom.length} shape${pickedCustom.length === 1 ? '' : 's'}?`,
      message:
        'They are removed from your library for good. Designs that already used them keep ' +
        'their own copy and are not affected.',
      confirm: 'Delete',
      danger: true,
    });
    if (!sure) return;
    void removeMany(pickedCustom.map((shape) => shape.id));
    stopSelecting();
  };

  const hidePicked = (): void => {
    if (pickedShipped.length === 0) return;
    void hide(pickedShipped.map((shape) => shape.id));
    stopSelecting();
  };

  const movePicked = async (): Promise<void> => {
    if (pickedCustom.length === 0) return;
    const answer = await askText({
      title: `Move ${pickedCustom.length} shape${pickedCustom.length === 1 ? '' : 's'}`,
      message: 'Leave the name empty to take them out of any collection.',
      label: 'Collection',
      initial: pickedCustom[0].collection ?? '',
      confirm: 'Move',
    });
    if (answer === null) return;
    void moveToCollection(pickedCustom.map((shape) => shape.id), answer.trim() || null);
    stopSelecting();
  };

  const deleteCollection = async (name: string): Promise<void> => {
    const doomed = customShapes.filter((shape) => shape.collection === name);
    if (doomed.length === 0) return;
    const sure = await confirmAction({
      title: `Delete the “${name}” collection?`,
      message:
        `All ${doomed.length} shape${doomed.length === 1 ? '' : 's'} in it are removed for good. ` +
        'Designs that already used them are not affected.',
      confirm: 'Delete collection',
      danger: true,
    });
    if (!sure) return;
    void removeMany(doomed.map((shape) => shape.id));
    setSelection({ kind: 'all' });
  };

  const renameShape = async (shape: LibraryShape): Promise<void> => {
    const next = await askText({ title: 'Rename shape', initial: shape.name, confirm: 'Rename' });
    if (next !== null && next.trim()) void renameCustom(shape.id, next.trim());
  };

  const deleteShape = async (shape: LibraryShape): Promise<void> => {
    // Designs that already used it keep their own copy of the geometry, so
    // this only removes it from the library.
    const sure = await confirmAction({
      title: `Delete “${shape.name}”?`,
      message: 'It is removed from your shapes. Designs that already used it are not affected.',
      confirm: 'Delete',
      danger: true,
    });
    if (sure) void removeCustom(shape.id);
  };

  const chip = (label: string, value: Selection, key: string): JSX.Element => (
    <button
      key={key}
      type="button"
      className={sameSelection(selection, value) ? 'chip chip-active' : 'chip'}
      onClick={() => setSelection(value)}
    >
      {label}
    </button>
  );

  return (
    <div className="panel shapes-panel">
      <input
        type="search"
        className="shape-search"
        placeholder={`Search ${pool.length} shapes and icons…`}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label="Search shapes"
      />

      {!query.trim() && (
        <div className="shape-categories">
          {chip('All', { kind: 'all' }, 'all')}
          {categories.map((entry) => chip(entry.name, { kind: 'category', id: entry.id }, entry.id))}
          {collections.map((name) =>
            chip(name, { kind: 'collection', name }, `collection:${name}`),
          )}
          {looseCustomCount > 0 &&
            chip('My shapes', { kind: 'category', id: 'custom' }, 'custom')}
        </div>
      )}

      {customError && <p className="warn small">{customError}</p>}

      {selection.kind === 'collection' && !query.trim() && (
        <p className="muted small">
          {results.length} in “{selection.name}”.{' '}
          <button
            type="button"
            className="link"
            onClick={() => void deleteCollection(selection.name)}
          >
            Delete this collection
          </button>
        </p>
      )}

      {selection.kind === 'category' &&
        selection.id === 'custom' &&
        looseCustomCount === 0 && (
          <p className="muted small">
            Nothing saved yet. Select shapes on the hoop and use Shape tools ▸ Save as a shape, or
            import a sheet of icons from Picture.
          </p>
        )}

      {pendingShapeId && !selecting && (
        <p className="hint hint-active">
          Click the canvas to place it, or drag to set its size.{' '}
          <button type="button" className="link" onClick={() => setPendingShape(null)}>
            Cancel
          </button>
        </p>
      )}

      {selecting ? (
        <div className="selection-bar">
          <span>
            {picked.size} selected
            {pickedShipped.length > 0 && pickedCustom.length > 0 && (
              <span className="muted"> ({pickedCustom.length} saved)</span>
            )}
          </span>
          {pickedCustom.length > 0 && (
            <>
              <button type="button" className="link" onClick={() => void deletePicked()}>
                Delete {pickedCustom.length}
              </button>
              <button type="button" className="link" onClick={() => void movePicked()}>
                Move to…
              </button>
            </>
          )}
          {pickedShipped.length > 0 && (
            <button type="button" className="link" onClick={hidePicked}>
              Hide {pickedShipped.length}
            </button>
          )}
          <button type="button" className="link" onClick={stopSelecting}>
            Cancel
          </button>
        </div>
      ) : (
        results.length > 0 && (
          <div className="selection-bar">
            <button
              type="button"
              className="link"
              onClick={() => {
                setSelecting(true);
                setPendingShape(null);
              }}
            >
              Select
            </button>
          </div>
        )
      )}

      {results.length === 0 ? (
        <p className="empty">
          {query.trim() ? `Nothing matches “${query.trim()}”.` : 'Nothing here.'}
        </p>
      ) : (
        <div className="shape-grid">
          {results.map((shape) => (
            <div key={shape.id} className="shape-card-wrap">
              <button
                type="button"
                className={
                  (selecting ? picked.has(shape.id) : pendingShapeId === shape.id)
                    ? 'shape-card shape-card-active'
                    : 'shape-card'
                }
                title={
                  selecting
                    ? shape.name
                    : `${shape.name}${shape.parts.length > 1 ? ` — ${shape.parts.length} parts` : ''}${
                        shape.recommendedMm ? ` · sews best from ${shape.recommendedMm} mm` : ''
                      }`
                }
                aria-pressed={selecting ? picked.has(shape.id) : undefined}
                onClick={() =>
                  selecting
                    ? toggle(shape.id)
                    : setPendingShape(pendingShapeId === shape.id ? null : shape.id)
                }
              >
                <ShapeThumbnail shape={shape} />
                <span className="shape-name">{shape.name}</span>
                {shape.parts.length > 1 && (
                  <span className="shape-parts" title="Placed as a group you can move as one">
                    {shape.parts.length}
                  </span>
                )}
              </button>
              {!selecting && (
                <span className="shape-card-tools">
                  <MenuButton
                    label={`More for ${shape.name}`}
                    align="end"
                    items={
                      isCustom(shape)
                        ? [
                            { label: 'Rename…', onSelect: () => void renameShape(shape) },
                            { label: 'Delete…', danger: true, onSelect: () => void deleteShape(shape) },
                          ]
                        : [
                            {
                              label: 'Hide',
                              hint: 'Can be shown again',
                              onSelect: () => void hide([shape.id]),
                            },
                          ]
                    }
                  >
                    <UiIcon name="more" size={16} />
                  </MenuButton>
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {hidden.size > 0 && (
        <p className="muted small">
          {hidden.size} icon{hidden.size === 1 ? '' : 's'} hidden.{' '}
          <button type="button" className="link" onClick={() => void unhideAll()}>
            Show them again
          </button>
        </p>
      )}

      <p className="hint">
        Click a shape, then click or drag on the hoop to place it. Multi-part icons arrive as a
        group with their colours set — Ctrl+Shift+G splits one apart.
      </p>

      <button type="button" className="wide" onClick={() => openShapes('install')}>
        <UiIcon name="package" size={18} /> Install a shape or font collection…
      </button>
    </div>
  );
}
