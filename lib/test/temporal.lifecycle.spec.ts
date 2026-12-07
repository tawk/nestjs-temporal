import { Injectable, Provider } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { Connection, WorkflowClient } from '@temporalio/client';
import { NativeConnection, Worker, WorkerOptions } from '@temporalio/worker';
import { Activities, Activity } from '..';
import { TemporalExplorer } from '../temporal.explorer';
import { TemporalMetadataAccessor } from '../temporal-metadata.accessors';
import {
  TEMPORAL_MODULE_OPTIONS_TOKEN,
  TemporalModuleOptions,
} from '../temporal.module-definition';
import { buildClient } from '../temporal.providers';

/**
 * A worker whose run() stays pending until stop() is called, the way a
 * real worker's run() resolves only once it has shut down.
 */
function createFakeWorker() {
  let state = 'RUNNING';
  let resolveRun!: () => void;
  const runPromise = new Promise<void>((resolve) => {
    resolveRun = resolve;
  });
  const worker = {
    getState: jest.fn(() => state),
    run: jest.fn(() => runPromise),
    shutdown: jest.fn(() => {
      state = 'STOPPING';
    }),
  };

  return {
    worker,
    setState: (next: string) => {
      state = next;
    },
    stop: () => {
      state = 'STOPPED';
      resolveRun();
    },
  };
}

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function buildModule(
  options: Partial<TemporalModuleOptions>,
  providers: Provider[] = [],
): Promise<TestingModule> {
  return await Test.createTestingModule({
    providers: [
      DiscoveryService,
      TemporalExplorer,
      TemporalMetadataAccessor,
      Reflector,
      MetadataScanner,
      ...providers,
      { provide: TEMPORAL_MODULE_OPTIONS_TOKEN, useValue: options },
    ],
  }).compile();
}

@Injectable()
@Activities()
class GreetingActivities {
  @Activity()
  greet(): string {
    return 'hello';
  }
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('TemporalExplorer worker lifecycle', () => {
  it('starts the worker at bootstrap and waits for it to stop on close', async () => {
    const { worker, stop } = createFakeWorker();
    jest.spyOn(Worker, 'create').mockResolvedValue(worker as unknown as Worker);
    const module = await buildModule({ workerOptions: { taskQueue: 'q' } });

    await module.init();
    expect(worker.run).toHaveBeenCalledTimes(1);

    let closed = false;
    const closing = module.close().then(() => {
      closed = true;
    });
    await flushPromises();

    expect(worker.shutdown).toHaveBeenCalledTimes(1);
    expect(closed).toBe(false);

    stop();
    await closing;
    expect(closed).toBe(true);
  });

  it('waits without calling shutdown again when the shutdown already started', async () => {
    const { worker, setState, stop } = createFakeWorker();
    jest.spyOn(Worker, 'create').mockResolvedValue(worker as unknown as Worker);
    const module = await buildModule({ workerOptions: { taskQueue: 'q' } });
    await module.init();

    // The Temporal SDK's own signal handler got there first.
    setState('STOPPING');
    let closed = false;
    const closing = module.close().then(() => {
      closed = true;
    });
    await flushPromises();

    expect(worker.shutdown).not.toHaveBeenCalled();
    expect(closed).toBe(false);

    stop();
    await closing;
    expect(closed).toBe(true);
  });
});

describe('TemporalExplorer worker options', () => {
  function workerCreatedWith(create: jest.SpyInstance): WorkerOptions {
    return create.mock.calls[0][0] as WorkerOptions;
  }

  it('replaces workerOptions.activities with the discovered activities', async () => {
    const { worker } = createFakeWorker();
    const create = jest
      .spyOn(Worker, 'create')
      .mockResolvedValue(worker as unknown as Worker);
    const module = await buildModule(
      {
        workerOptions: {
          taskQueue: 'q',
          activities: { passedIn: () => 'passed in' },
        },
      },
      [GreetingActivities],
    );

    await module.init();

    const activities = workerCreatedWith(create).activities as Record<
      string,
      () => string
    >;
    expect(Object.keys(activities)).toEqual(['greet']);
    expect(activities.greet()).toBe('hello');
  });

  it('replaces workerOptions.connection when connectionOptions are given', async () => {
    const { worker } = createFakeWorker();
    const create = jest
      .spyOn(Worker, 'create')
      .mockResolvedValue(worker as unknown as Worker);
    const connected = {} as NativeConnection;
    const passedIn = {} as NativeConnection;
    const connect = jest
      .spyOn(NativeConnection, 'connect')
      .mockResolvedValue(connected);
    const module = await buildModule({
      workerOptions: { taskQueue: 'q', connection: passedIn },
      connectionOptions: { address: 'temporal.test:7233' },
    });

    await module.init();

    expect(connect).toHaveBeenCalledWith({ address: 'temporal.test:7233' });
    expect(workerCreatedWith(create).connection).toBe(connected);
  });

  it('keeps workerOptions.connection without connectionOptions', async () => {
    const { worker } = createFakeWorker();
    const create = jest
      .spyOn(Worker, 'create')
      .mockResolvedValue(worker as unknown as Worker);
    const connect = jest.spyOn(NativeConnection, 'connect');
    const passedIn = {} as NativeConnection;
    const module = await buildModule({
      workerOptions: { taskQueue: 'q', connection: passedIn },
    });

    await module.init();

    expect(connect).not.toHaveBeenCalled();
    expect(workerCreatedWith(create).connection).toBe(passedIn);
  });
});

describe('buildClient', () => {
  it('connects when connection options are given', async () => {
    const connection = Connection.lazy({ address: 'temporal.test:7233' });
    const connect = jest
      .spyOn(Connection, 'connect')
      .mockResolvedValue(connection);

    const client = await buildClient({
      connection: { address: 'temporal.test:7233' },
      workflowOptions: { namespace: 'ns' },
    });

    expect(connect).toHaveBeenCalledWith({ address: 'temporal.test:7233' });
    expect(client).toBeInstanceOf(WorkflowClient);
    expect(client.connection).toBe(connection);
    expect(client.options.namespace).toBe('ns');
  });

  it('creates the client without connecting when no connection is given', async () => {
    const connection = Connection.lazy({ address: 'temporal.test:7233' });
    const connect = jest
      .spyOn(Connection, 'connect')
      .mockResolvedValue(Connection.lazy({ address: 'other.test:7233' }));

    const client = await buildClient({
      workflowOptions: { connection, namespace: 'ns' },
    });

    expect(connect).not.toHaveBeenCalled();
    expect(client).toBeInstanceOf(WorkflowClient);
    expect(client.connection).toBe(connection);
    expect(client.options.namespace).toBe('ns');
  });
});
