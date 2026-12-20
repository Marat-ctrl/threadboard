import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { chromium } from 'playwright-core';
import type * as RecoveryStorage from '../src/storage.ts';

const browserPath = [
  process.env.THREADBOARD_CHROME,
  chromium.executablePath(),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find((candidate): candidate is string => !!candidate && existsSync(candidate));

test('recovery upgrades a v1 workspace and atomically protects replacements', {
  skip: browserPath ? false : 'Chrome/Chromium is not installed',
  timeout: 30_000,
}, async () => {
  const source = stripTypeScriptTypes(readFileSync(new URL('../src/storage.ts', import.meta.url), 'utf8'));
  const server = createServer((request, response) => {
    if (request.url === '/') {
      response.setHeader('Content-Type', 'text/html');
      response.end('<!doctype html><title>Threadboard recovery test</title>');
    } else if (request.url === '/storage.js') {
      response.setHeader('Content-Type', 'text/javascript');
      response.end(source);
    } else {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Test server has no TCP address.');
  const browser = await chromium.launch({ executablePath: browserPath, headless: true }).catch(error => {
    server.close();
    throw error;
  });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${address.port}`);
    const outcome = await page.evaluate(async () => {
      function workspace(text: string) {
        return {
          version: 1 as const, notes: [], boards: [{ id: 'board', title: text }], placements: [], edges: [],
          marks: [{ kind:'text' as const, id: 'annotation', boardId: 'board', x: 0, y: 0, text, stroke: 3, color: 'blue' }],
        };
      }
      const old = workspace('saved under version 1');
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('threadboard', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('workspaces').put(old, 'active');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => { request.result.close(); resolve(); };
      });
      const storage: typeof RecoveryStorage = await import('/storage.js');
      const loaded = await storage.loadWorkspace();
      const original = await storage.saveRecovery('delete', 'Before deleting', old);
      const originalTitle = (await storage.loadRecovery(original.id))?.boards[0].title;
      old.boards[0].title = 'draft prior to import';
      await storage.saveWithRecovery(workspace('import result'), old, 'import', 'Before import');
      const recoveries = await storage.listRecovery();
      const beforeImport = await storage.loadRecovery(recoveries[0].id);
      const current = await storage.loadWorkspace();

      const put = IDBObjectStore.prototype.put;
      let quotaError = false;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'workspaces') throw new DOMException('Simulated write failure', 'QuotaExceededError');
        return put.apply(this, args);
      };
      try {
        await storage.saveWithRecovery(workspace('should never commit'), old, 'reset', 'Should roll back');
      } catch (error) {
        quotaError = (error as DOMException).name === 'QuotaExceededError';
      } finally {
        IDBObjectStore.prototype.put = put;
      }
      const add = IDBObjectStore.prototype.add;
      let duplicateError = false;
      IDBObjectStore.prototype.add = function (...args) {
        const request = add.apply(this, args);
        if (this.name === 'recovery-snapshots') add.apply(this, args);
        return request;
      };
      try {
        await storage.saveWithRecovery(workspace('must roll back on an IDB error'), old, 'reset', 'Invalid snapshot insert');
      } catch (error) {
        duplicateError = (error as DOMException).name === 'ConstraintError';
      } finally {
        IDBObjectStore.prototype.add = add;
      }
      const afterFailure = await storage.loadWorkspace();
      const checkpointsAfterFailure = await storage.listRecovery();

      for (let index = 0; index < 12; index++) {
        await storage.saveRecovery('restore', `History ${index}`, workspace(String(index)));
      }
      const lastTen = await storage.listRecovery();
      const removed = await storage.loadRecovery(original.id);
      return { loaded, originalTitle, recoveries, beforeImport, current, quotaError, duplicateError, afterFailure, checkpointsAfterFailure, lastTen, removed };
    });
    assert.equal(outcome.loaded?.boards[0].title, 'saved under version 1');
    assert.equal(outcome.originalTitle, 'saved under version 1');
    assert.deepEqual(outcome.recoveries.map(entry => entry.label), ['Before import', 'Before deleting']);
    assert.equal(outcome.recoveries[0].marks, 1);
    assert.equal(outcome.beforeImport?.boards[0].title, 'draft prior to import');
    assert.equal(outcome.current?.boards[0].title, 'import result');
    assert.equal(outcome.quotaError, true);
    assert.equal(outcome.duplicateError, true);
    assert.deepEqual(outcome.afterFailure, outcome.current);
    assert.deepEqual(outcome.checkpointsAfterFailure, outcome.recoveries);
    assert.deepEqual(outcome.lastTen.map(entry => entry.label), Array.from({ length: 10 }, (_, i) => `History ${11 - i}`));
    assert.equal(outcome.removed, null);
    await page.reload();
    const reopened = await page.evaluate(async () => {
      const storage: typeof RecoveryStorage = await import('/storage.js');
      const entries = await storage.listRecovery();
      return { workspace: await storage.loadWorkspace(), entries, latest: await storage.loadRecovery(entries[0].id) };
    });
    assert.deepEqual(reopened.workspace, outcome.current);
    assert.deepEqual(reopened.entries, outcome.lastTen);
    assert.equal(reopened.latest?.boards[0].title, '11');
  } finally {
    await browser.close();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
