// The drawing, its settings and its changes are stored together. Versions are
// compared inside the write transaction so a second tab cannot replace newer work.
(() => {
  let database;
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open('aura-field', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('kv');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => { database = null; throw error; });
    return database;
  }

  async function read(key) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const request = db.transaction('kv').objectStore('kv').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function list() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const range = IDBKeyRange.bound('name:', 'name:\uffff');
      const request = db.transaction('kv').objectStore('kv').getAll(range);
      request.onsuccess = () => resolve(request.result.sort((a, b) => b.updated - a.updated));
      request.onerror = () => reject(request.error);
    });
  }

  async function write(state, version, drawing) {
    const db = await open(), key = `project:${state.project}`;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite'), store = tx.objectStore('kv');
      const request = store.get(key);
      let record, conflict = false;
      request.onsuccess = () => {
        if ((request.result?.version ?? 0) !== version || (!request.result && !drawing)) {
          conflict = true;
          tx.abort();
          return;
        }
        record = { ...request.result, ...drawing, state, version: version + 1 };
        store.put(record, key);
        store.put({ id: state.project, name: state.name, updated: Date.now() }, `name:${state.project}`);
      };
      tx.oncomplete = () => resolve(record.version);
      tx.onabort = () => reject(conflict ? Object.assign(new Error('다른 탭에서 단지를 변경했습니다.'), { code: 'STALE_PROJECT' }) : tx.error);
    });
  }

  globalThis.AuraProjects = { read, list, write, project: id => read(`project:${id}`) };
})();
