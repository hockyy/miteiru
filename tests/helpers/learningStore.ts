import {DatabaseSync} from 'node:sqlite';
import {KvStore} from '../../main/headless/kvStore';
import {createNodeSys} from '../../main/headless/nodeSys';
import {Level} from '../../renderer/platform/backend/shims/level';
import {setSys} from '../../renderer/platform/backend/sys';

/** Run the app's checked batches against a real, disposable SQLite database. */
export function learningStore(directory: string) {
  const store = new KvStore(file => new DatabaseSync(file));
  const bridge = createNodeSys({} as never, store);
  setSys(bridge);
  const db = new Level(directory);
  return {
    db, bridge,
    async close() {
      try { await db.close(); } finally {
        store.closeAll();
        setSys(async () => { throw new Error('The test store is closed.'); });
      }
    },
  };
}
