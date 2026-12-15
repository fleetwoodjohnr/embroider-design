export const releaseRoot = 'https://github.com/fleetwoodjohnr/embroider-design/releases';
export function nativeRelease(data: unknown, current: string, kind: string, arch: string) {
  const release = data as {
    tag_name: string;
    draft: boolean;
    prerelease: boolean;
    assets: { browser_download_url: string }[];
  };
  if (
    !release ||
    release.draft !== false ||
    release.prerelease !== false ||
    !/^v\d+\.\d+\.\d+$/.test(release.tag_name)
  )
    throw Error('Invalid stable GitHub release');
  const version = release.tag_name.slice(1);
  const installed = current.split('.').map(Number);
  const diff = version
    .split('.')
    .map((v, i) => Number(v) - installed[i])
    .find((d) => d !== 0);
  if (!diff || diff < 0) return null;
  const suffix =
    arch === 'x64'
      ? kind === 'deb'
        ? 'amd64'
        : 'x86_64'
      : arch === 'arm64'
        ? kind === 'deb'
          ? 'arm64'
          : 'aarch64'
        : null;
  const file =
    kind === 'deb'
      ? `embroider-design_${version}_${suffix}.deb`
      : `embroider-design-${version}.${suffix}.rpm`;
  const url = `${releaseRoot}/download/v${version}/${file}`;
  if (
    !suffix ||
    !['deb', 'rpm'].includes(kind) ||
    !release.assets?.some((a) => a.browser_download_url === url)
  )
    throw Error('Matching Linux package is not available yet. Try again later.');
  return { version, url };
}
