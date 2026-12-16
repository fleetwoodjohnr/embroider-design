import { useState } from 'react';
import {
  createTextLayer,
  type BoundingBox,
  hoopSizeUnits,
  textToRings,
  geometry,
  type RgbaImage,
} from '@embroider-design/engine';
import { useFontStore } from '../state/font-store.js';
import { useDocumentStore } from '../state/document-store.js';

/**
 * Editable lettering from a picture. With `target` — where the trace found a
 * line of letters — the text is sized and placed over them, and `onReplace`
 * drops the traced letters from the import, so the words sew once.
 */
export function LetteringImport({
  image,
  widthMm,
  target,
  onReplace,
}: {
  image: RgbaImage;
  widthMm: number;
  target: BoundingBox | null;
  onReplace: () => void;
}) {
  const [text, setText] = useState('');
  const [replace, setReplace] = useState(true);
  const [path, setPath] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const catalog = useFontStore((s) => s.catalog);
  const add = useDocumentStore((s) => s.addLayers);
  async function read(custom: boolean) {
    setBusy(true);
    setStatus('Reading locally…');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d')!;
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
        0,
        0,
      );
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, image.width, image.height);
      const blob = await new Promise<Blob>((ok, fail) =>
        canvas.toBlob((b) => (b ? ok(b) : fail())),
      );
      const r = await window.embroider.recognizeLettering(
        new Uint8Array(await blob.arrayBuffer()),
        custom,
      );
      if (r) {
        setText(r.text);
        setStatus(
          r.text
            ? 'Confidence ' + Math.round(r.confidence) + '%. Check every character.'
            : 'No text found. Enter text below.',
        );
      } else setStatus('');
    } catch {
      setStatus('Could not read lettering. Enter it manually or keep the original outlines.');
    } finally {
      setBusy(false);
    }
  }
  async function rebuild() {
    const entry = catalog.find((f) => f.path === path);
    if (!entry) return;
    const font = await useFontStore.getState().ensureLoaded(path);
    if (!font) {
      setStatus('Font unavailable. Choose another.');
      return;
    }
    const measure = (size: number) => textToRings(font, text, { size });
    const initial = measure(100);
    if (initial.layout.missing.length) {
      setStatus('Missing glyphs ' + initial.layout.missing.join(' '));
      return;
    }
    const box = geometry.boundingBoxOfMany(initial.rings);
    if (!box) return;
    const over = replace && target;
    const goal = over ? target.maxX - target.minX : widthMm * 10;
    const size = (100 * goal) / Math.max(1, box.maxX - box.minX);
    const b = geometry.boundingBoxOfMany(measure(size).rings);
    if (!b) return;
    const doc = useDocumentStore.getState().document;
    const hoop = hoopSizeUnits(doc.hoop, doc.hoopOrientation);
    // Centre the text on the traced letters, or on the hoop.
    const centre = over
      ? { x: (target.minX + target.maxX) / 2, y: (target.minY + target.maxY) / 2 }
      : { x: hoop.width / 2, y: hoop.height / 2 };
    add([
      createTextLayer(
        text,
        { path, family: entry.family, postScriptName: entry.postScriptName },
        size,
        { origin: { x: centre.x - (b.minX + b.maxX) / 2, y: centre.y - (b.minY + b.maxY) / 2 } },
      ),
    ]);
    if (over) onReplace();
    setStatus(
      over
        ? 'Editable lettering added in place of the traced letters, which this import now leaves out. Adjust spacing in Properties.'
        : 'Editable lettering added. Adjust spacing in Properties.',
    );
  }
  return (
    <details>
      <summary>Recognize or correct lettering</summary>
      <p className="small">
        Normal import keeps the letters as drawn. Editable text uses a local font instead.
      </p>
      <button type="button" disabled={busy} onClick={() => void read(false)}>
        Read English
      </button>
      <button type="button" disabled={busy} onClick={() => void read(true)}>
        Use local language pack
      </button>
      <p className="small">{status}</p>
      <textarea
        aria-label="Correct lettering"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <select aria-label="Lettering font" value={path} onChange={(e) => setPath(e.target.value)}>
        <option value="">Choose font</option>
        {catalog.map((f) => (
          <option key={f.path} value={f.path}>
            {f.fullName}
          </option>
        ))}
      </select>
      {target && (
        <label className="checkbox">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          Replace the traced letters ({((target.maxX - target.minX) / 10).toFixed(0)} mm line)
        </label>
      )}
      <button type="button" disabled={busy || !text.trim() || !path} onClick={() => void rebuild()}>
        Confirm and add editable text
      </button>
    </details>
  );
}
