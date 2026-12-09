import { useUiStore } from '../state/ui-store.js';
import { Modal } from './Dialog.js';

const MOD = navigator.platform.toLowerCase().startsWith('mac') ? '⌘' : 'Ctrl';

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Files',
    keys: [
      [`${MOD}+N`, 'New design'],
      [`${MOD}+O`, 'Open a design'],
      [`${MOD}+S`, 'Save'],
      [`${MOD}+I`, 'Turn a picture into stitches'],
      [`${MOD}+E`, 'Export for your machine'],
    ],
  },
  {
    title: 'Drawing',
    keys: [
      ['V', 'Select and move'],
      ['R / E / P / S', 'Rectangle, ellipse, polygon, star'],
      ['L / F', 'Line, freehand'],
      ['T', 'Text'],
      ['Esc', 'Back to select, clear the selection'],
    ],
  },
  {
    title: 'Editing',
    keys: [
      [`${MOD}+Z`, 'Undo'],
      [`${MOD}+Shift+Z`, 'Redo'],
      [`${MOD}+D`, 'Duplicate'],
      ['Delete', 'Delete the selection'],
      ['Arrow keys', 'Nudge 0.5 mm (Shift: 5 mm)'],
      [`${MOD}+G`, 'Group (Shift: ungroup)'],
      [`${MOD}+A`, 'Select everything'],
    ],
  },
  {
    title: 'View',
    keys: [
      [`${MOD}+P`, 'Switch between design and stitches'],
      [`${MOD}+0`, 'Fit the hoop in the window'],
      [`${MOD}++ / ${MOD}+−`, 'Zoom in and out'],
      ['Space + drag', 'Pan'],
      ['? or F1', 'This list'],
    ],
  },
];

export function ShortcutsDialog(): JSX.Element {
  const open = useUiStore((state) => state.shortcutsOpen);
  const setOpen = useUiStore((state) => state.setShortcutsOpen);
  return (
    <Modal open={open} title="Keyboard shortcuts" onClose={() => setOpen(false)} wide>
      <div className="shortcut-groups">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <dl className="shortcut-list">
              {group.keys.map(([key, action]) => (
                <div key={key}>
                  <dt>
                    <kbd>{key}</kbd>
                  </dt>
                  <dd>{action}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
