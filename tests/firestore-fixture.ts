import { randomUUID } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';

type Data = Record<string, unknown>;
interface Reference {
  path: string;
  id: string;
}
type Snapshot = ReturnType<typeof snapshot>;
function snapshot(reference: Reference, data: Data | undefined) {
  return {
    id: reference.id,
    ref: reference,
    exists: Boolean(data),
    data: () => data,
    get: (field: string) => data?.[field],
  };
}

class Query {
  readonly filters: Array<[string, string, unknown]> = [];
  constructor(readonly collection: string) {}
  where(field: string, op: string, value: unknown) {
    this.filters.push([field, op, value]);
    return this;
  }
  orderBy() {
    return this;
  }
  select() {
    return this;
  }
  limit() {
    return this;
  }
}

export function firestoreFixture(initial: Record<string, Data> = {}) {
  const records = new Map(Object.entries(initial));
  let queue = Promise.resolve();
  let failOnQuery = false;
  const read = (reference: Reference) =>
    snapshot(reference, records.get(reference.path));
  function scan(query: Query) {
    if (failOnQuery) {
      failOnQuery = false;
      throw new Error('mock query failure');
    }
    const docs: Snapshot[] = [];
    for (const [path, data] of records) {
      const parts = path.split('/');
      if (parts[0] !== query.collection || !parts[1]) continue;
      if (
        !query.filters.every(([field, op, value]) => {
          const actual = field
            .split('.')
            .reduce<unknown>(
              (part, key) =>
                part && typeof part === 'object'
                  ? (part as Data)[key]
                  : undefined,
              data,
            );
          return op === 'array-contains'
            ? Array.isArray(actual) && actual.includes(value)
            : actual === value;
        })
      )
        continue;
      docs.push(snapshot({ path, id: parts[1] }, data));
    }
    return { docs, size: docs.length };
  }
  const database = {
    collection(name: string) {
      return {
        doc: (id = randomUUID()) => ({ path: name + '/' + id, id }),
        where: (...args: [string, string, unknown]) =>
          Object.assign(new Query(name).where(...args), {
            get: async function (this: Query) {
              return scan(this);
            },
          }),
      };
    },
    getAll: async (...args: Reference[]) =>
      args.filter((ref) => ref.path).map(read),
    async runTransaction<T>(run: (transaction: object) => Promise<T>) {
      const pending = queue.then(async () => {
        const writes: Array<() => void> = [];
        const result = await run({
          get: async (ref: Query | Reference) =>
            ref instanceof Query ? scan(ref) : read(ref),
          getAll: async (...args: Reference[]) =>
            args.filter((ref) => ref.path).map(read),
          set: (ref: Reference, data: Data, options?: { merge: boolean }) =>
            writes.push(() =>
              records.set(
                ref.path,
                options?.merge ? { ...records.get(ref.path), ...data } : data,
              ),
            ),
          update: (ref: Reference, data: Data) =>
            writes.push(() =>
              records.set(ref.path, { ...records.get(ref.path), ...data }),
            ),
          create: (ref: Reference, data: Data) =>
            writes.push(() => records.set(ref.path, data)),
        });
        for (const write of writes) write();
        return result;
      });
      queue = pending.then(
        () => undefined,
        () => undefined,
      );
      return pending;
    },
  } as unknown as Firestore;
  return {
    database,
    records,
    failNextQuery() {
      failOnQuery = true;
    },
  };
}
