import { AsyncAction, AsyncResource } from './async-resource';

const deferred = <T>() => { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

describe('AsyncResource', () => {
  it('goes idle -> loading -> ready and exposes the data', async () => {
    const d = deferred<string>();
    const r = new AsyncResource(() => d.promise);
    expect(r.status()).toBe('idle');
    const done = r.load();
    expect(r.status()).toBe('loading');
    d.resolve('hello'); await done;
    expect(r.status()).toBe('ready');
    expect(r.data()).toBe('hello');
  });

  it('reports a student-safe message on failure and reload() retries with the same arguments', async () => {
    let calls = 0;
    const r = new AsyncResource(async (id: string) => { calls++; if (calls === 1) throw new Error('boom'); return `topic ${id}`; });
    await r.load('7');
    expect(r.status()).toBe('error');
    expect(r.error()).toBe('boom');
    await r.reload();
    expect(r.status()).toBe('ready');
    expect(r.data()).toBe('topic 7');
    expect(r.error()).toBe('');
  });

  it('ignores a slow answer from an older load', async () => {
    const first = deferred<string>(); const second = deferred<string>();
    const queue = [first, second];
    const r = new AsyncResource((_id: string) => queue.shift()!.promise);
    const a = r.load('6'); const b = r.load('7');
    second.resolve('seven'); await b;
    first.resolve('six'); await a;
    expect(r.data()).toBe('seven');
    expect(r.loading()).toBe(false);
  });

  it('reset() clears state and discards a load that is still running', async () => {
    const d = deferred<string>();
    const r = new AsyncResource(() => d.promise);
    const p = r.load(); r.reset(); d.resolve('late'); await p;
    expect(r.data()).toBeNull(); expect(r.status()).toBe('idle');
  });
});

describe('AsyncAction', () => {
  it('tracks pending, returns the result, and ignores a second click while running', async () => {
    const d = deferred<number>();
    const a = new AsyncAction((n: number) => d.promise.then((v) => v + n));
    const first = a.run(1);
    expect(a.pending()).toBe(true);
    expect(await a.run(1)).toBeUndefined();
    d.resolve(10);
    expect(await first).toBe(11);
    expect(a.pending()).toBe(false);
  });

  it('keeps the error message until cleared or the next run', async () => {
    let fail = true;
    const a = new AsyncAction(async () => { if (fail) throw new Error('nope'); return 'ok'; });
    expect(await a.run()).toBeUndefined();
    expect(a.error()).toBe('nope');
    fail = false;
    expect(await a.run()).toBe('ok');
    expect(a.error()).toBe('');
  });
});
