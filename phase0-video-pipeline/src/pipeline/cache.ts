import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Finished recordings and scene clips, named by their content so they can be reused safely. */
export type ClipCache = {
  /** The local path of a finished clip, or null. */
  find(name: string): Promise<string | null>;
  /** Takes over a finished file and returns where it now lives. */
  add(name: string, file: string): Promise<string>;
};

export function folderCache(dir: string): ClipCache {
  const at = (name: string) => path.resolve(dir, name);
  return {
    find: async (name) => fs.access(at(name)).then(() => at(name), () => null),
    add: async (name, file) => {
      await fs.mkdir(dir, {recursive: true});
      // Copied beside its final place first, so a half-written clip is never found.
      const partial = at(`${randomUUID()}.partial`);
      await fs.copyFile(file, partial);
      await fs.rename(partial, at(name));
      return at(name);
    },
  };
}
