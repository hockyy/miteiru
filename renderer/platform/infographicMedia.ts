import {invoke} from '@tauri-apps/api/core';

export interface InfographicImage {
  id: string;
  width: number;
  height: number;
}

export interface InfographicExport {
  path: string;
  width: number;
  height: number;
  bytes: number;
}

export const getInfographicImportDirectory = (): Promise<string> => invoke('infographic_import_directory');

/** The native handler owns source validation, approval and normalization. Only keep the returned ID. */
export const importInfographicImage = (source: string): Promise<InfographicImage> =>
  invoke('infographic_import_image', {source});

/** Canvas use only. Keep these URLs out of drafts, snapshots and MCP responses. */
export async function readInfographicImage(id: string): Promise<string> {
  const bytes = await invoke<ArrayBuffer>('infographic_read_image', {id});
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Could not load the infographic image.'));
    reader.readAsDataURL(new Blob([bytes], {type: 'image/png'}));
  });
}

/** Send the PNG as binary IPC. Serializing a tall canvas as JSON would multiply its memory cost. */
export async function exportInfographic(
  canvas: HTMLCanvasElement, draftId: string, revision: number,
): Promise<InfographicExport> {
  if (canvas.width < 1 || canvas.width > 1440 || canvas.height < 1 || canvas.height > 16000) {
    throw new Error('An infographic must fit within 1440 × 16000 pixels.');
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(draftId) || !Number.isSafeInteger(revision) || revision < 0) {
    throw new Error('Invalid infographic draft or revision.');
  }
  const png = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob && blob.type === 'image/png') resolve(blob);
      else reject(new Error('Could not render the infographic.'));
    }, 'image/png');
  });
  return invoke('infographic_export', await png.arrayBuffer(), {
    headers: {'x-draft-id': draftId, 'x-revision': String(revision)},
  });
}
