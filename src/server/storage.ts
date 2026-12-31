/**
 * ローカル JSON 永続化ストレージモジュール
 * 破損防止のため一時ファイル書き出し後の原子的リネーム（Atomic Write）および直列化キューを使用する。
 */
import fs from 'node:fs';
import path from 'node:path';
import { migrateStore } from '../shared/migration.js';
import { createDefaultStore } from '../shared/presets.js';
import type { CashflowStore } from '../shared/types.js';

export const STORE_FILENAME = 'cashflow-store.json';

export interface CashflowStorage {
  getFilePath: () => string;
  read: () => Promise<CashflowStore>;
  update: (updater: (current: CashflowStore) => CashflowStore) => Promise<CashflowStore>;
  replace: (nextStore: CashflowStore) => Promise<CashflowStore>;
}

/** 一時ファイル経由で原子的書き込みを実行する */
function atomicWriteJson(filePath: string, data: CashflowStore): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = `${JSON.stringify(data, null, 2)}\n`;
  fs.writeFileSync(tempPath, payload, 'utf-8');
  fs.renameSync(tempPath, filePath);
}

/** 指定データディレクトリに対するローカル JSON ストレージを作成する */
export function createJsonStorage(dataDir: string): CashflowStorage {
  const filePath = path.join(dataDir, STORE_FILENAME);
  let queue: Promise<unknown> = Promise.resolve();

  function loadOrInitializeSync(): CashflowStore {
    if (!fs.existsSync(filePath)) {
      const initial = createDefaultStore();
      atomicWriteJson(filePath, initial);
      return initial;
    }
    const rawText = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(rawText) as CashflowStore;
    return migrateStore(parsed);
  }

  function enqueue<T>(task: () => T): Promise<T> {
    const next = queue.then(task, task);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  return {
    getFilePath: () => filePath,

    read() {
      return enqueue(() => loadOrInitializeSync());
    },

    update(updater) {
      return enqueue(() => {
        const current = loadOrInitializeSync();
        const updated = migrateStore({
          ...updater(current),
          updatedAt: new Date().toISOString(),
        });
        atomicWriteJson(filePath, updated);
        return updated;
      });
    },

    replace(nextStore) {
      return enqueue(() => {
        const migrated = migrateStore({
          ...nextStore,
          updatedAt: new Date().toISOString(),
        });
        atomicWriteJson(filePath, migrated);
        return migrated;
      });
    },
  };
}
