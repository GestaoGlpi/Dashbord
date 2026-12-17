import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Armazenamento mínimo em arquivo no servidor (pasta .data/), usado apenas
 * enquanto o banco não está integrado. Guarda a conexão SQL do GLPI e os dados
 * que o serviço de agendamento precisa ler.
 */
const DIR = path.resolve(process.env.DATA_DIR ?? ".data");

export async function readJson<T>(name: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path.join(DIR, `${name}.json`), "utf8")) as T;
  } catch (e: any) {
    if (e?.code === "ENOENT") return null;
    throw e;
  }
}

export async function writeJson(name: string, data: unknown): Promise<void> {
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  const file = path.join(DIR, `${name}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
  await rename(tmp, file);
}
