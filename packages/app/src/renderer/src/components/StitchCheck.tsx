import type { CompileResult } from '@embroider-design/engine';
import { UiIcon } from './UiIcon.js';

/**
 * The pre-flight list: plain-language checks that decide whether a design is
 * worth sewing, worked out by the same compile that writes the file.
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

export function StitchCheck({ result }: { result: CompileResult | null }): JSX.Element {
  if (!result) return <p className="muted small">Working out the stitches…</p>;
  return (
    <ul className="stitch-check">
      {result.quality.checks.map((check) => (
        <li key={check.title} className={`check check-${check.level}`}>
          <UiIcon name={check.level === 'ok' ? 'check-circle' : 'warning'} size={18} />
          <div>
            <strong>{check.title}</strong>
            {check.detail && <span>{check.detail}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}
