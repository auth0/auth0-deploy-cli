import pageClient from '../../../../src/tools/auth0/client';

const { expect } = require('chai');
const { omit } = require('lodash');
const issuers = require('../../../../src/tools/auth0/handlers/workloadIdentityIssuers');
const cleanup = require('../../../../src/tools/auth0/handlers/workloadIdentityIssuersCleanup');
const { getDiffLog } = require('../../../../src/tools/calculateDryRunChanges');
const { mockPagedData, notEnabledError, withCapturedWarnings } = require('../../../utils');

const pool = {
  addEachTask: (data) => ({
    promise: () => Promise.all((data.data || []).map((item) => data.generator(item))),
  }),
};

const githubIssuer = {
  id: 'wii_github',
  issuer: 'https://token.actions.githubusercontent.com',
  jwks_uri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
  mappings: [{ source_claim: 'sub', target_claim: 'subject' }],
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

const gitlabIssuer = {
  id: 'wii_gitlab',
  display_name: 'GitLab',
  issuer: 'https://gitlab.com',
  jwks_uri: 'https://gitlab.com/oauth/discovery/keys',
  mappings: [{ source_claim: 'sub', target_claim: 'subject' }],
};

describe('#workloadIdentityIssuers handler', () => {
  const config = function (key) {
    return config.data && config.data[key];
  };

  config.data = {
    AUTH0_CLIENT_ID: 'client_id',
    AUTH0_ALLOW_DELETE: true,
  };

  const mockClient = (overrides = {}, tenantClients = []) =>
    pageClient({
      workloadIdentityIssuers: {
        list: (params) => mockPagedData(params, 'workload_identity_issuers', []),
        create: () => Promise.resolve({ data: {} }),
        update: () => Promise.resolve({ data: {} }),
        delete: () => Promise.resolve({ data: {} }),
        ...overrides,
      },
      clients: { list: (params) => mockPagedData(params, 'clients', tenantClients) },
      pool,
    });

  describe('#schema', () => {
    it('should require issuer and jwks_uri', () => {
      expect(issuers.schema.type).to.equal('array');
      expect(issuers.schema.items.required).to.have.members(['issuer', 'jwks_uri']);
    });
  });

  describe('#validate', () => {
    it('should not allow the same issuer URL twice', async () => {
      const handler = new issuers.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        { issuer: 'https://gitlab.com', jwks_uri: 'https://gitlab.com/a' },
        { issuer: 'https://gitlab.com', jwks_uri: 'https://gitlab.com/b' },
      ];

      let error;
      try {
        await stageFn.apply(handler, [{ workloadIdentityIssuers: data }]);
      } catch (err) {
        error = err;
      }
      expect(error).to.exist;
      expect(error.message).to.include('same issuer URL');
      expect(error.message).to.include('https://gitlab.com');
    });

    it('should pass validation', async () => {
      const handler = new issuers.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      await stageFn.apply(handler, [{ workloadIdentityIssuers: [githubIssuer, gitlabIssuer] }]);
    });
  });

  describe('#getType', () => {
    it('should list the issuers', async () => {
      const handler = new issuers.default({
        client: mockClient({
          list: (params) =>
            mockPagedData(params, 'workload_identity_issuers', [githubIssuer], [[gitlabIssuer]]),
        }),
        config,
      });

      const data = await handler.getType();
      expect(data.map((i) => i.issuer)).to.deep.equal([githubIssuer.issuer, gitlabIssuer.issuer]);
    });

    it('should return null when the feature is not enabled on the tenant', async () => {
      const handler = new issuers.default({
        client: mockClient({ list: () => Promise.reject(notEnabledError()) }),
        config,
      });

      expect(await handler.getType()).to.equal(null);
      expect(handler.unavailable).to.equal(true);
    });

    [404, 501].forEach((statusCode) => {
      it(`should return null when the endpoint answers ${statusCode}, so the export still works`, async () => {
        const handler = new issuers.default({
          client: mockClient({
            list: () => Promise.reject(Object.assign(new Error('nope'), { statusCode })),
          }),
          config,
        });

        expect(await handler.getType()).to.equal(null);
        expect(handler.unavailable).to.equal(true);
      });
    });

    it('should propagate other errors', async () => {
      const handler = new issuers.default({
        client: mockClient({
          list: () => Promise.reject(Object.assign(new Error('boom'), { statusCode: 500 })),
        }),
        config,
      });

      let error;
      try {
        await handler.getType();
      } catch (err) {
        error = err;
      }
      expect(error.message).to.equal('boom');
    });
  });

  describe('#processChanges', () => {
    const list = (params) =>
      mockPagedData(params, 'workload_identity_issuers', [githubIssuer, gitlabIssuer]);

    it('should do nothing when issuers are not configured', async () => {
      const handler = new issuers.default({
        client: mockClient({
          list: () => {
            throw new Error('should not list');
          },
        }),
        config,
      });
      await Object.getPrototypeOf(handler).processChanges.apply(handler, [{}]);
    });

    it('should create an issuer without id, timestamps or null values', async () => {
      let created;
      const handler = new issuers.default({
        client: mockClient({
          create: (data) => {
            created = data;
            return Promise.resolve({ data });
          },
        }),
        config,
      });

      await Object.getPrototypeOf(handler).processChanges.apply(handler, [
        {
          workloadIdentityIssuers: [
            {
              issuer: 'https://new.example.com',
              jwks_uri: 'https://new.example.com/jwks',
              display_name: null,
              mappings: [{ source_claim: 'sub', target_claim: 'subject' }],
            },
          ],
        },
      ]);

      expect(created).to.deep.equal({
        issuer: 'https://new.example.com',
        jwks_uri: 'https://new.example.com/jwks',
        mappings: [{ source_claim: 'sub', target_claim: 'subject' }],
      });
    });

    it('should match by issuer URL and update by id without read-only fields', async () => {
      let updated;
      const handler = new issuers.default({
        client: mockClient({
          list,
          update: (id, data) => {
            updated = { id, data };
            return Promise.resolve({ data });
          },
        }),
        config,
      });

      await Object.getPrototypeOf(handler).processChanges.apply(handler, [
        {
          workloadIdentityIssuers: [{ ...omit(gitlabIssuer, 'id'), display_name: 'GitLab SaaS' }],
        },
      ]);

      expect(updated.id).to.equal('wii_gitlab');
      expect(updated.data).to.deep.equal({
        display_name: 'GitLab SaaS',
        issuer: 'https://gitlab.com',
        jwks_uri: 'https://gitlab.com/oauth/discovery/keys',
        mappings: [{ source_claim: 'sub', target_claim: 'subject' }],
      });
    });

    it('should not delete issuers: deletes run after clients', async () => {
      let deleted = false;
      const handler = new issuers.default({
        client: mockClient({
          list,
          delete: () => {
            deleted = true;
            return Promise.resolve({ data: {} });
          },
        }),
        config,
      });

      await Object.getPrototypeOf(handler).processChanges.apply(handler, [
        { workloadIdentityIssuers: [omit(githubIssuer, 'id')] },
      ]);

      expect(deleted).to.equal(false);
    });

    it('should warn and skip when the feature is not enabled on the tenant', async () => {
      let created = false;
      const handler = new issuers.default({
        client: mockClient({
          list: () => Promise.reject(notEnabledError()),
          create: () => {
            created = true;
            return Promise.resolve({ data: {} });
          },
        }),
        config,
      });

      const warnings = await withCapturedWarnings(() =>
        Object.getPrototypeOf(handler).processChanges.apply(handler, [
          { workloadIdentityIssuers: [omit(githubIssuer, 'id')] },
        ])
      );

      expect(created).to.equal(false);
      expect(warnings.join('\n')).to.include('Skipping workloadIdentityIssuers');
    });

    it('should run before clients (order 45)', () => {
      expect(issuers.default.prototype.processChanges.order).to.equal(45);
    });
  });

  describe('#dryRunChanges', () => {
    it('should report creates, updates and deletes', async () => {
      const handler = new issuers.default({
        client: mockClient({
          list: (params) =>
            mockPagedData(params, 'workload_identity_issuers', [githubIssuer, gitlabIssuer]),
        }),
        config,
      });

      const changes = await handler.dryRunChanges({
        workloadIdentityIssuers: [
          { ...omit(gitlabIssuer, 'id'), display_name: 'GitLab SaaS' },
          { issuer: 'https://new.example.com', jwks_uri: 'https://new.example.com/jwks' },
        ],
      });

      expect(changes.create.map((i) => i.issuer)).to.deep.equal(['https://new.example.com']);
      expect(changes.update.map((i) => i.issuer)).to.deep.equal(['https://gitlab.com']);
      expect(changes.del.map((i) => i.issuer)).to.deep.equal([githubIssuer.issuer]);
    });

    it('should preview once when the cleanup handler previews the same assets', async () => {
      const list = (params) =>
        mockPagedData(params, 'workload_identity_issuers', [githubIssuer, gitlabIssuer]);
      const main = new issuers.default({ client: mockClient({ list }), config });
      const cleaner = new cleanup.default({ client: mockClient({ list }), config });
      const assets = {
        workloadIdentityIssuers: [{ ...omit(gitlabIssuer, 'id'), display_name: 'GitLab SaaS' }],
      };

      const before = getDiffLog('workloadIdentityIssuers').length;
      const [mainChanges, cleanupChanges] = await Promise.all([
        main.dryRunChanges(assets),
        cleaner.dryRunChanges(assets),
      ]);
      const added = getDiffLog('workloadIdentityIssuers').slice(before);

      expect(added.length).to.be.greaterThan(0);
      expect(new Set(added).size).to.equal(added.length);
      expect(cleanupChanges).to.equal(mainChanges);
      expect(mainChanges.del.map((i) => i.issuer)).to.deep.equal([githubIssuer.issuer]);
    });

    it('should report nothing when the feature is not enabled on the tenant', async () => {
      const handler = new issuers.default({
        client: mockClient({ list: () => Promise.reject(notEnabledError()) }),
        config,
      });

      const changes = await handler.dryRunChanges({
        workloadIdentityIssuers: [omit(githubIssuer, 'id')],
      });

      expect(changes).to.deep.equal({ del: [], create: [], conflicts: [], update: [] });
    });
  });

  describe('#cleanup handler', () => {
    const list = (params) =>
      mockPagedData(params, 'workload_identity_issuers', [githubIssuer, gitlabIssuer]);

    it('should share the type and run after clients (order 55)', () => {
      const handler = new cleanup.default({ client: {}, config });
      expect(handler.type).to.equal('workloadIdentityIssuers');
      expect(cleanup.default.prototype.processChanges.order).to.equal(55);
    });

    it('should delete only issuers that are no longer configured', async () => {
      const deleted = [];
      const handler = new cleanup.default({
        client: mockClient({
          list,
          delete: (id) => {
            deleted.push(id);
            return Promise.resolve({ data: {} });
          },
          create: () => {
            throw new Error('should not create');
          },
          update: () => {
            throw new Error('should not update');
          },
        }),
        config,
      });

      await Object.getPrototypeOf(handler).processChanges.apply(handler, [
        {
          workloadIdentityIssuers: [
            { ...omit(gitlabIssuer, 'id'), display_name: 'changed' },
            { issuer: 'https://new.example.com', jwks_uri: 'https://new.example.com/jwks' },
          ],
        },
      ]);

      expect(deleted).to.deep.equal(['wii_github']);
    });

    it('should not delete without AUTH0_ALLOW_DELETE', async () => {
      let deleted = false;
      const noDelete = (key) => ({ AUTH0_CLIENT_ID: 'client_id' }[key]);
      const handler = new cleanup.default({
        client: mockClient({
          list,
          delete: () => {
            deleted = true;
            return Promise.resolve({ data: {} });
          },
        }),
        config: noDelete,
      });

      await withCapturedWarnings(() =>
        Object.getPrototypeOf(handler).processChanges.apply(handler, [
          { workloadIdentityIssuers: [omit(gitlabIssuer, 'id')] },
        ])
      );

      expect(deleted).to.equal(false);
    });

    it('should do nothing when issuers are not configured or the feature is not enabled', async () => {
      const handler = new cleanup.default({
        client: mockClient({ list: () => Promise.reject(notEnabledError()) }),
        config,
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{}]);
      await stageFn.apply(handler, [{ workloadIdentityIssuers: [githubIssuer] }]);
    });

    it('should leave load and duplicate checks to the main handler', async () => {
      const handler = new cleanup.default({ client: mockClient(), config });
      const proto = Object.getPrototypeOf(handler);
      expect(await proto.load.apply(handler, [])).to.deep.equal({});
      expect(await proto.validate.apply(handler, [{ workloadIdentityIssuers: [] }])).to.equal(
        undefined
      );
    });

    describe('#validate', () => {
      const wfClient = (name, issuer_id, extra = {}) => ({
        client_id: `id_${name}`,
        name,
        client_authentication_methods: { workload_federation: { issuer_id } },
        ...extra,
      });
      const keepGitlab = [omit(gitlabIssuer, 'id')];

      // Tenant has both issuers and the given clients; the config keeps GitLab only unless told otherwise
      const validateWith = async ({
        tenantClients = [],
        assets = {},
        cfg = config,
        issuerList = list,
        clientsList,
      }) => {
        const handler = new cleanup.default({
          client: mockClient({ list: issuerList }, tenantClients),
          config: cfg,
        });
        if (clientsList) handler.client.clients.list = clientsList;
        try {
          await Object.getPrototypeOf(handler).validate.apply(handler, [
            { workloadIdentityIssuers: keepGitlab, ...assets },
          ]);
        } catch (err) {
          return err;
        }
        return undefined;
      };

      it('should skip the check when AUTH0_ALLOW_DELETE is the string false from an environment variable', async () => {
        const envFalse = (key) =>
          ({ AUTH0_CLIENT_ID: 'client_id', AUTH0_ALLOW_DELETE: 'false' }[key]);

        const error = await validateWith({
          cfg: envFalse,
          tenantClients: [wfClient('Pipeline', 'wii_github')],
          assets: { clients: [wfClient('Pipeline', githubIssuer.issuer)] },
        });

        expect(error).to.equal(undefined);
      });

      it('should reject deleting an issuer used by a client that stays in the configuration', async () => {
        const error = await validateWith({
          tenantClients: [wfClient('Pipeline', 'wii_github')],
          assets: { clients: [wfClient('Pipeline', githubIssuer.issuer)] },
        });

        expect(error).to.exist;
        expect(error.message).to.include(`"${githubIssuer.issuer}" is used by "Pipeline"`);
      });

      it('should match the client by client_id when its name changed', async () => {
        const error = await validateWith({
          tenantClients: [wfClient('Old Name', 'wii_github')],
          assets: {
            clients: [wfClient('New Name', githubIssuer.issuer, { client_id: 'id_Old Name' })],
          },
        });

        expect(error.message).to.include('"Old Name"');
      });

      it('should reject deleting an issuer used by an excluded client', async () => {
        const error = await validateWith({
          tenantClients: [wfClient('Pipeline', 'wii_github')],
          assets: { clients: [], exclude: { clients: ['Pipeline'] } },
        });

        expect(error.message).to.include('"Pipeline" (excluded)');
      });

      it('should reject deleting an issuer when clients are not part of the configuration', async () => {
        const error = await validateWith({
          tenantClients: [wfClient('Pipeline', 'wii_github')],
        });

        expect(error.message).to.include('"Pipeline"');
      });

      it('should name every client of every issuer in one error', async () => {
        const error = await validateWith({
          tenantClients: [
            wfClient('A', 'wii_github'),
            wfClient('B', 'wii_github'),
            wfClient('C', 'wii_gitlab'),
          ],
          assets: {
            workloadIdentityIssuers: [],
            clients: [
              wfClient('A', githubIssuer.issuer),
              wfClient('B', githubIssuer.issuer),
              wfClient('C', gitlabIssuer.issuer),
            ],
          },
        });

        expect(error.message).to.include(`"${githubIssuer.issuer}" is used by "A", "B"`);
        expect(error.message).to.include(`"${gitlabIssuer.issuer}" is used by "C"`);
      });

      it('should allow deleting an issuer whose client is removed from the configuration', async () => {
        const error = await validateWith({
          tenantClients: [wfClient('Pipeline', 'wii_github')],
          assets: { clients: [{ name: 'Other' }] },
        });

        expect(error).to.equal(undefined);
      });

      it('should allow deleting an issuer whose client moves to another issuer', async () => {
        const error = await validateWith({
          tenantClients: [wfClient('Pipeline', 'wii_github')],
          assets: { clients: [wfClient('Pipeline', gitlabIssuer.issuer)] },
        });

        expect(error).to.equal(undefined);
      });

      it('should allow the issuer to stay while a client uses it', async () => {
        const error = await validateWith({
          tenantClients: [wfClient('Pipeline', 'wii_gitlab')],
          assets: { clients: [wfClient('Pipeline', gitlabIssuer.issuer)] },
        });

        expect(error).to.equal(undefined);
      });

      it('should not look at clients when deletes are off, nothing is removed, or no issuers are configured', async () => {
        const failingClients = () => {
          throw new Error('should not list clients');
        };
        const noDelete = (key) => ({ AUTH0_CLIENT_ID: 'client_id' }[key]);

        expect(await validateWith({ cfg: noDelete, clientsList: failingClients })).to.equal(
          undefined
        );
        expect(
          await validateWith({
            assets: {
              workloadIdentityIssuers: [omit(githubIssuer, 'id'), omit(gitlabIssuer, 'id')],
            },
            clientsList: failingClients,
          })
        ).to.equal(undefined);
        expect(
          await validateWith({
            assets: { workloadIdentityIssuers: undefined },
            clientsList: failingClients,
          })
        ).to.equal(undefined);
      });

      it('should do nothing when the feature is not enabled on the tenant', async () => {
        const error = await validateWith({
          issuerList: () => Promise.reject(notEnabledError()),
          clientsList: () => {
            throw new Error('should not list clients');
          },
        });

        expect(error).to.equal(undefined);
      });
    });
  });
});
