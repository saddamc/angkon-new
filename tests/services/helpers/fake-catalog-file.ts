/**
 * Intercepts reads and writes of src/data/real-categories.json so category
 * tests never touch the real file. Every other path goes to the real `fs`.
 */
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import type test from "node:test";

const FILE = "real-categories.json";
const isCatalogFile = (p: unknown) => String(p).replace(/\\/g, "/").endsWith(`src/data/${FILE}`);

export function fakeCategoriesFile(t: test.TestContext, initial: Record<string, unknown>[] | null) {
  let content: string | null = initial ? JSON.stringify(initial) : null;
  const writes: Record<string, unknown>[][] = [];

  const realExists = fs.existsSync;
  const realRead = fs.readFileSync;
  const realWrite = fs.writeFileSync;

  t.mock.method(fs, "existsSync", ((p: fs.PathLike) =>
    isCatalogFile(p) ? content !== null : realExists(p)) as typeof fs.existsSync);
  t.mock.method(fs, "readFileSync", ((p: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (isCatalogFile(p)) return content as string;
    return (realRead as (...a: unknown[]) => unknown)(p, ...rest);
  }) as typeof fs.readFileSync);
  t.mock.method(fs, "writeFileSync", ((p: fs.PathOrFileDescriptor, data: unknown, ...rest: unknown[]) => {
    if (isCatalogFile(p)) {
      content = String(data);
      writes.push(JSON.parse(content));
      return;
    }
    return (realWrite as (...a: unknown[]) => unknown)(p, data, ...rest);
  }) as typeof fs.writeFileSync);
  syncBuiltinESMExports(); // `import("fs")` namespaces see the mocks too
  t.after(() => syncBuiltinESMExports());

  return { writes };
}
