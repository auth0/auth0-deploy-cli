import chai, { expect } from 'chai';
import chaiAsPromised from 'chai-as-promised';
import * as sinon from 'sinon';
import fs from 'node:fs/promises';
import Auth0 from '../../../src/tools/auth0';
import * as calculateDryRunChanges from '../../../src/tools/calculateDryRunChanges';
import * as utils from '../../../src/tools/utils';
import { Auth0APIClient, Assets } from '../../../src/types';
import log from '../../../src/logger';
import { mockPagedData } from '../../utils';

chai.use(chaiAsPromised);

const mockEmptyClient = {
  prompts: {
    _getRestClient: (endpoint) => ({
      get: (...options) => Promise.resolve({ endpoint, method: 'get', options }),
    }),
  },
} as Auth0APIClient;

const mockEmptyAssets = {} as Assets;

describe('#Auth0 class', () => {
  let sandbox: sinon.SinonSandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
    delete process.env.AUTH0_DEBUG;
  });

  describe('#resource exclusion', () => {
    it('should exclude handlers listed in AUTH0_EXCLUDED from Auth0 class', () => {
      const auth0WithoutExclusions = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = { AUTH0_EXCLUDED: [] };
        return config[key];
      });

      const AUTH0_EXCLUDED = ['organizations', 'connections'];
      const auth0WithExclusions = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = { AUTH0_EXCLUDED };
        return config[key];
      });

      expect(auth0WithoutExclusions.handlers.length).to.equal(
        auth0WithExclusions.handlers.length + AUTH0_EXCLUDED.length
      ); // Number of handlers is reduced by number of exclusions

      const areAllExcludedHandlersAbsent = auth0WithExclusions.handlers.some((handler) => {
        return AUTH0_EXCLUDED.includes(handler.type);
      });

      expect(areAllExcludedHandlersAbsent).to.be.false;
    });

    it('should not exclude any handlers if AUTH0_EXCLUDED is undefined', () => {
      const AUTH0_EXCLUDED = undefined;
      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, () => AUTH0_EXCLUDED);

      expect(auth0.handlers.length).to.be.greaterThan(0);
    });
  });

  describe('#resource inclusion', () => {
    it('should include only the handlers listed in AUTH0_INCLUDED_ONLY from Auth0 class', () => {
      const AUTH0_INCLUDED_ONLY = ['organizations', 'connections'];
      const auth0WithInclusions = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = { AUTH0_INCLUDED_ONLY };
        return config[key];
      });

      expect(auth0WithInclusions.handlers.length).to.equal(AUTH0_INCLUDED_ONLY.length);
    });

    it('should include all handler if AUTH0_INCLUDED_ONLY is undefined', () => {
      const AUTH0_INCLUDED_ONLY = undefined;
      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = { AUTH0_INCLUDED_ONLY };
        return config[key];
      });

      expect(auth0.handlers.length).to.be.greaterThan(0);
    });
  });

  describe('#workload identity issuers handlers', () => {
    const typesOf = (auth0: Auth0) => auth0.handlers.map((h) => h.type);
    const issuerHandlers = (auth0: Auth0) =>
      auth0.handlers.filter((h) => h.type === 'workloadIdentityIssuers');

    it('should register an issuers handler before clients and a cleanup handler after them', () => {
      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, () => undefined);

      const orders = issuerHandlers(auth0).map(
        (h) => (Object.getPrototypeOf(h).processChanges as any).order
      );
      const clientsOrder = (
        Object.getPrototypeOf(auth0.handlers.find((h) => h.type === 'clients'))
          .processChanges as any
      ).order;

      expect(orders).to.deep.equal([45, 55]);
      expect(clientsOrder || 50)
        .to.be.greaterThan(orders[0])
        .and.lessThan(orders[1]);
    });

    it('should drop both handlers with AUTH0_EXCLUDED', () => {
      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) =>
        key === 'AUTH0_EXCLUDED' ? ['workloadIdentityIssuers'] : undefined
      );

      expect(typesOf(auth0)).to.not.include('workloadIdentityIssuers');
    });

    it('should keep both handlers with AUTH0_INCLUDED_ONLY, and drop both otherwise', () => {
      const included = new Auth0(mockEmptyClient, mockEmptyAssets, (key) =>
        key === 'AUTH0_INCLUDED_ONLY' ? ['workloadIdentityIssuers'] : undefined
      );
      const notIncluded = new Auth0(mockEmptyClient, mockEmptyAssets, (key) =>
        key === 'AUTH0_INCLUDED_ONLY' ? ['clients'] : undefined
      );

      expect(issuerHandlers(included)).to.have.length(2);
      expect(issuerHandlers(notIncluded)).to.have.length(0);
    });
  });

  describe('#workload federation validation', () => {
    const issuerUrl = 'https://token.actions.githubusercontent.com';
    const page = (key: string, items: any[]) => (params: any) => mockPagedData(params, key, items);

    const tenant = (writes: string[], clients: any[], issuers: any[]) =>
      ({
        clients: {
          list: page('clients', clients),
          create: () => writes.push('clients.create'),
          update: () => writes.push('clients.update'),
          delete: () => writes.push('clients.delete'),
          credentials: { list: () => Promise.resolve([]) },
        },
        workloadIdentityIssuers: {
          list: page('workload_identity_issuers', issuers),
          create: () => writes.push('issuers.create'),
          update: () => writes.push('issuers.update'),
          delete: () => writes.push('issuers.delete'),
        },
      } as unknown as Auth0APIClient);

    const config = (key: string) => ({ AUTH0_ALLOW_DELETE: true, AUTH0_CLIENT_ID: 'cli' }[key]);

    it('should reject workload_federation on an existing client before the issuers are written', async () => {
      const writes: string[] = [];
      const auth0 = new Auth0(
        tenant(writes, [{ client_id: 'c1', name: 'Pipeline' }], []),
        {
          workloadIdentityIssuers: [{ issuer: issuerUrl, jwks_uri: `${issuerUrl}/jwks` }],
          clients: [
            {
              name: 'Pipeline',
              client_authentication_methods: { workload_federation: { issuer_id: issuerUrl } },
            },
          ],
        } as unknown as Assets,
        config
      );

      let error;
      try {
        await auth0.validate();
      } catch (err) {
        error = err;
      }

      expect(error.message).to.include(
        'Cannot set client_authentication_methods.workload_federation'
      );
      expect(writes).to.deep.equal([]);
    });

    it('should reject deleting an issuer a client still uses before anything is written', async () => {
      const writes: string[] = [];
      const auth0 = new Auth0(
        tenant(
          writes,
          [
            {
              client_id: 'c1',
              name: 'Pipeline',
              client_authentication_methods: { workload_federation: { issuer_id: 'wii_1' } },
            },
          ],
          [{ id: 'wii_1', issuer: issuerUrl, jwks_uri: `${issuerUrl}/jwks` }]
        ),
        {
          workloadIdentityIssuers: [],
          clients: [
            {
              name: 'Pipeline',
              client_authentication_methods: { workload_federation: { issuer_id: issuerUrl } },
            },
          ],
        } as unknown as Assets,
        config
      );

      let error;
      try {
        await auth0.validate();
      } catch (err) {
        error = err;
      }

      expect(error.type).to.equal('workloadIdentityIssuers');
      expect(error.message).to.include(`"${issuerUrl}" is used by "Pipeline"`);
      expect(writes).to.deep.equal([]);
    });
  });

  describe('#dry run preview', () => {
    it('should render a boxed table with closed top and bottom borders', async () => {
      process.env.AUTH0_DEBUG = 'true';

      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);

      const printedMessages: string[] = [];
      sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((message: string, callback?: (error?: Error | null) => void) => {
          printedMessages.push(message);
          callback?.();
        });

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = {
          AUTH0_ALLOW_DELETE: true,
          AUTH0_DOMAIN: 'example-tenant.auth0.com',
          AUTH0_INPUT_FILE: './tenant.yaml',
        };

        return config[key];
      });

      auth0.handlers = [
        {
          type: 'resourceServers',
          dryRunChanges: async () => ({
            create: [],
            update: [{ name: 'Role test API' }],
            del: [],
          }),
          getResourceName: (item: { name: string }) => item.name,
        },
      ] as any;

      const hasChanges = await auth0.dryRun();
      const output = printedMessages[printedMessages.length - 1].replace(
        new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'),
        ''
      );

      expect(hasChanges).to.equal(true);
      expect(output).to.include('┌');
      expect(output).to.include('└');
      expect(output).to.match(/┌[─┬]+┐/);
      expect(output).to.match(/│ Resource\s+│ Status\s+│ Name \/ Identifier\s+│/);
      expect(output).to.match(/│ ResourceServers\s+│ UPDATE\s+│ Role test API\s+│/);
      expect(output).to.match(/└[─┴]+┘/);
    });

    it('should output "No changes detected" when all handlers report no changes', async () => {
      process.env.AUTH0_DEBUG = 'true';

      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);

      const printedMessages: string[] = [];
      sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((message: string, callback?: (error?: Error | null) => void) => {
          printedMessages.push(message);
          callback?.();
        });

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = {
          AUTH0_DOMAIN: 'example-tenant.auth0.com',
          AUTH0_INPUT_FILE: './tenant.yaml',
        };
        return config[key];
      });

      auth0.handlers = [
        {
          type: 'clients',
          dryRunChanges: async () => ({ create: [], update: [], del: [] }),
          getResourceName: (item: { name: string }) => item.name,
        },
      ] as any;

      const hasChanges = await auth0.dryRun();
      const output = printedMessages[printedMessages.length - 1].replace(
        new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'),
        ''
      );

      expect(hasChanges).to.equal(false);
      expect(output).to.include('No changes detected');
    });

    it('should skip a handler that does not implement dryRunChanges instead of crashing', async () => {
      process.env.AUTH0_DEBUG = 'true';

      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);

      const printedMessages: string[] = [];
      sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((message: string, callback?: (error?: Error | null) => void) => {
          printedMessages.push(message);
          callback?.();
        });

      const warnStub = sandbox.stub(log, 'warn');

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = {
          AUTH0_DOMAIN: 'example-tenant.auth0.com',
          AUTH0_INPUT_FILE: './tenant.yaml',
        };
        return config[key];
      });

      // A deploy-only handler with no dryRunChanges alongside a conforming one — the run must
      // warn and skip the former rather than throw "handler.dryRunChanges is not a function".
      auth0.handlers = [
        { type: 'clientAuthCredentials' },
        {
          type: 'clients',
          dryRunChanges: async () => ({ create: [], update: [], del: [] }),
          getResourceName: (item: { name: string }) => item.name,
        },
      ] as any;

      const hasChanges = await auth0.dryRun();

      expect(hasChanges).to.equal(false);
      expect(warnStub.calledOnce).to.equal(true);
      expect(warnStub.firstCall.args[0]).to.include('clientAuthCredentials');
      expect(warnStub.firstCall.args[0]).to.include('does not implement dryRunChanges');
    });

    it('should show DELETE with asterisk note when AUTH0_ALLOW_DELETE is false', async () => {
      process.env.AUTH0_DEBUG = 'true';

      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);

      const printedMessages: string[] = [];
      sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((message: string, callback?: (error?: Error | null) => void) => {
          printedMessages.push(message);
          callback?.();
        });

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = {
          AUTH0_ALLOW_DELETE: false,
          AUTH0_DOMAIN: 'example-tenant.auth0.com',
          AUTH0_INPUT_FILE: './tenant.yaml',
        };
        return config[key];
      });

      auth0.handlers = [
        {
          type: 'clients',
          dryRunChanges: async () => ({
            create: [],
            update: [],
            del: [{ name: 'Old App' }],
          }),
          getResourceName: (item: { name: string }) => item.name,
        },
      ] as any;

      const hasChanges = await auth0.dryRun();
      const output = printedMessages[printedMessages.length - 1].replace(
        new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'),
        ''
      );

      expect(hasChanges).to.equal(true);
      expect(output).to.include('Requires AUTH0_ALLOW_DELETE to be enabled');
      expect(output).to.include('DELETE');
    });

    it('should show CREATE changes in the table', async () => {
      process.env.AUTH0_DEBUG = 'true';

      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);

      const printedMessages: string[] = [];
      sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((message: string, callback?: (error?: Error | null) => void) => {
          printedMessages.push(message);
          callback?.();
        });

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = {
          AUTH0_DOMAIN: 'example-tenant.auth0.com',
          AUTH0_INPUT_FILE: './tenant.yaml',
        };
        return config[key];
      });

      auth0.handlers = [
        {
          type: 'actions',
          dryRunChanges: async () => ({
            create: [{ name: 'New Action' }],
            update: [],
            del: [],
          }),
          getResourceName: (item: { name: string }) => item.name,
        },
      ] as any;

      const hasChanges = await auth0.dryRun();
      const output = printedMessages[printedMessages.length - 1].replace(
        new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'),
        ''
      );

      expect(hasChanges).to.equal(true);
      expect(output).to.include('CREATE');
      expect(output).to.include('New Action');
    });

    it('should merge changes from handlers that share a type', async () => {
      process.env.AUTH0_DEBUG = 'true';

      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);

      const printedMessages: string[] = [];
      sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((message: string, callback?: (error?: Error | null) => void) => {
          printedMessages.push(message);
          callback?.();
        });

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = {
          AUTH0_DOMAIN: 'example-tenant.auth0.com',
          AUTH0_INPUT_FILE: './tenant.yaml',
          AUTH0_ALLOW_DELETE: true,
        };
        return config[key];
      });

      auth0.handlers = [
        {
          type: 'organizationTemplates',
          dryRunChanges: async () => ({ create: [], update: [], del: [{ name: 'Old Template' }] }),
          getResourceName: (item: { name: string }) => item.name,
        },
        {
          // A deploy-only handler of the same type that reports nothing and finishes last
          type: 'organizationTemplates',
          dryRunChanges: () =>
            new Promise((resolve) =>
              setTimeout(() => resolve({ create: [], update: [], del: [] }), 20)
            ),
          getResourceName: (item: { name: string }) => item.name,
        },
      ] as any;

      const hasChanges = await auth0.dryRun();
      const output = printedMessages[printedMessages.length - 1].replace(
        new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'),
        ''
      );

      expect(hasChanges).to.equal(true);
      expect(output).to.include('DELETE');
      expect(output).to.include('Old Template');
    });

    it('should not duplicate a preview shared by handlers of the same type', async () => {
      process.env.AUTH0_DEBUG = 'true';

      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);

      const printedMessages: string[] = [];
      sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((message: string, callback?: (error?: Error | null) => void) => {
          printedMessages.push(message);
          callback?.();
        });

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = {
          AUTH0_DOMAIN: 'example-tenant.auth0.com',
          AUTH0_INPUT_FILE: './tenant.yaml',
          AUTH0_ALLOW_DELETE: true,
        };
        return config[key];
      });

      // A main handler and its deploy-only delete pass both return the same preview
      const shared = {
        create: [{ name: 'New Issuer' }],
        update: [],
        del: [{ name: 'Old Issuer' }],
      };
      auth0.handlers = [1, 2].map(() => ({
        type: 'workloadIdentityIssuers',
        dryRunChanges: async () => shared,
        getResourceName: (item: { name: string }) => item.name,
      })) as any;

      await auth0.dryRun();
      const output = printedMessages[printedMessages.length - 1];

      expect(output.split('New Issuer').length - 1).to.equal(1);
      expect(output.split('Old Issuer').length - 1).to.equal(1);
    });

    it('should propagate handler errors with type and stage annotations', async () => {
      process.env.AUTH0_DEBUG = 'true';

      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);

      sandbox.stub(utils, 'printCLIMessage');

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = {
          AUTH0_DOMAIN: 'example-tenant.auth0.com',
        };
        return config[key];
      });

      auth0.handlers = [
        {
          type: 'clients',
          dryRunChanges: async () => {
            throw new Error('API failure');
          },
          getResourceName: (item: { name: string }) => item.name,
        },
      ] as any;

      try {
        await auth0.dryRun();
        expect.fail('Expected dryRun to throw');
      } catch (err) {
        expect(err.message).to.equal('API failure');
        expect(err.type).to.equal('clients');
        expect(err.stage).to.equal('dryRun');
      }
    });

    it('should use default input path when AUTH0_INPUT_FILE is not set', async () => {
      process.env.AUTH0_DEBUG = 'true';

      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);

      const printedMessages: string[] = [];
      sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((message: string, callback?: (error?: Error | null) => void) => {
          printedMessages.push(message);
          callback?.();
        });

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, (key) => {
        const config = {
          AUTH0_DOMAIN: 'example-tenant.auth0.com',
        };
        return config[key];
      });

      auth0.handlers = [] as any;

      await auth0.dryRun();
      const output = printedMessages[printedMessages.length - 1].replace(
        new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'),
        ''
      );

      expect(output).to.include('./tenant-config-directory/');
    });

    it('should write the diff file without printing detailed changes', async () => {
      process.env.AUTH0_DEBUG = 'true';
      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);
      const diffLog = {
        clients: ["Key [App.description] found in 'localObj' but not in 'remoteObj'."],
      };
      sandbox.stub(calculateDryRunChanges, 'getDiffLog').returns(diffLog);
      const writeFile = sandbox.stub(fs, 'writeFile').resolves();
      const output = sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((_, callback) => callback?.());

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, () => undefined);
      auth0.handlers = [] as any;

      await auth0.dryRun({ diffFile: true });

      sinon.assert.calledOnceWithExactly(
        writeFile,
        './dry-run-diff-log.json',
        JSON.stringify(diffLog, null, 2)
      );
      expect(output.firstCall.args[0]).to.include('Exported on ./dry-run-diff-log.json');
      expect(output.firstCall.args[0]).not.to.include('Detailed change information:');
    });

    it('should fail when the diff file cannot be written', async () => {
      process.env.AUTH0_DEBUG = 'true';
      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);
      sandbox.stub(fs, 'writeFile').rejects(new Error('EACCES'));
      const output = sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((_, callback) => callback?.());

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, () => undefined);
      auth0.handlers = [] as any;

      await expect(auth0.dryRun({ diffFile: true })).to.be.rejectedWith('EACCES');
      sinon.assert.notCalled(output);
    });

    it('should print detailed changes without writing the diff file', async () => {
      process.env.AUTH0_DEBUG = 'true';
      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);
      const diffLog = {
        clients: ["Key [App.description] found in 'localObj' but not in 'remoteObj'."],
      };
      sandbox.stub(calculateDryRunChanges, 'getDiffLog').returns(diffLog);
      const writeFile = sandbox.stub(fs, 'writeFile').resolves();
      const output = sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((_, callback) => callback?.());

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, () => undefined);
      auth0.handlers = [] as any;

      await auth0.dryRun({ diffStdout: true });

      sinon.assert.notCalled(writeFile);
      expect(output.firstCall.args[0]).to.include('Detailed change information:');
      expect(output.firstCall.args[0]).to.include(JSON.stringify(diffLog, null, 2));
      expect(output.firstCall.args[0]).not.to.include('Exported on ./dry-run-diff-log.json');
    });

    it('should not repeat diff log entries from an earlier dry run in the same process', async () => {
      process.env.AUTH0_DEBUG = 'true';
      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);
      const output = sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((_, callback) => callback?.());
      calculateDryRunChanges.hasObjectDifferences({ a: 1 }, { a: 2 }, 'earlier', 'clients');

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, () => undefined);
      auth0.handlers = [] as any;

      await auth0.dryRun({ diffStdout: true });

      expect(output.firstCall.args[0]).not.to.include('earlier');
    });

    it('should print detailed changes and write the diff file when both are requested', async () => {
      process.env.AUTH0_DEBUG = 'true';
      sandbox
        .stub(calculateDryRunChanges, 'dryRunFormatAssets')
        .callsFake(async (assets) => assets);
      const diffLog = {
        clients: ["Key [App.description] found in 'localObj' but not in 'remoteObj'."],
      };
      sandbox.stub(calculateDryRunChanges, 'getDiffLog').returns(diffLog);
      const writeFile = sandbox.stub(fs, 'writeFile').resolves();
      const output = sandbox
        .stub(utils, 'printCLIMessage')
        .callsFake((_, callback) => callback?.());

      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, () => undefined);
      auth0.handlers = [] as any;

      await auth0.dryRun({ diffStdout: true, diffFile: true });

      sinon.assert.calledOnce(writeFile);
      expect(output.firstCall.args[0]).to.include(JSON.stringify(diffLog, null, 2));
      expect(output.firstCall.args[0]).to.include('Exported on ./dry-run-diff-log.json');
    });
  });

  describe('#dryRunChanges handler conformance', () => {
    // Auth0.dryRun calls dryRunChanges on every handler in the assembled handlers array. A handler
    // that does not implement it crashes the entire dry run (see ESD-64945: the standalone
    // clientAuthCredentials handlers did not extend the base APIHandler). Assert at build time that
    // every registered handler conforms, so a new standalone handler cannot silently regress.
    it('every registered handler implements dryRunChanges', () => {
      const auth0 = new Auth0(mockEmptyClient, mockEmptyAssets, () => undefined);

      const nonConforming = auth0.handlers
        .filter((handler) => typeof handler.dryRunChanges !== 'function')
        .map((handler) => handler.type);

      expect(
        nonConforming,
        `handlers missing dryRunChanges: ${nonConforming.join(', ')}`
      ).to.have.length(0);
    });
  });
});
