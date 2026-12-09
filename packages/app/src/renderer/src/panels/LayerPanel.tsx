import { threadToHex, type CompileResult, type Layer } from '@embroider-design/engine';
import { useDocumentStore } from '../state/document-store.js';
import { MenuButton } from '../components/MenuButton.js';
import { UiIcon } from '../components/UiIcon.js';

/**
 * The layer stack.
 *
 * Order is not cosmetic here — it is the order the machine sews in, so the
 * list reads bottom-of-the-stack-last, and each row shows what the layer
 * actually compiled to. A layer that silently produced nothing is the single
 * most confusing thing an embroidery editor can do, so it says so.
 */

const KIND_LABEL: Record<Layer['kind'], string> = {
  shape: 'Shape',
  text: 'Lettering',
  image: 'From a picture',
  stitch: 'Machine file',
};

/** The engine's stitch names, as the inspector words them. */
const TYPE_LABEL: Record<string, string> = {
  fill: 'fill',
  satin: 'satin',
  running: 'outline',
  bean: 'bold outline',
};

interface LayerPanelProps {
  compiled: CompileResult | null;
}

export function LayerPanel({ compiled }: LayerPanelProps): JSX.Element {
  const layers = useDocumentStore((state) => state.document.layers);
  const selectedLayerIds = useDocumentStore((state) => state.selectedLayerIds);
  const selectLayer = useDocumentStore((state) => state.selectLayer);
  const selectAll = useDocumentStore((state) => state.selectAll);
  const clearSelection = useDocumentStore((state) => state.clearSelection);
  const groupSelection = useDocumentStore((state) => state.groupSelection);
  const ungroupSelection = useDocumentStore((state) => state.ungroupSelection);
  const updateLayer = useDocumentStore((state) => state.updateLayer);
  const removeLayer = useDocumentStore((state) => state.removeLayer);
  const duplicateLayer = useDocumentStore((state) => state.duplicateLayer);
  const moveLayer = useDocumentStore((state) => state.moveLayer);

  const selected = new Set(selectedLayerIds);
  const selectedGroups = new Set(
    layers.filter((layer) => selected.has(layer.id) && layer.groupId).map((layer) => layer.groupId),
  );

  if (layers.length === 0) {
    return (
      <div className="panel-empty">
        <p>No layers yet.</p>
        <p className="muted">
          Add a picture, a shape or some lettering and it appears here, in the order it will be
          sewn.
        </p>
      </div>
    );
  }

  return (
    <div className="layer-list">
      <div className="layer-toolbar">
        <span className="muted">
          {selected.size > 0
            ? `${selected.size} of ${layers.length} selected`
            : `${layers.length} layer${layers.length === 1 ? '' : 's'}`}
        </span>
        <span className="grow" />
        <button type="button" onClick={selectAll} title="Select all layers (Ctrl+A)">
          All
        </button>
        <button
          type="button"
          onClick={clearSelection}
          disabled={selected.size === 0}
          title="Deselect (Ctrl+Shift+A)"
        >
          None
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={groupSelection}
          disabled={selected.size < 2}
          title="Group so they move as one (Ctrl+G)"
          aria-label="Group"
        >
          <UiIcon name="group" size={18} />
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={ungroupSelection}
          disabled={selectedGroups.size === 0}
          title="Split the group apart (Ctrl+Shift+G)"
          aria-label="Ungroup"
        >
          <UiIcon name="ungroup" size={18} />
        </button>
      </div>

      <p className="muted small layer-order-note">
        <UiIcon name="needle" size={14} /> Sewn from the bottom of the list up.
      </p>

      {/* Last sewn at the bottom of the list, like the stack it represents. */}
      {[...layers].reverse().map((layer, reverseIndex) => {
        const index = layers.length - 1 - reverseIndex;
        const result = compiled?.layers.find((entry) => entry.layerId === layer.id);
        const isSelected = selected.has(layer.id);
        const grouped = layer.groupId !== undefined;
        const classes = ['layer-row'];
        if (isSelected) classes.push('layer-row-selected');
        if (grouped) classes.push('layer-row-grouped');
        return (
          <div
            key={layer.id}
            className={classes.join(' ')}
            onClick={(event) =>
              selectLayer(layer.id, {
                additive: event.ctrlKey || event.metaKey,
                range: event.shiftKey,
              })
            }
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') selectLayer(layer.id);
            }}
          >
            {grouped && (
              <span className="group-mark" title="Part of a group — selecting one selects all" />
            )}
            <button
              type="button"
              className="icon-button"
              title={layer.visible ? 'Hide (it will not be sewn)' : 'Show'}
              aria-label={layer.visible ? 'Hide' : 'Show'}
              onClick={(event) => {
                event.stopPropagation();
                updateLayer(layer.id, { visible: !layer.visible });
              }}
            >
              <UiIcon name={layer.visible ? 'eye' : 'eye-off'} size={18} />
            </button>
            <span className="swatch" style={{ background: threadToHex(layer.thread) }} />
            <div className="layer-main">
              <input
                className="layer-name"
                value={layer.name}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => updateLayer(layer.id, { name: event.target.value })}
              />
              <span className="layer-meta">
                {KIND_LABEL[layer.kind]}
                {result && !result.skipped && (
                  <>
                    {' · '}
                    {summariseTypes(result.types)}
                    {' · '}
                    {result.stitchCount.toLocaleString()} stitches
                  </>
                )}
                {result?.skipped && layer.visible && (
                  <span className="warn"> · nothing to sew</span>
                )}
                {!layer.visible && ' · hidden'}
              </span>
            </div>
            <div className="layer-actions">
              <button
                type="button"
                className={layer.locked ? 'icon-button tool-active' : 'icon-button'}
                title={layer.locked ? 'Unlock' : 'Lock, so it cannot be moved by accident'}
                aria-label={layer.locked ? 'Unlock' : 'Lock'}
                onClick={(event) => {
                  event.stopPropagation();
                  updateLayer(layer.id, { locked: !layer.locked });
                }}
              >
                <UiIcon name={layer.locked ? 'lock' : 'unlock'} size={18} />
              </button>
              <MenuButton
                label={`More for ${layer.name}`}
                align="end"
                items={[
                  { label: 'Duplicate', hint: 'Ctrl+D', onSelect: () => duplicateLayer(layer.id) },
                  {
                    label: 'Sew later',
                    disabled: index === layers.length - 1,
                    onSelect: () => moveLayer(layer.id, 1),
                  },
                  {
                    label: 'Sew earlier',
                    disabled: index === 0,
                    onSelect: () => moveLayer(layer.id, -1),
                  },
                  'separator',
                  { label: 'Delete', hint: 'Del', danger: true, onSelect: () => removeLayer(layer.id) },
                ]}
              >
                <UiIcon name="more" size={18} />
              </MenuButton>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function summariseTypes(types: readonly string[]): string {
  if (types.length === 0) return '—';
  const counts = new Map<string, number>();
  for (const type of types) counts.set(type, (counts.get(type) ?? 0) + 1);
  return [...counts.entries()]
    .map(([type, count]) => {
      const label = TYPE_LABEL[type] ?? type;
      return count > 1 ? `${count}× ${label}` : label;
    })
    .join(', ');
}
