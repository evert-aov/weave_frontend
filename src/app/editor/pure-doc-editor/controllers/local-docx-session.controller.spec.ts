import { describe, expect, it, vi } from 'vitest';
import { LocalDocxSessionController, type LocalDocxFile } from './local-docx-session.controller';

describe('LocalDocxSessionController (CU-28)', () => {
  it('writes directly to FileSystemFileHandle.createWritable and refreshes lastModified', async () => {
    const ctrl = new LocalDocxSessionController();
    const write = vi.fn(async () => undefined);
    const close = vi.fn(async () => undefined);
    let currentLastModified = 1000;
    const handle = {
      name: 'informe.docx',
      queryPermission: vi.fn(async () => 'granted' as const),
      requestPermission: vi.fn(async () => 'granted' as const),
      getFile: vi.fn(async () => ({ name: 'informe.docx', lastModified: currentLastModified }) as unknown as File),
      createWritable: vi.fn(async () => {
        currentLastModified = 2000;
        return { write, close };
      }),
    };

    const localFile: LocalDocxFile = {
      fileName: 'informe.docx',
      fileHandle: handle,
      lastModified: 1000,
      dirty: true,
    };

    const blob = new Blob(['docx-bytes'], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const res = await ctrl.writeLocalBlob(localFile, blob);

    expect(res.mode).toBe('overwritten');
    expect(res.lastModified).toBe(2000);
    expect(localFile.lastModified).toBe(2000);
    expect(localFile.dirty).toBe(false);
    expect(handle.createWritable).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(blob);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('falls back to download when FileSystemFileHandle is null', async () => {
    const ctrl = new LocalDocxSessionController();
    const downloadSpy = vi.spyOn(ctrl, 'downloadFallbackCopy').mockImplementation(() => undefined);

    const localFile: LocalDocxFile = {
      fileName: 'borrador.docx',
      fileHandle: null,
      lastModified: 1000,
      dirty: true,
    };
    const blob = new Blob(['docx-bytes']);
    const res = await ctrl.writeLocalBlob(localFile, blob);

    expect(res.mode).toBe('fallback');
    expect(localFile.dirty).toBe(false);
    expect(downloadSpy).toHaveBeenCalledWith(blob, 'borrador.docx');
  });
});
