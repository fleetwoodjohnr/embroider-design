import { useState } from 'react';
import {
  FORMATS,
  unitsToMm,
  writePattern,
  type CompileResult,
  type FormatId,
} from '@embroider-design/engine';
import { useDocumentStore } from '../state/document-store.js';
import { useUiStore } from '../state/ui-store.js';
import { CheckboxField } from './controls.js';
import { Modal } from './Dialog.js';
import { StitchCheck, stitchCheckSummary } from './StitchCheck.js';
import { toast } from './Toast.js';
import { UiIcon } from './UiIcon.js';

/**
 * Export, asked the way people think about it: which machine do you have?
 *
 * Nobody should need to know that a Janome wants JEF. The format list is
 * still one click away under More options, for anyone who does.
 */

const MACHINES: { id: string; label: string; format: FormatId }[] = [
  { id: 'brother', label: 'Brother, Baby Lock or Bernina Deco', format: 'pes' },
  { id: 'janome', label: 'Janome, Elna or Kenmore', format: 'jef' },
  { id: 'husqvarna', label: 'Husqvarna Viking or Pfaff', format: 'vp3' },
  { id: 'singer', label: 'Singer', format: 'xxx' },
  { id: 'melco', label: 'Melco or Bernina', format: 'exp' },
  { id: 'tajima', label: 'Tajima or another commercial machine', format: 'dst' },
];

const MACHINE_KEY = 'embroider-design-machine';

function savedMachine(): string {
  try {
    return window.localStorage.getItem(MACHINE_KEY) ?? 'brother';
  } catch {
    return 'brother';
  }
}

function formatDuration(minutes: number): string {
  if (minutes < 1) return 'under a minute';
  const whole = Math.round(minutes);
  if (whole < 60) return `${whole} min`;
  return `${Math.floor(whole / 60)} h ${whole % 60} min`;
}

export function ExportDialog({ compiled }: { compiled: CompileResult | null }): JSX.Element {
  const open = useUiStore((state) => state.exportOpen);
  const setOpen = useUiStore((state) => state.setExportOpen);
  const name = useDocumentStore((state) => state.document.name);
  const [machine, setMachine] = useState(savedMachine);
  const [center, setCenter] = useState(true);
  const [busy, setBusy] = useState(false);

  const chosen = MACHINES.find((entry) => entry.id === machine) ?? MACHINES[0];
  const empty = !compiled || compiled.totalStitches === 0;
  const summary = stitchCheckSummary(compiled);

  const chooseMachine = (id: string): void => {
    setMachine(id);
    try {
      window.localStorage.setItem(MACHINE_KEY, id);
    } catch {
      // Not remembering the machine is harmless.
    }
  };

  const exportAs = async (id: FormatId): Promise<void> => {
    if (!compiled || empty) return;
    const format = FORMATS.find((entry) => entry.id === id);
    if (!format) return;
    setBusy(true);
    try {
      const data = writePattern(compiled.pattern, id, { center, name });
      const saved = await window.embroider.exportPattern(
        {
          suggestedName: `${name || 'design'}${format.extension}`,
          extension: format.extension,
          formatName: format.name,
        },
        data,
      );
      if (saved) {
        toast(
          `Saved ${format.name} (${(data.length / 1024).toFixed(0)} KB) to ${saved}`,
          'success',
        );
        setOpen(false);
      }
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : `Could not write ${format.name}`, 'warn');
    } finally {
      setBusy(false);
    }
  };

  const format = FORMATS.find((entry) => entry.id === chosen.format) ?? FORMATS[0];

  return (
    <Modal
      open={open}
      title="Export for your machine"
      onClose={() => setOpen(false)}
      wide
      footer={
        <>
          <button type="button" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={empty || busy}
            onClick={() => void exportAs(format.id)}
          >
            <UiIcon name="export" size={18} />
            {busy ? 'Saving…' : `Save ${format.extension.slice(1).toUpperCase()} file`}
          </button>
        </>
      }
    >
      <div className="export-layout">
        <section>
          <h3>Your machine</h3>
          <div className="machine-list" role="radiogroup" aria-label="Machine brand">
            {MACHINES.map((entry) => (
              <label
                key={entry.id}
                className={
                  entry.id === machine ? 'machine-option machine-active' : 'machine-option'
                }
              >
                <input
                  type="radio"
                  name="machine"
                  checked={entry.id === machine}
                  onChange={() => chooseMachine(entry.id)}
                />
                <UiIcon name="machine" size={18} />
                <span>{entry.label}</span>
                <span className="format-ext">{entry.format.toUpperCase()}</span>
              </label>
            ))}
          </div>
          <p className="muted small">
            {format.description}
            {!format.storesColor && ' Colours are not stored — note them down before you sew.'}
          </p>
          <details className="more-options">
            <summary>More options</summary>
            <CheckboxField
              label="Centre on the machine origin"
              hint="What machines expect — leave this on"
              checked={center}
              onChange={setCenter}
            />
            <div className="format-list">
              {FORMATS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  disabled={empty || busy}
                  onClick={() => void exportAs(entry.id)}
                >
                  Save as {entry.name} ({entry.extension})
                </button>
              ))}
            </div>
          </details>
        </section>

        <section>
          <h3 className={summary.ready ? 'ok' : 'warn'}>{summary.label}</h3>
          <StitchCheck result={compiled} />
          {!empty && compiled && (
            <dl className="stat-grid">
              <dt>Stitches</dt>
              <dd>{compiled.totalStitches.toLocaleString()}</dd>
              <dt>Thread changes</dt>
              <dd>{Math.max(0, compiled.colorBlocks - 1)}</dd>
              <dt>Size</dt>
              <dd>
                {compiled.bounds
                  ? `${unitsToMm(compiled.bounds.maxX - compiled.bounds.minX).toFixed(1)} × ${unitsToMm(
                      compiled.bounds.maxY - compiled.bounds.minY,
                    ).toFixed(1)} mm`
                  : '—'}
              </dd>
              <dt>Thread path</dt>
              <dd>{compiled.quality.threadMetres?.toFixed(2)} m</dd>
              <dt>Jumps / trims</dt>
              <dd>
                {compiled.quality.jumps} / {compiled.quality.trims}
              </dd>
              <dt>Sewing time</dt>
              <dd>about {formatDuration(compiled.estimatedMinutes)}</dd>
            </dl>
          )}
          <p className="muted small">
            Copy the file to a USB stick (FAT32), in its top folder, and load it on the machine.
            Always sew a test on scrap fabric with the same stabiliser first.
          </p>
        </section>
      </div>
    </Modal>
  );
}
