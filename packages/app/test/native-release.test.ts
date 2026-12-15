import { it, expect } from 'vitest';
import { nativeRelease, releaseRoot } from '../src/main/native-release.js';
const files = ['embroider-design_0.10.0_amd64.deb', 'embroider-design-0.10.0.x86_64.rpm'];
const release = {
  tag_name: 'v0.10.0',
  draft: false,
  prerelease: false,
  assets: files.map((name) => ({
    browser_download_url: releaseRoot + '/download/v0.10.0/' + name,
  })),
};
it.each(['deb', 'rpm'])('offers only the matching %s package', (kind) => {
  expect(nativeRelease(release, '0.8.4', kind, 'x64')?.url).toMatch(new RegExp('\\.' + kind + '$'));
  expect(nativeRelease(release, '0.10.0', kind, 'x64')).toBeNull();
  expect(nativeRelease(release, '1.0.0', kind, 'x64')).toBeNull();
  expect(() => nativeRelease(release, '0.8.3', kind, 'arm64')).toThrow();
});
it('rejects unofficial assets and prereleases', () => {
  for (const changes of [
    { draft: true },
    { prerelease: true },
    { assets: [{ browser_download_url: 'https://example.org/' + files[0] }] },
  ])
    expect(() => nativeRelease({ ...release, ...changes }, '0.8.3', 'deb', 'x64')).toThrow();
});
