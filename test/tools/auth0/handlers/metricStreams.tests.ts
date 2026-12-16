import { PromisePoolExecutor } from 'promise-pool-executor';
import { expect } from 'chai';
import sinon from 'sinon';

import MetricStreamsHandler from '../../../../src/tools/auth0/handlers/metricStreams';
import pageClient from '../../../../src/tools/auth0/client';
import log from '../../../../src/logger';

const pool = new PromisePoolExecutor({
  concurrencyLimit: 3,
  frequencyLimit: 1000,
  frequencyWindow: 1000,
});

// api_key is never returned by the API
const sampleOtlpStream = {
  id: 'est_otlp123',
  name: 'My OTLP Stream',
  status: 'enabled',
  subscriptions: [{ metric_type: 'auth0.api_request.count' }],
  destination: {
    type: 'otlp',
    configuration: {
      endpoint: 'https://otlp.example.com:4318',
      protocol: 'http',
      auth_type: 'api_key',
      auth_header_name: 'api-key',
      provider: 'new_relic',
    },
  },
};

const sampleDatadogStream = {
  id: 'est_datadog456',
  name: 'My Datadog Stream',
  status: 'disabled',
  subscriptions: [{ metric_type: 'auth0.api_request.count' }],
  destination: {
    type: 'datadog',
    configuration: {
      site: 'datadoghq.com',
    },
  },
};

function makePage(items: any[]) {
  return {
    data: items,
    hasNextPage: () => false,
    getNextPage: () =>
      Promise.resolve({
        data: [],
        hasNextPage: () => false,
        getNextPage: () => Promise.resolve({}),
      }),
  };
}

const featureNotEnabledError = () => {
  const err: any = new Error('This feature is not enabled for this tenant.');
  err.statusCode = 403;
  err.body = { errorCode: 'feature_not_enabled' };
  return err;
};

describe('#metricStreams handler', () => {
  const config = function (key) {
    return config.data && config.data[key];
  };

  config.data = {
    AUTH0_ALLOW_DELETE: false,
  };

  describe('#metricStreams validate', () => {
    it('should pass validation when metricStreams is not set', async () => {
      const handler = new MetricStreamsHandler({ client: {}, config } as any);
      const stageFn = Object.getPrototypeOf(handler).validate;
      await stageFn.apply(handler, [{}]);
    });

    it('should pass validation for a valid metric stream', async () => {
      const handler = new MetricStreamsHandler({ client: {}, config } as any);
      const stageFn = Object.getPrototypeOf(handler).validate;
      await stageFn.apply(handler, [{ metricStreams: [sampleOtlpStream] }]);
    });
  });

  describe('#metricStreams getType', () => {
    it('should return all metric streams from a single page', async () => {
      const auth0 = {
        metricStreams: { list: () => Promise.resolve(makePage([sampleOtlpStream])) },
        pool,
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const data = await handler.getType();
      expect(data).to.deep.equal([sampleOtlpStream]);
    });

    it('should accumulate metric streams across multiple pages', async () => {
      const firstPage = {
        data: [sampleOtlpStream],
        hasNextPage: () => true,
        getNextPage: () => Promise.resolve(makePage([sampleDatadogStream])),
      };
      const auth0 = {
        metricStreams: { list: () => Promise.resolve(firstPage) },
        pool,
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const data = await handler.getType();
      expect(data).to.deep.equal([sampleOtlpStream, sampleDatadogStream]);
    });

    it('should return empty array when no metric streams exist', async () => {
      const auth0 = {
        metricStreams: { list: () => Promise.resolve(makePage([])) },
        pool,
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const data = await handler.getType();
      expect(data).to.deep.equal([]);
    });

    it('should return null when the feature is not enabled', async () => {
      const auth0 = {
        metricStreams: { list: () => Promise.reject(featureNotEnabledError()) },
        pool,
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const data = await handler.getType();
      expect(data).to.equal(null);
    });

    it('should return null when the endpoint is not available', async () => {
      const err: any = new Error('Not Found');
      err.statusCode = 404;
      const auth0 = {
        metricStreams: { list: () => Promise.reject(err) },
        pool,
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const data = await handler.getType();
      expect(data).to.equal(null);
    });

    it('should rethrow other errors', async () => {
      const err: any = new Error('Insufficient scope');
      err.statusCode = 403;
      err.body = { errorCode: 'insufficient_scope' };
      const auth0 = {
        metricStreams: { list: () => Promise.reject(err) },
        pool,
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      try {
        await handler.getType();
        expect.fail('getType should have thrown');
      } catch (e) {
        expect(e.message).to.equal('Insufficient scope');
      }
    });
  });

  describe('#metricStreams processChanges', () => {
    it('should return early if metricStreams is not set', async () => {
      let listCalled = false;
      const auth0 = {
        metricStreams: {
          list: () => {
            listCalled = true;
            return Promise.resolve(makePage([]));
          },
        },
        pool,
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{}]);
      expect(listCalled).to.equal(false);
    });

    it('should create a new metric stream with its destination', async () => {
      let createPayload: any = null;
      const auth0 = {
        metricStreams: {
          list: () => Promise.resolve(makePage([])),
          create: (data) => {
            createPayload = data;
            return Promise.resolve({ ...data, id: 'est_new' });
          },
        },
        pool,
      };

      const newStream = {
        name: 'New Stream',
        subscriptions: [{ metric_type: 'auth0.api_request.count' }],
        destination: {
          type: 'datadog',
          configuration: { site: 'datadoghq.com', api_key: 'dd-api-key' },
        },
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ metricStreams: [newStream] }]);

      expect(createPayload).to.deep.equal(newStream);
    });

    it('should strip destination from update payloads', async () => {
      let updateId: string | null = null;
      let updatePayload: any = null;
      const auth0 = {
        metricStreams: {
          list: () => Promise.resolve(makePage([sampleOtlpStream])),
          update: (id, data) => {
            updateId = id;
            updatePayload = data;
            return Promise.resolve({ ...sampleOtlpStream, ...data });
          },
        },
        pool,
      };

      const updated = {
        name: sampleOtlpStream.name,
        status: 'disabled',
        subscriptions: sampleOtlpStream.subscriptions,
        destination: {
          ...sampleOtlpStream.destination,
          configuration: {
            ...sampleOtlpStream.destination.configuration,
            api_key: 'otlp-api-key',
          },
        },
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ metricStreams: [updated] }]);

      expect(updateId).to.equal('est_otlp123');
      expect(updatePayload).to.deep.equal({
        name: sampleOtlpStream.name,
        status: 'disabled',
        subscriptions: sampleOtlpStream.subscriptions,
      });
    });

    it('should still update other fields when the destination differs', async () => {
      let updatePayload: any = null;
      const auth0 = {
        metricStreams: {
          list: () => Promise.resolve(makePage([sampleOtlpStream])),
          update: (_id, data) => {
            updatePayload = data;
            return Promise.resolve({ ...sampleOtlpStream, ...data });
          },
        },
        pool,
      };

      const changedDestination = {
        name: sampleOtlpStream.name,
        status: 'enabled',
        subscriptions: sampleOtlpStream.subscriptions,
        destination: {
          type: 'otlp',
          configuration: { endpoint: 'https://other.example.com:4318', api_key: 'otlp-api-key' },
        },
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ metricStreams: [changedDestination] }]);

      expect(updatePayload).to.not.have.property('destination');
      expect(updatePayload.status).to.equal('enabled');
    });

    it('should delete metric streams removed from config when AUTH0_ALLOW_DELETE is true', async () => {
      let deletedId: string | null = null;
      const deleteConfig = function (key) {
        return deleteConfig.data && deleteConfig.data[key];
      };
      deleteConfig.data = { AUTH0_ALLOW_DELETE: true };

      const auth0 = {
        metricStreams: {
          list: () => Promise.resolve(makePage([sampleOtlpStream])),
          delete: (id) => {
            deletedId = id;
            return Promise.resolve();
          },
        },
        pool,
      };

      const handler = new MetricStreamsHandler({
        client: pageClient(auth0 as any),
        config: deleteConfig,
      } as any);
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ metricStreams: [] }]);

      expect(deletedId).to.equal('est_otlp123');
    });

    it('should skip configured metric streams when the feature is not enabled', async () => {
      let createCalled = false;
      const auth0 = {
        metricStreams: {
          list: () => Promise.reject(featureNotEnabledError()),
          create: () => {
            createCalled = true;
            return Promise.resolve({});
          },
        },
        pool,
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ metricStreams: [sampleDatadogStream] }]);

      expect(createCalled).to.equal(false);
    });

    it('should strip id from create payloads', async () => {
      let createPayload: any = null;
      const auth0 = {
        metricStreams: {
          list: () => Promise.resolve(makePage([])),
          create: (data) => {
            createPayload = data;
            return Promise.resolve({ ...data, id: 'est_new' });
          },
        },
        pool,
      };

      // Exported with AUTH0_EXPORT_IDENTIFIERS from another tenant
      const fromOtherTenant = {
        ...sampleDatadogStream,
        id: 'est_other_tenant',
        destination: {
          type: 'datadog',
          configuration: { site: 'datadoghq.com', api_key: 'dd-api-key' },
        },
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ metricStreams: [fromOtherTenant] }]);

      expect(createPayload).to.not.have.property('id');
      expect(createPayload.name).to.equal(sampleDatadogStream.name);
    });

    it('should strip destination from the temporary rename of a conflicting stream', async () => {
      const patches: { id: string; data: any }[] = [];
      const auth0 = {
        metricStreams: {
          list: () => Promise.resolve(makePage([sampleOtlpStream, sampleDatadogStream])),
          update: (id, data) => {
            patches.push({ id, data });
            return Promise.resolve({ id, ...data });
          },
        },
        pool,
      };

      // Swap the names of the two streams, matched by id
      const swapped = [
        { ...sampleOtlpStream, name: sampleDatadogStream.name },
        { ...sampleDatadogStream, name: sampleOtlpStream.name },
      ];

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ metricStreams: swapped }]);

      expect(patches.length).to.be.greaterThan(2);
      patches.forEach(({ data }) => expect(data).to.not.have.property('destination'));
    });
  });

  describe('#metricStreams destination warning', () => {
    afterEach(() => {
      sinon.restore();
    });

    const runUpdate = async (destination: any) => {
      const auth0 = {
        metricStreams: {
          list: () => Promise.resolve(makePage([sampleOtlpStream])),
          update: (id, data) => Promise.resolve({ id, ...data }),
        },
        pool,
      };
      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [
        { metricStreams: [{ name: sampleOtlpStream.name, status: 'enabled', destination }] },
      ]);
    };

    it('should not warn when the config omits fields the API defaults', async () => {
      const logWarn = sinon.stub(log, 'warn');

      // protocol, auth_type and provider are omitted; the tenant has them set
      await runUpdate({
        type: 'otlp',
        configuration: {
          endpoint: 'https://otlp.example.com:4318',
          auth_header_name: 'api-key',
          api_key: 'otlp-api-key',
        },
      });

      expect(logWarn.called).to.equal(false);
    });

    it('should warn when a configured destination field differs from the tenant', async () => {
      const logWarn = sinon.stub(log, 'warn');

      await runUpdate({
        type: 'otlp',
        configuration: { endpoint: 'https://other.example.com:4318', api_key: 'otlp-api-key' },
      });

      expect(logWarn.calledOnce).to.equal(true);
      expect(logWarn.firstCall.args[0]).to.contain('Skipping destination update');
    });

    it('should warn when the destination type differs from the tenant', async () => {
      const logWarn = sinon.stub(log, 'warn');

      await runUpdate({
        type: 'datadog',
        configuration: { site: 'datadoghq.com', api_key: 'dd-api-key' },
      });

      expect(logWarn.calledOnce).to.equal(true);
    });
  });

  describe('#metricStreams dryRunChanges', () => {
    it('should not report an update when only the api_key is set in the config', async () => {
      const auth0 = {
        metricStreams: { list: () => Promise.resolve(makePage([sampleOtlpStream])) },
        pool,
      };

      const unchanged = {
        ...sampleOtlpStream,
        destination: {
          ...sampleOtlpStream.destination,
          configuration: {
            ...sampleOtlpStream.destination.configuration,
            api_key: '##METRIC_STREAM_OTLP_API_KEY##',
          },
        },
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const changes = await handler.dryRunChanges({ metricStreams: [unchanged] } as any);

      expect(changes.update).to.deep.equal([]);
      expect(changes.create).to.deep.equal([]);
    });

    it('should report no changes when the feature is not enabled', async () => {
      const auth0 = {
        metricStreams: { list: () => Promise.reject(featureNotEnabledError()) },
        pool,
      };

      const handler = new MetricStreamsHandler({ client: pageClient(auth0 as any), config } as any);
      const changes = await handler.dryRunChanges({ metricStreams: [sampleDatadogStream] } as any);

      expect(changes).to.deep.equal({ del: [], create: [], update: [], conflicts: [] });
    });
  });
});
