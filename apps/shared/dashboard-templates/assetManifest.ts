import manifestJson from '../public/dashboard-templates/asset-manifest.json';

type ManifestEntry = {
  path: string;
  kind: 'thumbnail' | 'canvas-background' | 'page-header';
  origin: 'original' | 'generated' | 'licensed';
  license: string;
  sha256: string;
  width: number;
  height: number;
};

const manifestEntries = (manifestJson.entries as ManifestEntry[]).map((entry) => ({ ...entry }));
const entryByPath = new Map(manifestEntries.map((entry) => [entry.path, entry]));

export function resolveTemplateThumbnail(templateId: string, fallbackPath: string): string {
  const thumbnailPath = `/dashboard-templates/thumbnails/${templateId}.png`;
  if (entryByPath.has(thumbnailPath)) return thumbnailPath;
  if (!entryByPath.has(fallbackPath)) {
    throw new Error(`Template thumbnail fallback is not in the asset manifest: ${fallbackPath}`);
  }
  return fallbackPath;
}

export function resolveTemplatePageThumbnails(
  templateId: string,
  pageIds: string[],
): Record<string, string> {
  return Object.fromEntries(pageIds.flatMap((pageId) => {
    const path = `/dashboard-templates/thumbnails/${templateId}-${pageId}.png`;
    return entryByPath.has(path) ? [[pageId, path]] : [];
  }));
}

export function templateAssetEntries(paths: string[]) {
  const uniquePaths = [...new Set(paths)];
  return uniquePaths.map((path) => {
    const entry = entryByPath.get(path);
    if (!entry) throw new Error(`Template asset is not in the manifest: ${path}`);
    return {
      path: entry.path,
      kind: entry.kind,
      origin: entry.origin,
      license: entry.license,
      sha256: entry.sha256,
      width: entry.width,
      height: entry.height,
    };
  });
}
