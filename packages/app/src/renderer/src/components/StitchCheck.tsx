import type { CompileResult, QualityCheck } from '@embroider-design/engine';
import { useDocumentStore } from '../state/document-store.js';
import { UiIcon } from './UiIcon.js';

/**
 * The pre-flight list: plain-language checks that decide whether a design is
 * worth sewing, worked out by the same compile that writes the file. Facts
 * about the file are listed apart from predictions about thread on fabric,
 * which only a sew-out settles.
 */

export function stitchCheckSummary(result: CompileResult | null): {
  ready: boolean;
  label: string;
} {
  if (!result || result.totalStitches === 0) return { ready: false, label: 'Nothing to sew yet' };
  const issues = result.quality.checks.filter((check) => check.level === 'warn').length;
  if (issues === 0) return { ready: true, label: 'Ready to sew' };
  return { ready: false, label: `${issues} thing${issues === 1 ? '' : 's'} to check` };
}

function repair(check: QualityCheck): void {
  if (!check.repair) return;
  const { updateLayer } = useDocumentStore.getState();
  for (const id of check.repair.layerIds) updateLayer(id, { stitchType: 'running' });
}

function CheckList({ checks }: { checks: QualityCheck[] }): JSX.Element {
  return (
    <ul className="stitch-check">
      {checks.map((check) => (
        <li key={check.title} className={`check check-${check.level}`}>
          <UiIcon name={check.level === 'ok' ? 'check-circle' : 'warning'} size={18} />
          <div>
            <strong>{check.title}</strong>
            {check.detail && <span>{check.detail}</span>}
            {check.repair && (
              <button type="button" className="link-button" onClick={() => repair(check)}>
                {check.repair.label}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function StitchCheck({ result }: { result: CompileResult | null }): JSX.Element {
  if (!result) return <p className="muted small">Working out the stitches…</p>;
  const file = result.quality.checks.filter((check) => check.risk !== 'physical');
  const fabric = result.quality.checks.filter((check) => check.risk === 'physical');
  return (
    <>
      <CheckList checks={file} />
      {fabric.length > 0 && (
        <>
          <p className="muted small stitch-check-heading">
            On the fabric — estimates until a test sew-out
          </p>
          <CheckList checks={fabric} />
        </>
      )}
    </>
  );
}
