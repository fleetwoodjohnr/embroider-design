import { HOOP_PRESETS } from '@embroider-design/engine';
import { useDocumentStore } from '../state/document-store.js';
import { addTextInHoop } from '../state/shape-actions.js';
import { useUiStore } from '../state/ui-store.js';
import { SelectField } from './controls.js';
import { BrandMark, UiIcon, type UiIconName } from './UiIcon.js';

/**
 * What a new design opens on: the four ways to begin, in plain words, with
 * the hoop chosen up front because every size check depends on it.
 */

export function StartScreen({
  onOpenDesign,
  onOpenMachineFile,
}: {
  onOpenDesign(): void;
  onOpenMachineFile(): void;
}): JSX.Element {
  const hoop = useDocumentStore((state) => state.document.hoop);
  const setHoop = useDocumentStore((state) => state.setHoop);
  const openPicture = useUiStore((state) => state.openPicture);
  const openShapes = useUiStore((state) => state.openShapes);
  const setStartOpen = useUiStore((state) => state.setStartOpen);

  const cards: { icon: UiIconName; title: string; text: string; action(): void }[] = [
    {
      icon: 'image',
      title: 'Turn a picture into stitches',
      text: 'A logo, drawing or clip-art — PNG, JPEG, SVG and more.',
      action: () => openPicture('design'),
    },
    {
      icon: 'shapes',
      title: 'Add a shape or icon',
      text: 'Hearts, stars, frames and hundreds of ready-made icons.',
      action: () => openShapes('library'),
    },
    {
      icon: 'text',
      title: 'Add lettering',
      text: 'Names and monograms in any installed font.',
      action: () => {
        void addTextInHoop();
        setStartOpen(false);
      },
    },
    {
      icon: 'folder',
      title: 'Open a design',
      text: 'Carry on with a saved .embd design.',
      action: onOpenDesign,
    },
  ];

  return (
    <div className="start-screen">
      <div className="start-card">
        <header className="start-header">
          <BrandMark size={56} />
          <div>
            <h1>What would you like to make?</h1>
            <p className="muted">Pick a starting point. You can mix all of them in one design.</p>
          </div>
          <button
            type="button"
            className="icon-button start-close"
            aria-label="Close and start with an empty hoop"
            title="Start with an empty hoop"
            onClick={() => setStartOpen(false)}
          >
            <UiIcon name="close" />
          </button>
        </header>

        <div className="start-grid">
          {cards.map((card) => (
            <button key={card.title} type="button" className="start-option" onClick={card.action}>
              <span className="start-icon">
                <UiIcon name={card.icon} size={28} />
              </span>
              <strong>{card.title}</strong>
              <span>{card.text}</span>
            </button>
          ))}
        </div>

        <footer className="start-footer">
          <SelectField
            label="Hoop"
            value={hoop.id}
            options={HOOP_PRESETS.map((preset) => ({
              value: preset.id,
              label: preset.machine ? `${preset.name} — ${preset.machine}` : preset.name,
            }))}
            onChange={(id) => {
              const preset = HOOP_PRESETS.find((entry) => entry.id === id);
              if (preset) setHoop(preset);
            }}
          />
          <button type="button" className="link-button" onClick={onOpenMachineFile}>
            <UiIcon name="file" size={16} /> Open a machine file (PES, DST, JEF…)
          </button>
        </footer>
      </div>
    </div>
  );
}
