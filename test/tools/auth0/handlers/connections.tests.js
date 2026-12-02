import pageClient from '../../../../src/tools/auth0/client';

/* eslint-disable consistent-return */
const Ajv = require('ajv');
const { expect } = require('chai');
const sinon = require('sinon');
const connections = require('../../../../src/tools/auth0/handlers/connections');
const utils = require('../../../../src/tools/utils');
const log = require('../../../../src/logger').default;
const { mockPagedData } = require('../../../utils');

const pool = {
  addEachTask: (data) => {
    if (data.data && data.data.length) {
      data.generator(data.data[0]);
    }
    return { promise: () => null };
  },
  addSingleTask: (task) => {
    const result = task.generator(task.data);
    return { promise: () => Promise.resolve(result) };
  },
};

// Runs every task and waits for it, so tests can assert on the calls made by processChanges.
const sequentialPool = {
  addEachTask: ({ data, generator }) => ({
    promise: async () => {
      for (const item of data || []) {
        await generator(item);
      }
    },
  }),
  addSingleTask: pool.addSingleTask,
};

describe('#connections handler', () => {
  const config = function (key) {
    return config.data && config.data[key];
  };

  config.data = {
    AUTH0_CLIENT_ID: 'client_id',
    AUTH0_ALLOW_DELETE: true,
  };

  describe('#connections schema', () => {
    it('should allow explicitly supported connection option fields', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const assets = [
        {
          name: 'google-workspace',
          strategy: 'google-apps',
          options: {
            api_enable_groups: true,
          },
        },
        {
          name: 'oidc-connection',
          strategy: 'oidc',
          options: {
            dpop_signing_alg: 'ES256',
          },
        },
        {
          name: 'oidc-connection-es384',
          strategy: 'oidc',
          options: {
            dpop_signing_alg: 'ES384',
          },
        },
        {
          name: 'oidc-connection-es512',
          strategy: 'oidc',
          options: {
            dpop_signing_alg: 'ES512',
          },
        },
        {
          name: 'okta-connection',
          strategy: 'okta',
          options: {
            dpop_signing_alg: 'Ed25519',
          },
        },
        {
          name: 'samlp-connection',
          strategy: 'samlp',
          options: {
            discovery_url: 'https://example-idp.com/.well-known/openid-configuration',
            oidc_metadata: { issuer: 'https://example-idp.com' },
          },
        },
      ];

      const valid = ajv.validate(connections.schema, assets);

      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should allow assertion_decryption_settings with a profile and exceptions', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const assets = [
        {
          name: 'samlp-connection',
          strategy: 'samlp',
          options: {
            assertion_decryption_settings: {
              algorithm_profile: 'v2026-1',
              algorithm_exceptions: ['rsa-1_5'],
            },
          },
        },
      ];

      expect(ajv.validate(connections.schema, assets)).to.equal(true);

      assets[0].options.assertion_decryption_settings = null;
      expect(ajv.validate(connections.schema, assets)).to.equal(true);
    });

    it('should reject assertion_decryption_settings without algorithm_profile or with bad types', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      for (const settings of [{}, { algorithm_profile: 'v2026-1', algorithm_exceptions: 'rsa' }]) {
        const assets = [
          {
            name: 'samlp-connection',
            strategy: 'samlp',
            options: { assertion_decryption_settings: settings },
          },
        ];
        expect(ajv.validate(connections.schema, assets)).to.equal(false);
      }
    });

    it('should allow cross_app_access_requesting_app with active boolean', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const assets = [
        {
          name: 'oidc-connection',
          strategy: 'oidc',
          cross_app_access_requesting_app: { active: true },
        },
        {
          name: 'okta-connection',
          strategy: 'okta',
          cross_app_access_requesting_app: { active: false },
        },
      ];

      const valid = ajv.validate(connections.schema, assets);

      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should reject cross_app_access_requesting_app without active field', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const assets = [
        {
          name: 'oidc-connection',
          strategy: 'oidc',
          cross_app_access_requesting_app: {},
        },
      ];

      const valid = ajv.validate(connections.schema, assets);

      expect(valid).to.equal(false);
      expect(ajv.errors).to.not.be.null;
    });

    it('should reject cross_app_access_requesting_app with unknown properties', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const assets = [
        {
          name: 'oidc-connection',
          strategy: 'oidc',
          cross_app_access_requesting_app: { active: true, unknown_field: 'value' },
        },
      ];

      const valid = ajv.validate(connections.schema, assets);

      expect(valid).to.equal(false);
      expect(ajv.errors).to.not.be.null;
    });

    it('should allow cross_app_access_resource_app with status enum', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const assets = [
        {
          name: 'samlp-connection',
          strategy: 'samlp',
          cross_app_access_resource_app: { status: 'enabled' },
        },
        {
          name: 'oidc-connection',
          strategy: 'oidc',
          cross_app_access_resource_app: { status: 'disabled' },
        },
      ];

      const valid = ajv.validate(connections.schema, assets);

      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should reject cross_app_access_resource_app with invalid status', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const assets = [
        {
          name: 'samlp-connection',
          strategy: 'samlp',
          cross_app_access_resource_app: { status: 'on' },
        },
      ];

      const valid = ajv.validate(connections.schema, assets);

      expect(valid).to.equal(false);
      expect(ajv.errors).to.not.be.null;
    });

    it('should allow synchronized_groups items with full GA metadata (id, name, email, direct_members_count)', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const assets = [
        {
          name: 'google-workspace',
          strategy: 'google-apps',
          directory_provisioning_configuration: {
            mapping: [{ auth0: 'email', idp: 'mail' }],
            synchronize_automatically: false,
            synchronize_groups: 'selected',
            synchronized_groups: [
              {
                id: 'group1',
                name: 'Engineering',
                email: 'engineering@example.com',
                direct_members_count: 42,
              },
            ],
          },
        },
      ];

      const valid = ajv.validate(connections.schema, assets);

      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should allow synchronized_groups items with only id (backward compatibility)', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const assets = [
        {
          name: 'google-workspace',
          strategy: 'google-apps',
          directory_provisioning_configuration: {
            mapping: [],
            synchronize_automatically: false,
            synchronize_groups: 'selected',
            synchronized_groups: [{ id: 'group1' }, { id: 'group2' }],
          },
        },
      ];

      const valid = ajv.validate(connections.schema, assets);

      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });
  });

  describe('#connections validate', () => {
    it('should not allow same names', async () => {
      const handler = new connections.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'someConnection',
        },
        {
          name: 'someConnection',
        },
      ];

      try {
        await stageFn.apply(handler, [{ connections: data }]);
      } catch (err) {
        expect(err).to.be.an('object');
        expect(err.message).to.include('Names must be unique');
      }
    });

    it('should pass validation', async () => {
      const handler = new connections.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'someConnection',
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should allow supported oidc/okta auth signing algorithms', async () => {
      const handler = new connections.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'oidc-connection',
          strategy: 'oidc',
          options: {
            token_endpoint_auth_signing_alg: 'RS256',
            id_token_signed_response_algs: ['RS256', 'RS512'],
            token_endpoint_jwtca_aud_format: 'issuer',
            id_token_session_expiry_supported: true,
          },
        },
        {
          name: 'okta-connection',
          strategy: 'okta',
          options: {
            token_endpoint_auth_signing_alg: 'RS384',
            id_token_signed_response_algs: ['RS384'],
            token_endpoint_jwtca_aud_format: 'token_endpoint',
            id_token_session_expiry_supported: false,
          },
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should allow token endpoint options on samlp connections', async () => {
      const handler = new connections.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'saml-connection',
          strategy: 'samlp',
          cross_app_access_requesting_app: { active: true },
          options: {
            client_id: 'idp-client',
            client_secret: 'idp-secret',
            token_endpoint_auth_method: 'private_key_jwt',
            token_endpoint_auth_signing_alg: 'RS256',
            token_endpoint_jwtca_aud_format: 'issuer',
          },
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should reject id_token options on samlp connections', async () => {
      const handler = new connections.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'saml-connection',
          strategy: 'samlp',
          options: {
            token_endpoint_auth_signing_alg: 'RS256',
            id_token_signed_response_algs: ['RS256'],
            id_token_session_expiry_supported: true,
          },
        },
      ];

      try {
        await stageFn.apply(handler, [{ connections: data }]);
        throw new Error('Expected validation to fail');
      } catch (err) {
        expect(err).to.be.an('object');
        expect(err.message).to.include('"id_token_signed_response_algs"');
        expect(err.message).to.include('"id_token_session_expiry_supported"');
        expect(err.message).to.not.include('"token_endpoint_auth_signing_alg"');
        expect(err.message).to.include('only supported for strategies "oidc" and "okta"');
        expect(err.message).to.include('Found strategy "samlp"');
      }
    });

    it('should report all unsupported options when both restriction groups are violated', async () => {
      const handler = new connections.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'ad-connection',
          strategy: 'ad',
          options: {
            id_token_signed_response_algs: ['RS256'],
            token_endpoint_auth_signing_alg: 'RS256',
          },
        },
      ];

      try {
        await stageFn.apply(handler, [{ connections: data }]);
        throw new Error('Expected validation to fail');
      } catch (err) {
        expect(err.message).to.include('"id_token_signed_response_algs"');
        expect(err.message).to.include('"token_endpoint_auth_signing_alg"');
      }
    });

    it('should reject token endpoint options on strategies other than oidc/okta/samlp', async () => {
      const handler = new connections.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'ad-connection',
          strategy: 'ad',
          options: {
            token_endpoint_auth_signing_alg: 'RS256',
            token_endpoint_jwtca_aud_format: 'issuer',
          },
        },
      ];

      try {
        await stageFn.apply(handler, [{ connections: data }]);
        throw new Error('Expected validation to fail');
      } catch (err) {
        expect(err).to.be.an('object');
        expect(err.message).to.include('"token_endpoint_auth_signing_alg"');
        expect(err.message).to.include('"token_endpoint_jwtca_aud_format"');
        expect(err.message).to.include('only supported for strategies "oidc", "okta" and "samlp"');
        expect(err.message).to.include('Found strategy "ad"');
      }
    });
  });

  describe('#connections process', () => {
    let scimHandlerMock;

    beforeEach(() => {
      scimHandlerMock = {
        createIdMap: sinon.stub().resolves(new Map()),
        getScimConfiguration: sinon.stub().resolves({
          connection_id: 'con_KYp633cmKtnEQ31C',
          connection_name: 'okta',
          strategy: 'okta',
          tenant_name: 'test-tenant',
          user_id_attribute: 'externalId-1',
          mapping: [
            {
              scim: 'scim_id',
              auth0: 'auth0_id',
            },
          ],
        }),
        applyScimConfiguration: sinon.stub().resolves(undefined),
        createOverride: sinon.stub().resolves(new Map()),
        updateOverride: sinon.stub().resolves(new Map()),
      };
    });

    afterEach(() => {
      sinon.restore();
    });

    it('should create connection', async () => {
      const auth0 = {
        connections: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('someConnection');
            // Verify enabled_clients is NOT in the API payload (it's deprecated)
            expect(data).to.not.have.property('enabled_clients');
            return Promise.resolve({ data: { ...data, id: 'con_new1' } });
          },
          get: () =>
            Promise.resolve({
              id: 'con_new1',
              name: 'someConnection',
              strategy: 'custom',
              options: {},
            }),
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => {
            // Return the newly created connection when listing by name
            if (params.name === 'someConnection') {
              return mockPagedData(params, 'connections', [
                { id: 'con_new1', name: 'someConnection', strategy: 'custom', options: {} },
              ]);
            }
            return mockPagedData(params, 'connections', []);
          },
          _getRestClient: () => ({}),
          clients: {
            get: () => Promise.resolve(mockPagedData({}, 'clients', [])),
            update: (connectionId) => {
              expect(connectionId).to.equal('con_new1');
              return Promise.resolve({});
            },
          },
        },
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [{ name: 'client1', client_id: 'client_id_1' }]),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        { connections: [{ name: 'someConnection', enabled_clients: ['client1'] }] },
      ]);
    });

    it('should preserve api_enable_groups in connection options', async () => {
      const auth0 = {
        connections: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data).to.deep.equal({
              name: 'google-workspace',
              strategy: 'google-apps',
              options: {
                domain: 'example.com',
                api_enable_groups: true,
              },
            });
            return Promise.resolve({ data: { ...data, id: 'con_google' } });
          },
          get: () =>
            Promise.resolve({
              id: 'con_google',
              name: 'google-workspace',
              strategy: 'google-apps',
              options: { domain: 'example.com', api_enable_groups: true },
            }),
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => {
            if (params.name === 'google-workspace') {
              return mockPagedData(params, 'connections', [
                {
                  id: 'con_google',
                  name: 'google-workspace',
                  strategy: 'google-apps',
                  options: { domain: 'example.com', api_enable_groups: true },
                },
              ]);
            }

            return mockPagedData(params, 'connections', []);
          },
          _getRestClient: () => ({}),
          clients: {
            get: () => Promise.resolve(mockPagedData({}, 'clients', [])),
            update: (connectionId) => {
              expect(connectionId).to.equal('con_google');
              return Promise.resolve({});
            },
          },
        },
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [{ name: 'client1', client_id: 'client_id_1' }]),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          connections: [
            {
              name: 'google-workspace',
              strategy: 'google-apps',
              enabled_clients: ['client1'],
              options: {
                domain: 'example.com',
                api_enable_groups: true,
              },
            },
          ],
        },
      ]);
    });

    it('should preserve client_id and allowed_audiences in google-oauth2 connection options', async () => {
      const options = {
        client_id: 'google-client-id',
        allowed_audiences: ['aud-1.apps.googleusercontent.com', 'aud-2.apps.googleusercontent.com'],
      };
      let created;
      const auth0 = {
        connections: {
          create: (data) => {
            created = data;
            return Promise.resolve({ data: { ...data, id: 'con_google' } });
          },
          get: () =>
            Promise.resolve({
              id: 'con_google',
              name: 'google-oauth2',
              strategy: 'google-oauth2',
              options,
            }),
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => {
            if (params.name === 'google-oauth2') {
              return mockPagedData(params, 'connections', [
                { id: 'con_google', name: 'google-oauth2', strategy: 'google-oauth2', options },
              ]);
            }

            return mockPagedData(params, 'connections', []);
          },
          _getRestClient: () => ({}),
          clients: {
            get: () => Promise.resolve(mockPagedData({}, 'clients', [])),
            update: () => Promise.resolve({}),
          },
        },
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [{ name: 'client1', client_id: 'client_id_1' }]),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          connections: [
            {
              name: 'google-oauth2',
              strategy: 'google-oauth2',
              enabled_clients: ['client1'],
              options,
            },
          ],
        },
      ]);

      expect(created.options).to.deep.equal(options);
    });

    it('should get connections', async () => {
      const clientId = 'rFeR6vyzQcDEgSUsASPeF4tXr3xbZhxE';
      let getEnabledClientsCalledOnce = false;
      const auth0 = {
        connections: {
          // Real API does NOT include enabled_clients in the list response;
          // they are fetched separately via connections.clients.get.
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', strategy: 'github', name: 'github' },
              { id: 'con2', strategy: 'auth0', name: 'db-should-be-ignored' },
            ]),
          clients: {
            get: () => {
              getEnabledClientsCalledOnce = true;
              return Promise.resolve(mockPagedData({}, 'clients', [{ client_id: clientId }]));
            },
          },
        },
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [{ name: 'test client', client_id: clientId }]),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const data = await handler.getType();
      expect(data).to.deep.equal([
        { id: 'con1', strategy: 'github', name: 'github', enabled_clients: [clientId] },
      ]);
      expect(getEnabledClientsCalledOnce).to.equal(true);
    });

    it('should limit enabled_clients enrichment to connections named in the import filter', async () => {
      const enrichedConnectionIds = [];
      const auth0 = {
        connections: {
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', strategy: 'github', name: 'in-config' },
              { id: 'con2', strategy: 'github', name: 'remote-only' },
            ]),
          clients: {
            get: (connectionId) => {
              enrichedConnectionIds.push(connectionId);
              return Promise.resolve(mockPagedData({}, 'clients', [{ client_id: 'client_a' }]));
            },
          },
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      handler.scimHandler.applyScimConfiguration = sinon.stub().resolves();
      // Simulate the import path having scoped enrichment to the local config.
      handler.enabledClientsEnrichmentFilter = new Set(['in-config']);

      const data = await handler.getType();

      // Only the connection present in the local config is fetched; the
      // remote-only connection is never enqueued into the request pool.
      expect(enrichedConnectionIds).to.deep.equal(['con1']);
      expect(data).to.have.length(2);
      const con1 = data.find((c) => c.id === 'con1');
      const con2 = data.find((c) => c.id === 'con2');
      expect(con1).to.have.property('enabled_clients').that.deep.equals(['client_a']);
      expect(con2).to.not.have.property('enabled_clients');
    });

    it('should include directory provisioning configuration for google-apps connections', async () => {
      const auth0 = {
        connections: {
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', strategy: 'google-apps', name: 'gsuite', options: {} },
            ]),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      sinon.stub(connections, 'getConnectionEnabledClients').resolves(undefined);
      const dirProvConfig = {
        mapping: [{ auth0: 'email', idp: 'mail' }],
        synchronize_automatically: true,
      };
      const dirProvConfigs = [
        {
          connection_id: 'con1',
          mapping: [{ auth0: 'email', idp: 'mail' }],
          synchronize_automatically: true,
        },
      ];
      sinon.stub(handler, 'getConnectionDirectoryProvisionings').resolves(dirProvConfigs);
      handler.scimHandler.applyScimConfiguration = sinon.stub().resolves();

      const data = await handler.getType();

      expect(handler.getConnectionDirectoryProvisionings.calledOnce).to.be.true;
      expect(data[0])
        .to.have.property('directory_provisioning_configuration')
        .that.deep.equals(dirProvConfig);
    });

    it('should include synchronized_groups in export when synchronize_groups is selected', async () => {
      const auth0 = {
        connections: {
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', strategy: 'google-apps', name: 'gsuite', options: {} },
            ]),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      sinon.stub(connections, 'getConnectionEnabledClients').resolves(undefined);
      const dirProvConfigs = [
        {
          connection_id: 'con1',
          mapping: [{ auth0: 'email', idp: 'mail' }],
          synchronize_automatically: false,
          synchronize_groups: 'selected',
        },
      ];
      const syncedGroups = [{ id: 'group1' }, { id: 'group2' }];
      sinon.stub(handler, 'getConnectionDirectoryProvisionings').resolves(dirProvConfigs);
      sinon.stub(handler, 'getConnectionSynchronizedGroups').resolves(syncedGroups);
      handler.scimHandler.applyScimConfiguration = sinon.stub().resolves();

      const data = await handler.getType();

      expect(handler.getConnectionSynchronizedGroups.calledOnceWith('con1')).to.be.true;
      expect(data[0])
        .to.have.property('directory_provisioning_configuration')
        .that.deep.equals({
          mapping: [{ auth0: 'email', idp: 'mail' }],
          synchronize_automatically: false,
          synchronize_groups: 'selected',
          synchronized_groups: syncedGroups,
        });
    });

    it('should export full group metadata (name, email, direct_members_count) when present in synchronized_groups', async () => {
      const auth0 = {
        connections: {
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', strategy: 'google-apps', name: 'gsuite', options: {} },
            ]),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      sinon.stub(connections, 'getConnectionEnabledClients').resolves(undefined);
      const dirProvConfigs = [
        {
          connection_id: 'con1',
          mapping: [{ auth0: 'email', idp: 'mail' }],
          synchronize_automatically: false,
          synchronize_groups: 'selected',
        },
      ];
      const syncedGroupsWithMetadata = [
        { id: 'group1', name: 'Engineering', email: 'eng@example.com', direct_members_count: 10 },
        { id: 'group2', name: 'Design', email: 'design@example.com', direct_members_count: 5 },
      ];
      sinon.stub(handler, 'getConnectionDirectoryProvisionings').resolves(dirProvConfigs);
      sinon.stub(handler, 'getConnectionSynchronizedGroups').resolves(syncedGroupsWithMetadata);
      handler.scimHandler.applyScimConfiguration = sinon.stub().resolves();

      const data = await handler.getType();

      expect(data[0].directory_provisioning_configuration.synchronized_groups).to.deep.equal(
        syncedGroupsWithMetadata
      );
    });

    it('should update connection', async () => {
      const auth0 = {
        connections: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('undefined');
            return Promise.resolve({ data });
          },
          update: function (id, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(id).to.be.a('string');
            expect(id).to.equal('con1');
            // Verify enabled_clients is NOT in the update payload (it's deprecated on this endpoint)
            expect(data).to.not.have.property('enabled_clients');
            expect(data).to.deep.equal({
              options: { passwordPolicy: 'testPolicy' },
              authentication: { active: false },
              connected_accounts: { active: false },
            });

            return Promise.resolve({ ...data, id });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'connections', [
              { name: 'someConnection', id: 'con1', strategy: 'custom' },
            ]),
          _getRestClient: () => ({}),
          clients: {
            update: (connectionId) => {
              expect(connectionId).to.equal('con1');
              return Promise.resolve({});
            },
          },
        },
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [
              { name: 'client1', client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Tec' },
            ]),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'someConnection',
          strategy: 'custom',
          enabled_clients: ['client1'],
          options: {
            passwordPolicy: 'testPolicy',
          },
          authentication: {
            active: false,
          },
          connected_accounts: {
            active: false,
          },
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should pass cross_app_access_requesting_app through in the update payload', async () => {
      const auth0 = {
        connections: {
          create: () => Promise.resolve({ data: {} }),
          update: function (id, data) {
            expect(id).to.equal('con1');
            expect(data).to.have.deep.property('cross_app_access_requesting_app', { active: true });
            return Promise.resolve({ ...data, id });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'connections', [
              { name: 'someConnection', id: 'con1', strategy: 'custom' },
            ]),
          _getRestClient: () => ({}),
          clients: {
            update: () => Promise.resolve({}),
          },
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'someConnection',
          strategy: 'custom',
          cross_app_access_requesting_app: { active: true },
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should pass cross_app_access_resource_app through in the update payload', async () => {
      const auth0 = {
        connections: {
          create: () => Promise.resolve({ data: {} }),
          update: function (id, data) {
            expect(id).to.equal('con1');
            expect(data).to.have.deep.property('cross_app_access_resource_app', {
              status: 'enabled',
            });
            return Promise.resolve({ ...data, id });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'connections', [
              { name: 'someConnection', id: 'con1', strategy: 'custom' },
            ]),
          _getRestClient: () => ({}),
          clients: {
            update: () => Promise.resolve({}),
          },
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'someConnection',
          strategy: 'custom',
          cross_app_access_resource_app: { status: 'enabled' },
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should convert client name with ID in idpinitiated.client_id', async () => {
      const auth0 = {
        connections: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.deep.equal({
              enabled_clients: ['YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Tec'],
              name: 'someConnection-2',
              strategy: 'custom',
              options: {
                passwordPolicy: 'testPolicy',
                idpinitiated: {
                  client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Tec',
                  client_protocol: 'samlp',
                  client_authorizequery: '',
                },
              },
            });
            return Promise.resolve({ data });
          },
          update: function (params, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.an('object');
            expect(params.id).to.equal('con1');
            expect(data).to.deep.equal({
              options: {
                passwordPolicy: 'testPolicy',
                idpinitiated: {
                  client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Teb',
                  client_protocol: 'samlp',
                  client_authorizequery: '',
                },
              },
            });

            return Promise.resolve({ data: { ...params, ...data } });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'connections', [
              { name: 'someSamlConnection', id: 'con1', strategy: 'samlp' },
            ]),
          clients: {
            get: () => Promise.resolve({ data: [] }),
            update: (connectionId, _payload) => {
              expect(connectionId).to.equal('con1');
              return Promise.resolve([]);
            },
          },
        },
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [
              { name: 'client1', client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Tec' },
              { name: 'idp-one', client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Teb' },
            ]),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      handler.scimHandler = scimHandlerMock;
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'someSamlConnection',
          strategy: 'samlp',
          enabled_clients: ['client1'],
          options: {
            passwordPolicy: 'testPolicy',
            idpinitiated: {
              client_id: 'idp-one',
              client_protocol: 'samlp',
              client_authorizequery: '',
            },
          },
        },
        {
          name: 'someConnection-2',
          strategy: 'custom',
          enabled_clients: ['client1'],
          options: {
            passwordPolicy: 'testPolicy',
            idpinitiated: {
              client_id: 'client1',
              client_protocol: 'samlp',
              client_authorizequery: '',
            },
          },
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should not resolve client names to dynamic CIMD clients', async () => {
      const auth0 = {
        connections: {
          list: (params) => mockPagedData(params, 'connections', []),
        },
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                name: 'My App',
                client_id: 'dynamic1',
                external_metadata_type: 'cimd',
                external_metadata_created_by: 'client',
              },
              { name: 'My App', client_id: 'managed1' },
            ]),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      handler.scimHandler = scimHandlerMock;
      const assets = {
        connections: [
          {
            name: 'someSamlConnection',
            strategy: 'samlp',
            enabled_clients: ['My App', 'dynamic1'],
            options: { idpinitiated: { client_id: 'My App' } },
          },
        ],
      };

      // A raw dynamic client_id still passes through unchanged.
      for (const changes of [
        await handler.calcChanges(assets),
        await handler.dryRunChanges(assets),
      ]) {
        expect(changes.create).to.have.lengthOf(1);
        expect(changes.create[0].enabled_clients).to.have.members(['managed1', 'dynamic1']);
        expect(changes.create[0].options.idpinitiated.client_id).to.equal('managed1');
      }
    });

    describe('unresolved options placeholders', () => {
      const MASK = '##CONNECTIONS_SAMLP_SECRET##';

      const run = async (
        existingOptions,
        localOptions,
        { strategy = 'samlp', existingStrategy = strategy, handlerConfig = config } = {}
      ) => {
        const auth0 = {
          connections: {
            list: (params) =>
              mockPagedData(params, 'connections', [
                {
                  id: 'con_saml',
                  name: 'saml-xaa',
                  strategy: existingStrategy,
                  options: existingOptions,
                },
              ]),
          },
          clients: { list: (params) => mockPagedData(params, 'clients', []) },
          pool,
        };
        const handler = new connections.default({
          client: pageClient(auth0),
          config: handlerConfig,
        });
        handler.scimHandler = scimHandlerMock;
        const assets = {
          connections: [{ name: 'saml-xaa', strategy, options: localOptions }],
        };
        return [await handler.calcChanges(assets), await handler.dryRunChanges(assets)];
      };

      it('should reuse the stored client_secret when the exported placeholder is unresolved', async () => {
        for (const changes of await run(
          { client_id: 'old-id', client_secret: 'stored-secret' },
          { client_id: 'new-id', client_secret: MASK }
        )) {
          expect(changes.update).to.have.lengthOf(1);
          expect(changes.update[0].options.client_secret).to.equal('stored-secret');
          expect(changes.update[0].options.client_id).to.equal('new-id');
        }
      });

      it('should leave the placeholder when no secret is stored', async () => {
        for (const changes of await run(
          { client_id: 'old-id' },
          { client_id: 'new-id', client_secret: MASK }
        )) {
          expect(changes.update[0].options.client_secret).to.equal(MASK);
        }
      });

      it('should not override an explicit client_secret', async () => {
        for (const changes of await run(
          { client_id: 'old-id', client_secret: 'stored-secret' },
          { client_id: 'new-id', client_secret: 'new-secret' }
        )) {
          expect(changes.update[0].options.client_secret).to.equal('new-secret');
        }
      });

      it('should not override an explicit empty client_secret', async () => {
        for (const changes of await run(
          { client_id: 'old-id', client_secret: 'stored-secret' },
          { client_id: 'new-id', client_secret: '' }
        )) {
          expect(changes.update[0].options.client_secret).to.equal('');
        }
      });

      it('should not override an explicit null client_secret', async () => {
        for (const changes of await run(
          { client_id: 'old-id', client_secret: 'stored-secret' },
          { client_id: 'new-id', client_secret: null }
        )) {
          expect(changes.update[0].options.client_secret).to.equal(null);
        }
      });

      it('should reuse the stored client_secret for non-samlp strategies too', async () => {
        for (const changes of await run(
          { client_id: 'old-id', client_secret: 'stored-oidc-secret' },
          { client_id: 'new-id', client_secret: '##CONNECTIONS_OIDC_SECRET##' },
          { strategy: 'oidc' }
        )) {
          expect(changes.update[0].options.client_secret).to.equal('stored-oidc-secret');
        }
      });

      it('should not copy a secret from a stored connection with a different strategy', async () => {
        for (const changes of await run(
          { client_id: 'old-id', client_secret: 'stored-secret' },
          { client_id: 'new-id', client_secret: MASK },
          { strategy: 'samlp', existingStrategy: 'oidc' }
        )) {
          expect(changes.update[0].options.client_secret).to.equal(MASK);
        }
      });

      it('should warn when the stored client_secret is reused', async () => {
        const warn = sinon.stub(log, 'warn');
        try {
          await run(
            { client_id: 'old-id', client_secret: 'stored-secret' },
            { client_id: 'new-id', client_secret: MASK }
          );
          const messages = warn.getCalls().map((c) => String(c.args[0]));
          expect(messages.some((m) => m.includes('saml-xaa') && m.includes(MASK))).to.equal(true);
          expect(messages.some((m) => m.includes('CONNECTIONS_SAMLP_SECRET'))).to.equal(true);
          // run() previews and applies on the same handler, which should warn once.
          expect(
            messages.filter((m) => m.startsWith('Reusing the stored options.client_secret'))
          ).to.have.lengthOf(1);
        } finally {
          warn.restore();
        }
      });

      it('should send the stored client_secret in the update payload', async () => {
        const auth0 = {
          connections: {
            create: () => Promise.resolve({ data: {} }),
            update: () => Promise.resolve({}),
            delete: () => Promise.resolve({ data: [] }),
            list: (params) =>
              mockPagedData(params, 'connections', [
                {
                  id: 'con_saml',
                  name: 'saml-xaa',
                  strategy: 'samlp',
                  options: { client_id: 'old-id', client_secret: 'stored-secret' },
                },
              ]),
            _getRestClient: () => ({}),
          },
          clients: { list: (params) => mockPagedData(params, 'clients', []) },
          pool: sequentialPool,
        };
        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.scimHandler = scimHandlerMock;

        await handler.processChanges({
          connections: [
            {
              name: 'saml-xaa',
              strategy: 'samlp',
              options: { client_id: 'new-id', client_secret: MASK },
            },
          ],
        });

        // Updates are routed through the SCIM override, which receives the final payload.
        expect(scimHandlerMock.updateOverride.calledOnce).to.equal(true);
        const [connectionId, payload] = scimHandlerMock.updateOverride.firstCall.args;
        expect(connectionId).to.equal('con_saml');
        expect(payload.options.client_secret).to.equal('stored-secret');
        expect(payload.options.client_id).to.equal('new-id');
      });

      it('should reuse stored values for any unresolved options placeholder, including nested ones', async () => {
        for (const changes of await run(
          {
            signingCert: 'stored-cert',
            idpinitiated: { client_authorizequery: 'stored-query' },
          },
          {
            signingCert: '##SAML_CERT##',
            idpinitiated: { client_authorizequery: '##SAML_QUERY##', client_protocol: 'samlp' },
          }
        )) {
          expect(changes.update[0].options.signingCert).to.equal('stored-cert');
          expect(changes.update[0].options.idpinitiated).to.deep.equal({
            client_authorizequery: 'stored-query',
            client_protocol: 'samlp',
          });
        }
      });

      it('should send the stored client_secret when options.client_secret is also in EXCLUDED_PROPS', async () => {
        const handlerConfig = (key) =>
          key === undefined
            ? { EXCLUDED_PROPS: { connections: ['options.client_secret'] } }
            : config(key);
        for (const changes of await run(
          { client_id: 'old-id', client_secret: 'stored-secret' },
          { client_id: 'new-id', client_secret: MASK },
          { handlerConfig }
        )) {
          expect(changes.update[0].options.client_secret).to.equal('stored-secret');
          expect(changes.update[0].options.client_id).to.equal('new-id');
        }
      });

      it('should ignore connections without options or without a matching stored connection', () => {
        const existing = [{ name: 'a', options: { client_secret: 'stored' } }];
        expect(connections.restoreUnresolvedOptions({ name: 'a' }, existing)).to.deep.equal({});
        expect(
          connections.restoreUnresolvedOptions(
            { name: 'b', options: { client_secret: MASK } },
            existing
          )
        ).to.deep.equal({});
        expect(
          connections.restoreUnresolvedOptions(
            { name: 'a', options: { client_secret: MASK } },
            null
          )
        ).to.deep.equal({});
      });

      it('should match a renamed connection by id, and fall back to name and strategy', () => {
        const warn = sinon.stub(log, 'warn');
        try {
          const existing = [
            {
              id: 'con_1',
              name: 'old-name',
              strategy: 'samlp',
              options: { client_secret: 'stored-secret' },
            },
          ];
          const local = { name: 'new-name', strategy: 'samlp', options: { client_secret: MASK } };

          expect(
            connections.restoreUnresolvedOptions({ ...local, id: 'con_1' }, existing, new Set())
          ).to.deep.equal({ options: { client_secret: 'stored-secret' } });
          expect(
            connections.restoreUnresolvedOptions({ ...local, id: 'con_other' }, existing, new Set())
          ).to.deep.equal({});
          expect(
            connections.restoreUnresolvedOptions(
              { ...local, id: 'con_other', name: 'old-name' },
              existing,
              new Set()
            )
          ).to.deep.equal({ options: { client_secret: 'stored-secret' } });
        } finally {
          warn.restore();
        }
      });
    });

    describe('assertion_decryption_settings preservation', () => {
      const stored = { algorithm_profile: 'v2026-1', algorithm_exceptions: ['rsa-1_5'] };

      const run = async (existingOptions, localOptions, { existingStrategy = 'samlp' } = {}) => {
        const auth0 = {
          connections: {
            list: (params) =>
              mockPagedData(params, 'connections', [
                {
                  id: 'con_saml',
                  name: 'saml-conn',
                  strategy: existingStrategy,
                  options: existingOptions,
                },
              ]),
          },
          clients: { list: (params) => mockPagedData(params, 'clients', []) },
          pool,
        };
        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.scimHandler = scimHandlerMock;
        const assets = {
          connections: [{ name: 'saml-conn', strategy: 'samlp', options: localOptions }],
        };
        return [await handler.calcChanges(assets), await handler.dryRunChanges(assets)];
      };

      it('should keep the live value when the local options omit it', async () => {
        for (const changes of await run(
          { signInEndpoint: 'https://old', assertion_decryption_settings: stored },
          { signInEndpoint: 'https://new' }
        )) {
          expect(changes.update).to.have.lengthOf(1);
          expect(changes.update[0].options.signInEndpoint).to.equal('https://new');
          expect(changes.update[0].options.assertion_decryption_settings).to.deep.equal(stored);
        }
      });

      it('should keep the live value when the local value is null', async () => {
        for (const changes of await run(
          { signInEndpoint: 'https://old', assertion_decryption_settings: stored },
          { signInEndpoint: 'https://new', assertion_decryption_settings: null }
        )) {
          expect(changes.update[0].options.assertion_decryption_settings).to.deep.equal(stored);
        }
      });

      it('should not override a value defined locally', async () => {
        const local = { algorithm_profile: 'v2026-1' };
        for (const changes of await run(
          { signInEndpoint: 'https://old', assertion_decryption_settings: stored },
          { signInEndpoint: 'https://new', assertion_decryption_settings: local }
        )) {
          expect(changes.update[0].options.assertion_decryption_settings).to.deep.equal(local);
        }
      });

      it('should not add the field when the live connection has none', async () => {
        for (const changes of await run(
          { signInEndpoint: 'https://old' },
          { signInEndpoint: 'https://new' }
        )) {
          expect(changes.update[0].options).to.not.have.property('assertion_decryption_settings');
        }
      });

      it('should not copy the value from a stored connection with a different strategy', async () => {
        for (const changes of await run(
          { signInEndpoint: 'https://old', assertion_decryption_settings: stored },
          { signInEndpoint: 'https://new' },
          { existingStrategy: 'pingfederate' }
        )) {
          expect(changes.update[0].options).to.not.have.property('assertion_decryption_settings');
        }
      });

      it('should ignore connections without options or without a matching stored connection', () => {
        const existing = [{ name: 'a', options: { assertion_decryption_settings: stored } }];
        expect(
          connections.preserveAssertionDecryptionSettings({ name: 'a' }, existing)
        ).to.deep.equal({});
        expect(
          connections.preserveAssertionDecryptionSettings({ name: 'b', options: {} }, existing)
        ).to.deep.equal({});
        expect(
          connections.preserveAssertionDecryptionSettings({ name: 'a', options: {} }, null)
        ).to.deep.equal({});
      });

      it('should copy the stored setting into empty local options', () => {
        const existing = [
          { name: 'a', strategy: 'samlp', options: { assertion_decryption_settings: stored } },
        ];
        expect(
          connections.preserveAssertionDecryptionSettings(
            { name: 'a', strategy: 'samlp', options: {} },
            existing
          )
        ).to.deep.equal({ options: { assertion_decryption_settings: stored } });
      });

      it('should match a renamed connection by id', () => {
        const existing = [
          {
            id: 'con_1',
            name: 'old-name',
            strategy: 'samlp',
            options: { assertion_decryption_settings: stored },
          },
        ];
        expect(
          connections.preserveAssertionDecryptionSettings(
            { id: 'con_1', name: 'new-name', strategy: 'samlp', options: {} },
            existing
          )
        ).to.deep.equal({ options: { assertion_decryption_settings: stored } });
      });

      it('should fall back to name and strategy when the id is not found', () => {
        const existing = [
          {
            id: 'con_1',
            name: 'a',
            strategy: 'samlp',
            options: { assertion_decryption_settings: stored },
          },
        ];
        expect(
          connections.preserveAssertionDecryptionSettings(
            { id: 'con_other', name: 'a', strategy: 'samlp', options: {} },
            existing
          )
        ).to.deep.equal({ options: { assertion_decryption_settings: stored } });
      });

      it('should preserve the setting for pingfederate connections', () => {
        const existing = [
          {
            name: 'ping',
            strategy: 'pingfederate',
            options: { assertion_decryption_settings: stored },
          },
        ];
        expect(
          connections.preserveAssertionDecryptionSettings(
            {
              name: 'ping',
              strategy: 'pingfederate',
              options: { pingFederateBaseUrl: 'https://x' },
            },
            existing
          )
        ).to.deep.equal({
          options: { pingFederateBaseUrl: 'https://x', assertion_decryption_settings: stored },
        });
      });

      it('should send the live value in the update payload', async () => {
        const auth0 = {
          connections: {
            create: () => Promise.resolve({ data: {} }),
            update: () => Promise.resolve({}),
            delete: () => Promise.resolve({ data: [] }),
            list: (params) =>
              mockPagedData(params, 'connections', [
                {
                  id: 'con_saml',
                  name: 'saml-conn',
                  strategy: 'samlp',
                  options: { signInEndpoint: 'https://old', assertion_decryption_settings: stored },
                },
              ]),
            _getRestClient: () => ({}),
          },
          clients: { list: (params) => mockPagedData(params, 'clients', []) },
          pool: sequentialPool,
        };
        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.scimHandler = scimHandlerMock;

        await handler.processChanges({
          connections: [
            { name: 'saml-conn', strategy: 'samlp', options: { signInEndpoint: 'https://new' } },
          ],
        });

        const [, payload] = scimHandlerMock.updateOverride.lastCall.args;
        expect(payload.options.assertion_decryption_settings).to.deep.equal(stored);
      });
    });

    it('should process directory provisioning create and update operations', async () => {
      const poolExecutor = {
        addEachTask: ({ data, generator }) => ({
          promise: async () => {
            // run all tasks sequentially to preserve order
            for (const item of data || []) {
              await generator(item);
            }
          },
        }),
      };

      const auth0 = {
        connections: {
          directoryProvisioning: {},
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool: poolExecutor,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      handler.existing = [
        {
          id: 'con1',
          name: 'gsuite-existing',
          strategy: 'google-apps',
          directory_provisioning_configuration: { mapping: [{ auth0: 'email', idp: 'mail' }] },
        },
      ];

      const updateStub = sinon
        .stub(handler, 'updateConnectionDirectoryProvisioning')
        .resolves(undefined);
      const createStub = sinon
        .stub(handler, 'createConnectionDirectoryProvisioning')
        .resolves(undefined);
      const deleteStub = sinon
        .stub(handler, 'deleteConnectionDirectoryProvisioning')
        .resolves(undefined);

      await handler.processConnectionDirectoryProvisioning({
        create: [
          {
            id: 'con2',
            name: 'gsuite-new',
            strategy: 'google-apps',
            directory_provisioning_configuration: {
              mapping: [{ auth0: 'name', idp: 'displayName' }],
            },
          },
        ],
        update: [
          {
            id: 'con1',
            name: 'gsuite-existing',
            strategy: 'google-apps',
            directory_provisioning_configuration: { mapping: [{ auth0: 'email', idp: 'mail' }] },
          },
        ],
        conflicts: [],
        del: [],
      });

      expect(updateStub.calledOnceWith('con1', sinon.match.object)).to.be.true;
      expect(createStub.calledOnceWith('con2', sinon.match.object)).to.be.true;
      expect(deleteStub.called).to.be.false;
    });

    describe('directory provisioning helpers', () => {
      const sampleMapping = [
        { idp: 'id', auth0: 'external_id' },
        { idp: 'primaryEmail', auth0: 'email' },
        { idp: 'name.givenName', auth0: 'given_name' },
        { idp: 'name.familyName', auth0: 'family_name' },
      ];

      it('should create directory provisioning configuration (POST)', async () => {
        const createStub = sinon.stub().resolves();
        const auth0 = {
          connections: {
            directoryProvisioning: {
              create: createStub,
            },
          },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        await handler.createConnectionDirectoryProvisioning('con-post', {
          mapping: sampleMapping,
        });

        expect(createStub.calledOnceWith('con-post', sinon.match.has('mapping', sampleMapping))).to
          .be.true;
      });

      it('should retrieve directory provisioning configurations list', async () => {
        const dirProvConfigs = [
          {
            connection_id: 'con1',
            mapping: sampleMapping,
            synchronize_automatically: true,
          },
          {
            connection_id: 'con2',
            mapping: sampleMapping,
            synchronize_automatically: false,
          },
        ];

        const auth0 = {
          connections: {
            directoryProvisioning: {
              list: (params) => mockPagedData(params, 'directory-provisioning', dirProvConfigs),
            },
          },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        const result = await handler.getConnectionDirectoryProvisionings();

        expect(result).to.deep.equal(dirProvConfigs);
      });

      it('should update directory provisioning configuration (PATCH)', async () => {
        const updateStub = sinon.stub().resolves();
        const auth0 = {
          connections: {
            directoryProvisioning: {
              update: updateStub,
            },
          },
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        await handler.updateConnectionDirectoryProvisioning('con-patch', {
          mapping: sampleMapping,
          synchronize_automatically: false,
        });

        expect(
          updateStub.calledOnceWith('con-patch', {
            mapping: sampleMapping,
            synchronize_automatically: false,
          })
        ).to.be.true;
      });

      it('should delete directory provisioning configuration (DELETE)', async () => {
        const deleteStub = sinon.stub().resolves();
        const auth0 = {
          connections: {
            directoryProvisioning: {
              delete: deleteStub,
            },
          },
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        await handler.deleteConnectionDirectoryProvisioning('con-del');

        expect(deleteStub.calledOnceWith('con-del')).to.be.true;
      });

      it('should include synchronize_groups in create payload', async () => {
        const createStub = sinon.stub().resolves();
        const auth0 = {
          connections: { directoryProvisioning: { create: createStub } },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        await handler.createConnectionDirectoryProvisioning('con1', {
          mapping: sampleMapping,
          synchronize_groups: 'selected',
        });

        expect(
          createStub.calledOnceWith(
            'con1',
            sinon.match({ mapping: sampleMapping, synchronize_groups: 'selected' })
          )
        ).to.be.true;
      });

      it('should omit synchronize_groups from create payload when not provided', async () => {
        const createStub = sinon.stub().resolves();
        const auth0 = {
          connections: { directoryProvisioning: { create: createStub } },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        await handler.createConnectionDirectoryProvisioning('con1', { mapping: sampleMapping });

        const calledPayload = createStub.firstCall.args[1];
        expect(calledPayload).to.not.have.property('synchronize_groups');
      });

      it('should include synchronize_groups in update payload', async () => {
        const updateStub = sinon.stub().resolves();
        const auth0 = { connections: { directoryProvisioning: { update: updateStub } } };

        const handler = new connections.default({ client: pageClient(auth0), config });
        await handler.updateConnectionDirectoryProvisioning('con1', {
          mapping: sampleMapping,
          synchronize_automatically: true,
          synchronize_groups: 'all',
        });

        expect(
          updateStub.calledOnceWith(
            'con1',
            sinon.match({ synchronize_groups: 'all', synchronize_automatically: true })
          )
        ).to.be.true;
      });

      it('should omit synchronize_groups from update payload when not provided', async () => {
        const updateStub = sinon.stub().resolves();
        const auth0 = { connections: { directoryProvisioning: { update: updateStub } } };

        const handler = new connections.default({ client: pageClient(auth0), config });
        await handler.updateConnectionDirectoryProvisioning('con1', {
          mapping: sampleMapping,
          synchronize_automatically: false,
        });

        const calledPayload = updateStub.firstCall.args[1];
        expect(calledPayload).to.not.have.property('synchronize_groups');
      });

      it('should fetch and paginate synchronized groups', async () => {
        const page1 = {
          data: [{ id: 'group1' }, { id: 'group2' }],
          hasNextPage: sinon.stub().onFirstCall().returns(true).onSecondCall().returns(false),
        };
        page1.getNextPage = sinon.stub().resolves({
          data: [{ id: 'group3' }],
          hasNextPage: sinon.stub().returns(false),
        });

        const auth0 = {
          connections: {
            directoryProvisioning: {
              listSynchronizedGroups: sinon.stub().resolves(page1),
            },
          },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        const result = await handler.getConnectionSynchronizedGroups('con1');

        expect(result).to.deep.equal([{ id: 'group1' }, { id: 'group2' }, { id: 'group3' }]);
      });

      it('should preserve full group metadata (name, email, direct_members_count) across pages', async () => {
        const page1 = {
          data: [
            {
              id: 'group1',
              name: 'Engineering',
              email: 'eng@example.com',
              direct_members_count: 10,
            },
            { id: 'group2', name: 'Design', email: 'design@example.com', direct_members_count: 5 },
          ],
          hasNextPage: sinon.stub().onFirstCall().returns(true).onSecondCall().returns(false),
        };
        page1.getNextPage = sinon.stub().resolves({
          data: [{ id: 'group3', name: 'Ops', email: 'ops@example.com', direct_members_count: 3 }],
          hasNextPage: sinon.stub().returns(false),
        });

        const auth0 = {
          connections: {
            directoryProvisioning: {
              listSynchronizedGroups: sinon.stub().resolves(page1),
            },
          },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        const result = await handler.getConnectionSynchronizedGroups('con1');

        expect(result).to.deep.equal([
          { id: 'group1', name: 'Engineering', email: 'eng@example.com', direct_members_count: 10 },
          { id: 'group2', name: 'Design', email: 'design@example.com', direct_members_count: 5 },
          { id: 'group3', name: 'Ops', email: 'ops@example.com', direct_members_count: 3 },
        ]);
      });

      it('should omit undefined metadata fields and only include id when metadata is absent', async () => {
        const page1 = {
          data: [{ id: 'group1' }, { id: 'group2' }],
          hasNextPage: sinon.stub().returns(false),
        };

        const auth0 = {
          connections: {
            directoryProvisioning: {
              listSynchronizedGroups: sinon.stub().resolves(page1),
            },
          },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        const result = await handler.getConnectionSynchronizedGroups('con1');

        expect(result).to.deep.equal([{ id: 'group1' }, { id: 'group2' }]);
        expect(result[0]).to.not.have.property('name');
        expect(result[0]).to.not.have.property('email');
        expect(result[0]).to.not.have.property('direct_members_count');
      });

      it('should return null and log warning when listSynchronizedGroups returns 403', async () => {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        err.body = { message: 'Feature not enabled' };

        const auth0 = {
          connections: {
            directoryProvisioning: {
              listSynchronizedGroups: sinon.stub().rejects(err),
            },
          },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        const result = await handler.getConnectionSynchronizedGroups('con1');

        expect(result).to.be.null;
      });

      it('should call set() when updating synchronized groups', async () => {
        const setStub = sinon.stub().resolves();
        const auth0 = {
          connections: { directoryProvisioning: { set: setStub } },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        await handler.updateConnectionSynchronizedGroups('con1', [
          { id: 'group1' },
          { id: 'group2' },
        ]);

        expect(
          setStub.calledOnceWith('con1', {
            groups: [{ id: 'group1' }, { id: 'group2' }],
          })
        ).to.be.true;
      });

      it('should pass full group objects (name, email, direct_members_count) to set()', async () => {
        const setStub = sinon.stub().resolves();
        const auth0 = {
          connections: { directoryProvisioning: { set: setStub } },
          pool,
        };

        const fullGroups = [
          { id: 'group1', name: 'Engineering', email: 'eng@example.com', direct_members_count: 10 },
          { id: 'group2', name: 'Design', email: 'design@example.com', direct_members_count: 5 },
        ];

        const handler = new connections.default({ client: pageClient(auth0), config });
        await handler.updateConnectionSynchronizedGroups('con1', fullGroups);

        expect(setStub.calledOnceWith('con1', { groups: fullGroups })).to.be.true;
      });

      it('should call set() for connections with synchronize_groups === selected in processConnectionDirectoryProvisioning', async () => {
        const poolExecutor = {
          addEachTask: ({ data, generator }) => ({
            promise: async () => {
              for (const item of data || []) await generator(item);
            },
          }),
        };

        const auth0 = {
          connections: { directoryProvisioning: {} },
          clients: { list: (params) => mockPagedData(params, 'clients', []) },
          pool: poolExecutor,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.existing = [];

        const setSyncGroupsStub = sinon
          .stub(handler, 'updateConnectionSynchronizedGroups')
          .resolves();
        const createStub = sinon.stub(handler, 'createConnectionDirectoryProvisioning').resolves();

        await handler.processConnectionDirectoryProvisioning({
          create: [
            {
              id: 'con1',
              name: 'gsuite-new',
              strategy: 'google-apps',
              directory_provisioning_configuration: {
                mapping: sampleMapping,
                synchronize_groups: 'selected',
                synchronized_groups: [{ id: 'group1' }],
              },
            },
          ],
          update: [],
          conflicts: [],
          del: [],
        });

        expect(createStub.calledOnce).to.be.true;
        expect(setSyncGroupsStub.calledOnceWith('con1', [{ id: 'group1' }])).to.be.true;
      });

      it('should pass full group objects to updateConnectionSynchronizedGroups when synchronize_groups is selected', async () => {
        const poolExecutor = {
          addEachTask: ({ data, generator }) => ({
            promise: async () => {
              for (const item of data || []) await generator(item);
            },
          }),
        };

        const auth0 = {
          connections: { directoryProvisioning: {} },
          clients: { list: (params) => mockPagedData(params, 'clients', []) },
          pool: poolExecutor,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.existing = [];

        const setSyncGroupsStub = sinon
          .stub(handler, 'updateConnectionSynchronizedGroups')
          .resolves();
        sinon.stub(handler, 'createConnectionDirectoryProvisioning').resolves();

        const fullGroups = [
          { id: 'group1', name: 'Engineering', email: 'eng@example.com', direct_members_count: 10 },
          { id: 'group2', name: 'Design', email: 'design@example.com', direct_members_count: 5 },
        ];

        await handler.processConnectionDirectoryProvisioning({
          create: [
            {
              id: 'con1',
              name: 'gsuite-new',
              strategy: 'google-apps',
              directory_provisioning_configuration: {
                mapping: sampleMapping,
                synchronize_groups: 'selected',
                synchronized_groups: fullGroups,
              },
            },
          ],
          update: [],
          conflicts: [],
          del: [],
        });

        expect(setSyncGroupsStub.calledOnceWith('con1', fullGroups)).to.be.true;
      });

      it('should not call set() when synchronize_groups is not selected', async () => {
        const poolExecutor = {
          addEachTask: ({ data, generator }) => ({
            promise: async () => {
              for (const item of data || []) await generator(item);
            },
          }),
        };

        const auth0 = {
          connections: { directoryProvisioning: {} },
          clients: { list: (params) => mockPagedData(params, 'clients', []) },
          pool: poolExecutor,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.existing = [];

        const setSyncGroupsStub = sinon
          .stub(handler, 'updateConnectionSynchronizedGroups')
          .resolves();
        sinon.stub(handler, 'createConnectionDirectoryProvisioning').resolves();

        await handler.processConnectionDirectoryProvisioning({
          create: [
            {
              id: 'con1',
              name: 'gsuite-new',
              strategy: 'google-apps',
              directory_provisioning_configuration: {
                mapping: sampleMapping,
                synchronize_groups: 'all',
              },
            },
          ],
          update: [],
          conflicts: [],
          del: [],
        });

        expect(setSyncGroupsStub.called).to.be.false;
      });
    });

    it('should keep client ID in idpinitiated.client_id', async () => {
      const auth0 = {
        connections: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.deep.equal({
              name: 'someConnection-2',
              strategy: 'custom',
              options: {
                passwordPolicy: 'testPolicy',
                idpinitiated: {
                  client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Ted',
                  client_protocol: 'samlp',
                  client_authorizequery: '',
                },
              },
            });
            return Promise.resolve({ data });
          },
          update: function (params, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.an('object');
            expect(params.id).to.equal('con1');
            expect(data).to.deep.equal({
              options: {
                passwordPolicy: 'testPolicy',
                idpinitiated: {
                  client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Teb',
                  client_protocol: 'samlp',
                  client_authorizequery: '',
                },
              },
            });

            return Promise.resolve({ data: { ...params, ...data } });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'connections', [
              { name: 'someSamlConnection', id: 'con1', strategy: 'samlp' },
            ]),
          _getRestClient: () => ({}),
          clients: {
            get: () => Promise.resolve({ data: [] }),
            update: (connectionId) => {
              expect(connectionId).to.equal('con1');
              return Promise.resolve([]);
            },
          },
        },
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [
              { name: 'client1', client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Tec' },
              { name: 'idp-one', client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Teb' },
            ]),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      handler.scimHandler = scimHandlerMock;
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'someSamlConnection',
          strategy: 'samlp',
          enabled_clients: ['client1'],
          options: {
            passwordPolicy: 'testPolicy',
            idpinitiated: {
              client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Teb',
              client_protocol: 'samlp',
              client_authorizequery: '',
            },
          },
        },
        {
          name: 'someConnection-2',
          strategy: 'custom',
          enabled_clients: ['client1'],
          options: {
            passwordPolicy: 'testPolicy',
            idpinitiated: {
              client_id: 'YwqVtt8W3pw5AuEz3B2Kse9l2Ruy7Ted',
              client_protocol: 'samlp',
              client_authorizequery: '',
            },
          },
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should not add a client_id to idpinitiated when login is disabled', () => {
      const handler = new connections.default({ client: pageClient({ pool }), config });
      const connection = {
        options: {
          passwordPolicy: 'testPolicy',
          idpinitiated: { enabled: false },
        },
      };

      const formatted = handler.getFormattedOptions(connection, [
        { name: 'client1', client_id: 'client1-id' },
      ]);

      expect(formatted.options.idpinitiated).to.deep.equal({ enabled: false });
    });

    // If client is excluded and in the existing connection this client is enabled, it should keep enabled
    // If client is excluded and in the existing connection this client is disabled, it should keep disabled
    it('should handle excluded clients properly', async () => {
      const auth0 = {
        connections: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('undefined');
            return Promise.resolve({ data });
          },
          update: function (id, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(id).to.be.a('string');
            expect(id).to.equal('con1');
            expect(data).to.deep.equal({
              options: { passwordPolicy: 'testPolicy' },
            });

            return Promise.resolve({ ...data, id });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'connections', [
              {
                name: 'someConnection',
                id: 'con1',
                strategy: 'custom',
                enabled_clients: ['excluded-one-id'],
              },
            ]),
          _getRestClient: () => ({}),
          clients: {
            get: () => Promise.resolve(mockPagedData({}, 'clients', [])),
            update: (connectionId) => {
              expect(connectionId).to.equal('con1');
              return Promise.resolve({});
            },
          },
        },
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [
              { name: 'client1', client_id: 'client1-id' },
              { name: 'excluded-one', client_id: 'excluded-one-id' },
              { name: 'excluded-two', client_id: 'excluded-two-id' },
            ]),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'someConnection',
          strategy: 'custom',
          enabled_clients: ['client1', 'excluded-one', 'excluded-two'],
          options: {
            passwordPolicy: 'testPolicy',
          },
        },
      ];

      await stageFn.apply(handler, [
        { connections: data, exclude: { clients: ['excluded-one', 'excluded-two'] } },
      ]);
    });

    it('should delete connection and create another one instead', async () => {
      const auth0 = {
        connections: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('someConnection');
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: function (params) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.a('string');
            expect(params).to.equal('con1');

            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', name: 'existingConnection', strategy: 'custom' },
            ]),
          _getRestClient: () => ({}),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'someConnection',
          strategy: 'custom',
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should delete all connections', async () => {
      let removed = false;
      const auth0 = {
        connections: {
          create: () => Promise.resolve({ data: [] }),
          update: () => Promise.resolve({ data: [] }),
          delete: function (params) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.a('string');
            expect(params).to.equal('con1');
            removed = true;
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', name: 'existingConnection', strategy: 'custom' },
            ]),
          _getRestClient: () => ({}),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ connections: [] }]);
      expect(removed).to.equal(true);
    });

    it('should not remove if it is not allowed by config', async () => {
      config.data.AUTH0_ALLOW_DELETE = false;
      const auth0 = {
        connections: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: function (params) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.an('undefined');
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', name: 'existingConnection', strategy: 'custom' },
            ]),
          _getRestClient: () => ({}),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'someConnection',
          strategy: 'custom',
        },
      ];

      await stageFn.apply(handler, [{ connections: data }]);
    });

    it('should not remove connections if run by extension', async () => {
      config.data = {
        EXTENSION_SECRET: 'some-secret',
      };
      const auth0 = {
        connections: {
          create: () => Promise.resolve({ data: undefined }),
          update: () => Promise.resolve({ data: [] }),
          delete: function (params) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.an('undefined');
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', name: 'existingConnection', strategy: 'custom' },
            ]),
          _getRestClient: () => ({}),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ connections: [] }]);
    });

    it('should not remove/create/update excluded connections', async () => {
      config.data = {
        EXTENSION_SECRET: false,
        AUTH0_ALLOW_DELETE: true,
      };
      const auth0 = {
        connections: {
          create: (params) => {
            expect(params).to.be.an('undefined');
            return Promise.resolve({ data: [] });
          },
          update: (params) => {
            expect(params).to.be.an('undefined');
            return Promise.resolve({ data: [] });
          },
          delete: function (params) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.an('undefined');
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con1', name: 'existing1', strategy: 'custom' },
              { id: 'con2', name: 'existing2', strategy: 'custom' },
            ]),
          _getRestClient: () => ({}),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const assets = {
        exclude: {
          connections: ['existing1', 'existing2', 'existing3'],
        },
        connections: [{ name: 'existing3', strategy: 'custom' }],
      };

      await stageFn.apply(handler, [assets]);
    });
  });
});

describe('#connections enabled clients functionality', () => {
  const {
    getConnectionEnabledClients,
    updateConnectionEnabledClients,
    processConnectionEnabledClients,
  } = connections;

  let mockAuth0Client;

  beforeEach(() => {
    // Mock Auth0 client
    mockAuth0Client = {
      connections: {
        clients: {
          get: sinon.stub(),
          update: sinon.stub(),
        },
        list: sinon.stub(),
      },
    };
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('#getConnectionEnabledClients', () => {
    it('should return array of client IDs from a single-page SDK PagedResponse', async () => {
      const connectionId = 'con_123';
      // Auth0 SDK v5 .get() returns a PagedResponse object, not a flat array
      mockAuth0Client.connections.clients.get.resolves(
        mockPagedData({}, 'clients', [
          { client_id: 'client_1' },
          { client_id: 'client_2' },
          { client_id: 'client_3' },
        ])
      );

      const result = await getConnectionEnabledClients(mockAuth0Client, connectionId);

      expect(result).to.deep.equal(['client_1', 'client_2', 'client_3']);
      sinon.assert.calledOnceWithExactly(mockAuth0Client.connections.clients.get, connectionId, {
        take: 100,
      });
    });

    it('should return empty array when no enabled clients', async () => {
      const connectionId = 'con_123';
      mockAuth0Client.connections.clients.get.resolves(mockPagedData({}, 'clients', []));

      const result = await getConnectionEnabledClients(mockAuth0Client, connectionId);

      expect(result).to.deep.equal([]);
    });

    it('should follow hasNextPage/getNextPage to collect all pages', async () => {
      const connectionId = 'con_123';

      // Simulate two pages via the PagedResponse format
      mockAuth0Client.connections.clients.get.resolves(
        mockPagedData(
          {},
          'clients',
          [{ client_id: 'client_1' }, { client_id: 'client_2' }],
          [[{ client_id: 'client_3' }, { client_id: 'client_4' }]]
        )
      );

      const result = await getConnectionEnabledClients(mockAuth0Client, connectionId);

      expect(result).to.deep.equal(['client_1', 'client_2', 'client_3', 'client_4']);
    });

    it('should return null without throwing when .get() rejects', async () => {
      const connectionId = 'con_123';
      mockAuth0Client.connections.clients.get.rejects(new Error('network error'));

      const result = await getConnectionEnabledClients(mockAuth0Client, connectionId);

      expect(result).to.be.null;
    });

    it('should return null without throwing when connectionId is empty', async () => {
      const result = await getConnectionEnabledClients(mockAuth0Client, '');
      expect(result).to.be.null;
      sinon.assert.notCalled(mockAuth0Client.connections.clients.get);
    });

    // Regression test for the bug introduced in commit 7e07417:
    // paginate() was called with .get() instead of .list(), bypassing the pagedClient proxy.
    // The SDK v5 .get() returns a PagedResponse object; calling .filter() on it threw a
    // TypeError that was silently swallowed, causing enabled_clients to be absent from exports.
    it('should not silently drop clients when SDK returns a PagedResponse (regression: 7e07417)', async () => {
      const connectionId = 'con_regression';
      const pagedResponse = mockPagedData({}, 'clients', [
        { client_id: 'client_a' },
        { client_id: 'client_b' },
      ]);

      // Confirm the mock is a PagedResponse object (has .data), not a flat array
      expect(Array.isArray(pagedResponse)).to.equal(false);
      expect(pagedResponse.data).to.be.an('array');

      mockAuth0Client.connections.clients.get.resolves(pagedResponse);

      const result = await getConnectionEnabledClients(mockAuth0Client, connectionId);

      // Before the fix, result was null because .filter() threw on the PagedResponse object
      expect(result).to.deep.equal(['client_a', 'client_b']);
    });
  });

  describe('#updateConnectionEnabledClients', () => {
    it('should update enabled clients successfully with no existing clients', async () => {
      const connectionId = 'con_123';
      const enabledClientIds = ['client_1', 'client_2', 'client_3'];
      const typeName = 'connection';
      const existingConnections = [{ id: 'con_123', name: 'test-connection', enabled_clients: [] }];

      mockAuth0Client.connections.clients.update.resolves();

      const result = await updateConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        connectionId,
        enabledClientIds,
        existingConnections
      );

      expect(result).to.equal(true);
      sinon.assert.calledOnceWithExactly(mockAuth0Client.connections.clients.update, connectionId, [
        { client_id: 'client_1', status: true },
        { client_id: 'client_2', status: true },
        { client_id: 'client_3', status: true },
      ]);
    });

    it('should update enabled clients with more than 50 clients', async () => {
      const connectionId = 'con_123';
      const enabledClientIds = Array.from({ length: 60 }, (_, i) => `client_${i + 1}`);
      const typeName = 'connection';
      const existingConnections = [{ id: 'con_123', name: 'test-connection', enabled_clients: [] }];

      mockAuth0Client.connections.clients.update.resolves();

      const result = await updateConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        connectionId,
        enabledClientIds,
        existingConnections
      );

      expect(result).to.equal(true);
      sinon.assert.calledTwice(mockAuth0Client.connections.clients.update);

      const firstCall = mockAuth0Client.connections.clients.update.getCall(0);
      expect(firstCall.args[0]).to.equal(connectionId);
      expect(firstCall.args[1]).to.have.length(50);
      expect(firstCall.args[1][0]).to.deep.equal({ client_id: 'client_1', status: true });
      expect(firstCall.args[1][49]).to.deep.equal({ client_id: 'client_50', status: true });

      const secondCall = mockAuth0Client.connections.clients.update.getCall(1);
      expect(secondCall.args[0]).to.equal(connectionId);
      expect(secondCall.args[1]).to.have.length(10);
      expect(secondCall.args[1][0]).to.deep.equal({ client_id: 'client_51', status: true });
      expect(secondCall.args[1][9]).to.deep.equal({ client_id: 'client_60', status: true });
    });

    it('should skip update when enabled clients are unchanged', async () => {
      const connectionId = 'con_123';
      const enabledClientIds = ['client_1', 'client_2', 'client_3'];
      const typeName = 'connection';
      const existingConnections = [
        {
          id: 'con_123',
          name: 'test-connection',
          enabled_clients: ['client_1', 'client_2', 'client_3'],
        },
      ];

      mockAuth0Client.connections.clients.update.resolves();

      const result = await updateConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        connectionId,
        enabledClientIds,
        existingConnections
      );

      expect(result).to.equal(true);
      sinon.assert.notCalled(mockAuth0Client.connections.clients.update);
    });

    it('should disable removed clients', async () => {
      const connectionId = 'con_123';
      const enabledClientIds = ['client_1', 'client_2'];
      const typeName = 'connection';
      const existingConnections = [
        {
          id: 'con_123',
          name: 'test-connection',
          enabled_clients: ['client_1', 'client_2', 'client_3', 'client_4'],
        },
      ];

      mockAuth0Client.connections.clients.update.resolves();

      const result = await updateConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        connectionId,
        enabledClientIds,
        existingConnections
      );

      expect(result).to.equal(true);
      sinon.assert.calledOnceWithExactly(mockAuth0Client.connections.clients.update, connectionId, [
        { client_id: 'client_1', status: true },
        { client_id: 'client_2', status: true },
        { client_id: 'client_3', status: false },
        { client_id: 'client_4', status: false },
      ]);
    });

    it('should enable new clients and disable removed clients in one operation', async () => {
      const connectionId = 'con_123';
      const enabledClientIds = ['client_2', 'client_3', 'client_5'];
      const typeName = 'connection';
      const existingConnections = [
        {
          id: 'con_123',
          name: 'test-connection',
          enabled_clients: ['client_1', 'client_2', 'client_4'],
        },
      ];

      mockAuth0Client.connections.clients.update.resolves();

      const result = await updateConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        connectionId,
        enabledClientIds,
        existingConnections
      );

      expect(result).to.equal(true);
      sinon.assert.calledOnceWithExactly(mockAuth0Client.connections.clients.update, connectionId, [
        { client_id: 'client_2', status: true },
        { client_id: 'client_3', status: true },
        { client_id: 'client_5', status: true },
        { client_id: 'client_1', status: false },
        { client_id: 'client_4', status: false },
      ]);
    });

    it('should handle existingConnections as null', async () => {
      const connectionId = 'con_123';
      const enabledClientIds = ['client_1', 'client_2'];
      const typeName = 'connection';
      const existingConnections = null;

      mockAuth0Client.connections.clients.update.resolves();

      const result = await updateConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        connectionId,
        enabledClientIds,
        existingConnections
      );

      expect(result).to.equal(true);
      sinon.assert.calledOnceWithExactly(mockAuth0Client.connections.clients.update, connectionId, [
        { client_id: 'client_1', status: true },
        { client_id: 'client_2', status: true },
      ]);
    });

    it('should handle large combined enable and disable operations (more than 50 clients)', async () => {
      const connectionId = 'con_123';
      const enabledClientIds = Array.from({ length: 35 }, (_, i) => `new_client_${i + 1}`);
      const typeName = 'connection';
      const existingEnabledClients = Array.from({ length: 25 }, (_, i) => `old_client_${i + 1}`);
      const existingConnections = [
        {
          id: 'con_123',
          name: 'test-connection',
          enabled_clients: existingEnabledClients,
        },
      ];

      mockAuth0Client.connections.clients.update.resolves();

      const result = await updateConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        connectionId,
        enabledClientIds,
        existingConnections
      );

      expect(result).to.equal(true);
      // Total: 35 enable + 25 disable = 60 operations, should be chunked into 50 + 10
      sinon.assert.calledTwice(mockAuth0Client.connections.clients.update);

      const firstCall = mockAuth0Client.connections.clients.update.getCall(0);
      expect(firstCall.args[1]).to.have.length(50);

      const secondCall = mockAuth0Client.connections.clients.update.getCall(1);
      expect(secondCall.args[1]).to.have.length(10);
    });
  });

  describe('#processConnectionEnabledClients', () => {
    let sleepStub;

    beforeEach(() => {
      // Mock the sleep function
      sleepStub = sinon.stub(utils, 'sleep').resolves();
    });

    it('should process create operations with ID lookup', async () => {
      const typeName = 'connection';
      const existingConnections = [];
      const changes = {
        create: [
          { name: 'new-connection-1', enabled_clients: ['client_1', 'client_2'] },
          { name: 'new-connection-2', enabled_clients: ['client_3'] },
        ],
        update: [],
        conflicts: [],
      };

      // Mock list to return newly created connections
      mockAuth0Client.connections.list
        .onFirstCall()
        .resolves({
          data: [{ id: 'con_new_1', name: 'new-connection-1' }],
        })
        .onSecondCall()
        .resolves({
          data: [{ id: 'con_new_2', name: 'new-connection-2' }],
        });

      // Mock updateEnabledClients
      mockAuth0Client.connections.clients.update.resolves();

      await processConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        existingConnections,
        changes
      );

      sinon.assert.calledOnceWithExactly(sleepStub, 2500);
      sinon.assert.calledTwice(mockAuth0Client.connections.list);
      sinon.assert.calledTwice(mockAuth0Client.connections.clients.update);
    });

    it('should process update operations', async () => {
      const typeName = 'connection';
      const existingConnections = [
        { id: 'con_1', name: 'existing-connection-1', enabled_clients: ['client_1'] },
        { id: 'con_2', name: 'existing-connection-2', enabled_clients: [] },
      ];
      const changes = {
        create: [],
        update: [
          { id: 'con_1', name: 'existing-connection-1', enabled_clients: ['client_1', 'client_2'] },
          { id: 'con_2', name: 'existing-connection-2', enabled_clients: ['client_3'] },
        ],
        conflicts: [],
      };

      mockAuth0Client.connections.clients.update.resolves();

      await processConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        existingConnections,
        changes
      );

      sinon.assert.notCalled(sleepStub);
      sinon.assert.calledTwice(mockAuth0Client.connections.clients.update);
    });

    it('should process conflict operations', async () => {
      const typeName = 'connection';
      const existingConnections = [
        { id: 'con_1', name: 'conflict-connection-1', enabled_clients: [] },
      ];
      const changes = {
        create: [],
        update: [],
        conflicts: [{ id: 'con_1', name: 'conflict-connection-1', enabled_clients: ['client_1'] }],
      };

      mockAuth0Client.connections.clients.update.resolves();

      await processConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        existingConnections,
        changes
      );

      sinon.assert.calledOnce(mockAuth0Client.connections.clients.update);
    });

    it('should handle database type connections differently', async () => {
      const typeName = 'database';
      const existingConnections = [];
      const changes = {
        create: [{ name: 'new-db-connection', enabled_clients: ['client_1'] }],
        update: [],
        conflicts: [],
      };

      mockAuth0Client.connections.list.resolves({
        data: [{ id: 'con_db_1', name: 'new-db-connection' }],
      });
      mockAuth0Client.connections.clients.update.resolves();

      await processConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        existingConnections,
        changes
      );

      sinon.assert.calledWith(mockAuth0Client.connections.list, {
        name: 'new-db-connection',
        take: 1,
        strategy: ['auth0'],
        include_fields: true,
      });
    });

    it('should skip update when enabled_clients are unchanged', async () => {
      const typeName = 'connection';
      const existingConnections = [
        { id: 'con_1', name: 'existing-connection-1', enabled_clients: ['client_1', 'client_2'] },
      ];
      const changes = {
        create: [],
        update: [
          {
            id: 'con_1',
            name: 'existing-connection-1',
            enabled_clients: ['client_1', 'client_2'],
          },
        ],
        conflicts: [],
      };

      mockAuth0Client.connections.clients.update.resolves();

      await processConnectionEnabledClients(
        mockAuth0Client,
        typeName,
        existingConnections,
        changes
      );

      // Should not make any API calls when enabled_clients are unchanged
      sinon.assert.notCalled(mockAuth0Client.connections.clients.update);
    });
  });

  describe('#connections handler with enabled clients integration', () => {
    const config = function (key) {
      return config.data && config.data[key];
    };

    config.data = {
      AUTH0_CLIENT_ID: 'client_id',
      AUTH0_ALLOW_DELETE: true,
    };

    let scimHandlerMock;

    beforeEach(() => {
      scimHandlerMock = {
        createIdMap: sinon.stub().resolves(new Map()),
        getScimConfiguration: sinon.stub().resolves({}),
        applyScimConfiguration: sinon.stub().resolves(undefined),
        createOverride: sinon.stub().resolves(new Map()),
        updateOverride: sinon.stub().resolves(new Map()),
      };
    });

    afterEach(() => {
      sinon.restore();
    });

    describe('#getType with enabled clients', () => {
      it('should fetch and include enabled clients in connection data', async () => {
        const getEnabledClientsStub = sinon.stub();
        const auth0 = {
          connections: {
            list: (params) =>
              mockPagedData(params, 'connections', [
                { id: 'con_1', strategy: 'github', name: 'github-connection' },
                { id: 'con_2', strategy: 'google', name: 'google-connection' },
                { strategy: 'auth0', name: 'db-should-be-ignored' }, // Should be filtered out
              ]),
            clients: {
              get: getEnabledClientsStub,
            },
            _getRestClient: () => ({}),
          },
          clients: {
            list: (params) => mockPagedData(params, 'clients', []),
          },
          pool,
        };

        // Mock enabled clients responses — SDK v5 .get() returns a PagedResponse, not a flat array
        getEnabledClientsStub
          .withArgs('con_1', { take: 100 })
          .resolves(
            mockPagedData({}, 'clients', [{ client_id: 'client_1' }, { client_id: 'client_2' }])
          )
          .withArgs('con_2', { take: 100 })
          .resolves(mockPagedData({}, 'clients', [{ client_id: 'client_3' }]));

        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.scimHandler = scimHandlerMock;

        const result = await handler.getType();

        expect(result).to.have.length(2);
        expect(result[0]).to.include({
          id: 'con_1',
          strategy: 'github',
          name: 'github-connection',
        });
        expect(result[0].enabled_clients).to.deep.equal(['client_1', 'client_2']);
        expect(result[1]).to.include({
          id: 'con_2',
          strategy: 'google',
          name: 'google-connection',
        });
        expect(result[1].enabled_clients).to.deep.equal(['client_3']);
      });

      it('should use the pool to fetch enabled clients and preserve connection order', async () => {
        const addEachTaskStub = sinon.stub();
        const poolExecutor = {
          addSingleTask: ({ data, generator }) => ({
            promise: async () => generator(data),
          }),
          addEachTask: addEachTaskStub,
        };

        addEachTaskStub.callsFake(({ data, generator }) => ({
          promise: async () => {
            const results = [];

            for (const task of [...(data || [])].reverse()) {
              results.push(await generator(task));
            }

            return results;
          },
        }));

        const getEnabledClientsStub = sinon.stub();
        const auth0 = {
          connections: {
            list: (params) =>
              mockPagedData(params, 'connections', [
                { id: 'con_1', strategy: 'github', name: 'github-connection' },
                { id: 'con_2', strategy: 'google', name: 'google-connection' },
                { strategy: 'auth0', name: 'db-should-be-ignored' },
              ]),
            clients: {
              get: getEnabledClientsStub,
            },
            _getRestClient: () => ({}),
          },
          clients: {
            list: (params) => mockPagedData(params, 'clients', []),
          },
        };

        getEnabledClientsStub
          .withArgs('con_1', { take: 100 })
          .resolves(mockPagedData({}, 'clients', [{ client_id: 'client_1' }]))
          .withArgs('con_2', { take: 100 })
          .resolves(mockPagedData({}, 'clients', [{ client_id: 'client_2' }]));

        const client = pageClient(auth0);
        client.pool = poolExecutor;

        const handler = new connections.default({ client, config });
        handler.scimHandler = scimHandlerMock;
        sinon.stub(handler, 'getConnectionDirectoryProvisionings').resolves(null);

        const result = await handler.getType();

        sinon.assert.calledOnce(addEachTaskStub);
        expect(addEachTaskStub.firstCall.args[0].data).to.have.length(2);
        expect(addEachTaskStub.firstCall.args[0].data.map(({ con }) => con.id)).to.deep.equal([
          'con_1',
          'con_2',
        ]);
        expect(addEachTaskStub.firstCall.args[0].generator).to.be.a('function');

        expect(result.map((connection) => connection.id)).to.deep.equal(['con_1', 'con_2']);
        expect(result[0].enabled_clients).to.deep.equal(['client_1']);
        expect(result[1].enabled_clients).to.deep.equal(['client_2']);
      });

      it('should handle connections without enabled clients', async () => {
        const auth0 = {
          connections: {
            list: (params) =>
              mockPagedData(params, 'connections', [
                { id: 'con_1', strategy: 'github', name: 'github-connection' },
              ]),
            getEnabledClients: sinon.stub(),
            _getRestClient: () => ({}),
          },
          clients: {
            list: (params) => mockPagedData(params, 'clients', []),
          },
          pool,
        };

        // Mock empty enabled clients response
        auth0.connections.getEnabledClients.resolves({
          data: {
            clients: [],
            next: null,
          },
        });

        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.scimHandler = scimHandlerMock;

        const result = await handler.getType();

        expect(result).to.have.length(1);
        expect(result[0]).to.not.have.property('enabled_clients');
      });
    });

    describe('#processChanges with enabled clients', () => {
      let scimHandlerMock;

      beforeEach(() => {
        scimHandlerMock = {
          createIdMap: sinon.stub().resolves(new Map()),
          getScimConfiguration: sinon.stub().resolves({}),
          applyScimConfiguration: sinon.stub().resolves(undefined),
          createOverride: sinon.stub().resolves(new Map()),
          updateOverride: sinon.stub().resolves(new Map()),
        };
      });
      it('should call processConnectionEnabledClients after super.processChanges', async () => {
        const processConnectionEnabledClientsStub = sinon
          .stub(connections, 'processConnectionEnabledClients')
          .resolves();

        const auth0 = {
          connections: {
            create: sinon.stub().resolves({ data: {} }),
            update: sinon.stub().resolves({ data: {} }),
            delete: sinon.stub().resolves({ data: {} }),
            list: (params) => mockPagedData(params, 'connections', []),
            _getRestClient: () => ({}),
          },
          clients: {
            list: (params) => mockPagedData(params, 'clients', []),
          },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.scimHandler = scimHandlerMock;

        const assets = {
          connections: [
            { name: 'test-connection', strategy: 'custom', enabled_clients: ['client_1'] },
          ],
        };

        await handler.processChanges(assets);

        sinon.assert.calledOnce(processConnectionEnabledClientsStub);
        expect(processConnectionEnabledClientsStub.firstCall.args[0]).to.equal(handler.client);
        expect(processConnectionEnabledClientsStub.firstCall.args[1]).to.equal(handler.type);

        processConnectionEnabledClientsStub.restore();
      });

      it('should respect included connections in enabled clients processing', async () => {
        const processConnectionEnabledClientsStub = sinon
          .stub(connections, 'processConnectionEnabledClients')
          .resolves();

        const auth0 = {
          connections: {
            create: sinon.stub().resolves({ data: {} }),
            update: sinon.stub().resolves({ data: {} }),
            delete: sinon.stub().resolves({ data: {} }),
            list: (params) => mockPagedData(params, 'connections', []),
            _getRestClient: () => ({}),
          },
          clients: {
            list: (params) => mockPagedData(params, 'clients', []),
          },
          pool,
        };

        const handler = new connections.default({ client: pageClient(auth0), config });
        handler.scimHandler = scimHandlerMock;

        const assets = {
          connections: [
            { name: 'included-connection', strategy: 'custom', enabled_clients: ['client_1'] },
            { name: 'ignored-connection', strategy: 'custom', enabled_clients: ['client_2'] },
          ],
          include: {
            connections: ['included-connection'],
          },
        };

        await handler.processChanges(assets);

        sinon.assert.calledOnce(processConnectionEnabledClientsStub);

        // Verify that only included connections are passed
        const passedChanges = processConnectionEnabledClientsStub.firstCall.args[3];
        expect(passedChanges.create).to.have.length(1);
        expect(passedChanges.create[0].name).to.equal('included-connection');

        processConnectionEnabledClientsStub.restore();
      });
    });
  });
});

describe('#AUTH0_INCLUDED_CONNECTIONS functionality', () => {
  const config = function (key) {
    return config.data && config.data[key];
  };

  config.data = {
    AUTH0_CLIENT_ID: 'client_id',
    AUTH0_ALLOW_DELETE: true,
  };

  let scimHandlerMock;

  beforeEach(() => {
    scimHandlerMock = {
      createIdMap: sinon.stub().resolves(new Map()),
      getScimConfiguration: sinon.stub().resolves({}),
      applyScimConfiguration: sinon.stub().resolves(undefined),
      createOverride: sinon.stub().resolves(new Map()),
      updateOverride: sinon.stub().resolves(new Map()),
    };

    // CRITICAL FIX: Stub sleep to prevent the 2.5s delay in processConnectionEnabledClients
    // This ensures the tests run instantly even if the real function is called.
    sinon.stub(utils, 'sleep').resolves();
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('#processChanges with assets.include.connections', () => {
    it('should process all connections when assets.include.connections is not configured', async () => {
      const createStub = sinon.stub().resolves({ data: {} });
      const updateStub = sinon.stub().resolves({ data: {} });

      const auth0 = {
        connections: {
          create: createStub,
          update: updateStub,
          delete: sinon.stub().resolves({ data: {} }),
          list: (params) => mockPagedData(params, 'connections', []),
          clients: {
            get: sinon.stub().resolves(mockPagedData({}, 'clients', [])),
            update: sinon.stub().resolves({}),
          },
          _getRestClient: () => ({}),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      handler.scimHandler = scimHandlerMock;

      const assets = {
        connections: [
          { name: 'github', strategy: 'github', options: {} },
          { name: 'google', strategy: 'google-oauth2', options: {} },
        ],
        // No include property
      };

      await handler.processChanges(assets);

      // Should attempt to create both
      expect(scimHandlerMock.createOverride.callCount).to.equal(2);
    });

    it('should create new connections only when they are in include list', async () => {
      const createStub = sinon.stub().resolves({ data: {} });

      const auth0 = {
        connections: {
          create: createStub,
          update: sinon.stub().resolves({ data: {} }),
          delete: sinon.stub().resolves({ data: {} }),
          list: (params) => mockPagedData(params, 'connections', []),
          clients: {
            get: sinon.stub().resolves(mockPagedData({}, 'clients', [])),
            update: sinon.stub().resolves({}),
          },
          _getRestClient: () => ({}),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      handler.scimHandler = scimHandlerMock;

      const assets = {
        connections: [
          { name: 'github', strategy: 'github', options: {} }, // Included
          { name: 'enterprise-saml', strategy: 'samlp', options: {} }, // Not Included
        ],
        include: {
          connections: ['github'],
        },
      };

      await handler.processChanges(assets);

      // Should create github
      expect(scimHandlerMock.createOverride.calledOnce).to.be.true;
      expect(scimHandlerMock.createOverride.firstCall.args[0].name).to.equal('github');

      // Should NOT create saml
      const calls = scimHandlerMock.createOverride.getCalls();
      const createdNames = calls.map((c) => c.args[0].name);
      expect(createdNames).to.not.include('enterprise-saml');
    });

    it('should delete connections only when they are in include list', async () => {
      config.data.AUTH0_ALLOW_DELETE = true;
      const deleteStub = sinon.stub().resolves({ data: {} });

      const auth0 = {
        connections: {
          create: sinon.stub().resolves({ data: {} }),
          update: sinon.stub().resolves({ data: {} }),
          delete: deleteStub,
          list: (params) =>
            mockPagedData(params, 'connections', [
              { id: 'con_1', strategy: 'github', name: 'github' },
              { id: 'con_2', strategy: 'google', name: 'google' },
            ]),
          clients: {
            get: sinon.stub().resolves(mockPagedData({}, 'clients', [])),
            update: sinon.stub().resolves({}),
          },
          _getRestClient: () => ({}),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      handler.scimHandler = scimHandlerMock;

      const assets = {
        connections: [], // Empty assets
        include: {
          connections: ['github'], // Only github is managed
        },
      };

      await handler.processChanges(assets);

      // Github is in include list but not in assets -> DELETE
      // Google is NOT in include list and not in assets -> IGNORE
      expect(deleteStub.calledOnce).to.be.true;
      expect(deleteStub.firstCall.args[0]).to.equal('con_1');
    });

    it('should pass filtered changes to processConnectionDirectoryProvisioning', async () => {
      // We can safely stub this prototype method because it's called explicitly on 'this' in the class
      const processDirProvStub = sinon
        .stub(connections.default.prototype, 'processConnectionDirectoryProvisioning')
        .resolves();

      const auth0 = {
        connections: {
          create: sinon.stub().resolves({ data: {} }),
          update: sinon.stub().resolves({ data: {} }),
          delete: sinon.stub().resolves({ data: {} }),
          list: (params) => mockPagedData(params, 'connections', []),
          clients: {
            get: sinon.stub().resolves(mockPagedData({}, 'clients', [])),
            update: sinon.stub().resolves({}),
          },
          _getRestClient: () => ({}),
        },
        clients: {
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new connections.default({ client: pageClient(auth0), config });
      handler.scimHandler = scimHandlerMock;

      const assets = {
        connections: [
          {
            name: 'included-gsuite',
            strategy: 'google-apps',
            directory_provisioning_configuration: {},
          },
          {
            name: 'ignored-gsuite',
            strategy: 'google-apps',
            directory_provisioning_configuration: {},
          },
        ],
        include: {
          connections: ['included-gsuite'],
        },
      };

      await handler.processChanges(assets);

      expect(processDirProvStub.calledOnce).to.be.true;
      const passedChanges = processDirProvStub.firstCall.args[0];

      // Verify filtered list passed to directory provisioning
      expect(passedChanges.create).to.have.length(1);
      expect(passedChanges.create[0].name).to.equal('included-gsuite');

      processDirProvStub.restore();
    });
  });
});

describe('#addExcludedConnectionPropertiesToChanges', () => {
  const { addExcludedConnectionPropertiesToChanges } = connections;

  const mockConnsWithoutExcludedProps = [
    {
      id: 'con_1',
      name: 'connection-1',
      options: {
        domain: 'login.auth0.net',
      },
      enabled_clients: ['client_1', 'client_2'],
      shouldHaveExcludedProps: true, // Not a real connection property, just helps testing
    },
    {
      id: 'con_2',
      name: 'connection-2',
      options: {
        domain: 'enterprise-login.auth0.net',
      },
      enabled_clients: ['client_1'],
      shouldHaveExcludedProps: false, // Not a real connection property, just helps testing
    },
    {
      id: 'con_3',
      name: 'connection-3',
      options: {
        domain: 'login.azure-prod-us.net',
      },
      enabled_clients: ['client_1', 'client_3'],
      shouldHaveExcludedProps: true, // Not a real connection property, just helps testing
    },
  ];

  const mockConnsWithExcludedProps = mockConnsWithoutExcludedProps.map((conn) => {
    if (!conn.shouldHaveExcludedProps) return conn;
    return {
      ...conn,
      options: {
        ...conn.options,
        client_id: `${conn.id}-client-id`,
        client_secret: `${conn.id}-client-secret`,
      },
    };
  });

  const proposedChanges = {
    del: [],
    update: mockConnsWithoutExcludedProps,
    create: [],
  };

  const existingConnections = mockConnsWithExcludedProps;

  const config = () => ({
    EXCLUDED_PROPS: {
      tenant: ['some-unrelated-excluded-property'],
      connections: ['options.client_id', 'options.client_secret'],
    },
  });

  it('should add excluded properties into connections update payload', () => {
    const updatedProposedChanges = addExcludedConnectionPropertiesToChanges({
      config,
      existingConnections,
      proposedChanges,
    });
    expect(updatedProposedChanges.update).to.lengthOf(proposedChanges.update.length);
    // Loop through proposed changes and expect to see connections that should have excluded properties to have them
    updatedProposedChanges.update.forEach((change, i) => {
      if (!change.shouldHaveExcludedProps) {
        return expect(change).to.deep.equal(mockConnsWithoutExcludedProps[i]);
      }
      expect(change).to.deep.equal(mockConnsWithExcludedProps[i]);
    });
  });

  it('should add entire excluded options object into connections update payload', () => {
    const updatedProposedChanges = addExcludedConnectionPropertiesToChanges({
      config: () => ({
        EXCLUDED_PROPS: {
          connections: ['options'],
        },
      }),
      existingConnections,
      proposedChanges,
    });
    expect(updatedProposedChanges.update).to.lengthOf(proposedChanges.update.length);
    // Loop through proposed changes and expect to see connections that should have excluded properties to have them
    updatedProposedChanges.update.forEach((change, i) => {
      if (!change.shouldHaveExcludedProps) {
        return expect(change).to.deep.equal(mockConnsWithoutExcludedProps[i]);
      }
      expect(change).to.deep.equal(mockConnsWithExcludedProps[i]);
    });
  });

  it('should not modify update payload if no excluded properties exist', () => {
    const updatedProposedChangesNoConfig = addExcludedConnectionPropertiesToChanges({
      config: () => ({}),
      existingConnections,
      proposedChanges,
    });

    expect(updatedProposedChangesNoConfig).to.deep.equal(proposedChanges); // Expect no change
  });

  it('should not modify update payload if only unrelated excluded properties exist', () => {
    const updatedProposedChangesUnrelatedConfig = addExcludedConnectionPropertiesToChanges({
      config: () => ({
        EXCLUDED_PROPS: {
          connections: ['some-unrelated-property-1', 'options.some-unrelated-property-2'],
          tenant: ['some-unrelated-property-3'],
        },
      }),
      existingConnections,
      proposedChanges,
    });
    expect(updatedProposedChangesUnrelatedConfig).to.deep.equal(proposedChanges); // Expect no change
  });

  it('should not modify update payload if no updates are proposed', () => {
    const updatedProposedChangesUnrelatedConfig = addExcludedConnectionPropertiesToChanges({
      config,
      existingConnections,
      proposedChanges: {
        ...proposedChanges,
        update: [], // Override to have no proposed updates
      },
    });
    expect(updatedProposedChangesUnrelatedConfig).to.deep.equal({
      create: [],
      del: [],
      update: [],
    }); // Expect no change
  });
});

describe('#connections dryRunChanges', () => {
  // Regression tests for INCLUDED_CONNECTIONS dry-run bug:
  // dryRunChanges was not applying filterIncluded, causing phantom DELETEs for
  // connections outside AUTH0_INCLUDED_CONNECTIONS.

  const config = (key) => ({ AUTH0_CLIENT_ID: 'client_id' }[key]);

  it('should not report phantom deletes for connections outside AUTH0_INCLUDED_CONNECTIONS', async () => {
    const auth0 = {
      connections: {
        list: (params) =>
          mockPagedData(params, 'connections', [
            { id: 'con_google', name: 'google-oauth2', strategy: 'google-oauth2' },
            { id: 'con_email', name: 'email', strategy: 'email' },
          ]),
      },
      clients: {
        list: (params) => mockPagedData(params, 'clients', []),
      },
    };

    const handler = new connections.default({ client: pageClient(auth0), config });

    // Local config only manages google-oauth2; include list restricts to it
    const assets = {
      connections: [{ name: 'google-oauth2', strategy: 'google-oauth2' }],
      include: { connections: ['google-oauth2'] },
    };

    const changes = await handler.dryRunChanges(assets);

    // 'email' exists on the tenant but is outside the include list —
    // it must not appear as a DELETE in dry-run
    expect(changes.del).to.have.length(0);
  });

  it('should report deletes normally when no include list is configured', async () => {
    const auth0 = {
      connections: {
        list: (params) =>
          mockPagedData(params, 'connections', [
            { id: 'con_google', name: 'google-oauth2', strategy: 'google-oauth2' },
            { id: 'con_email', name: 'email', strategy: 'email' },
          ]),
      },
      clients: {
        list: (params) => mockPagedData(params, 'clients', []),
      },
    };

    const handler = new connections.default({ client: pageClient(auth0), config });

    // No include filter — all connections are in scope
    const assets = {
      connections: [{ name: 'google-oauth2', strategy: 'google-oauth2' }],
    };

    const changes = await handler.dryRunChanges(assets);

    // 'email' is in scope and not in local config — should appear as DELETE
    expect(changes.del.some((c) => c.name === 'email')).to.be.true;
  });
});

describe('#connections excluded clients', () => {
  // connections.list omits enabled_clients, so an excluded client enabled on the tenant must be
  // read from the enabled-clients endpoint or it is dropped from the computed list.
  const config = (key) => ({ AUTH0_CLIENT_ID: 'client_id' }[key]);

  const buildHandler = () => {
    const auth0 = {
      connections: {
        list: (params) =>
          mockPagedData(params, 'connections', [
            { id: 'con_1', name: 'github-conn', strategy: 'github' },
          ]),
        clients: {
          get: async () => mockPagedData({}, 'clients', [{ client_id: 'ca' }, { client_id: 'cx' }]),
        },
        _getRestClient: () => ({}),
      },
      clients: {
        list: (params) =>
          mockPagedData(params, 'clients', [
            { name: 'App A', client_id: 'ca' },
            { name: 'App X', client_id: 'cx' },
            { name: 'App N', client_id: 'cn' },
          ]),
      },
    };
    return new connections.default({ client: pageClient(auth0), config });
  };

  const exclude = { clients: ['App X'] };

  it('should not report a dry-run change when the config omits an excluded enabled client', async () => {
    const changes = await buildHandler().dryRunChanges({
      connections: [{ name: 'github-conn', strategy: 'github', enabled_clients: ['App A'] }],
      exclude,
    });

    expect(changes.update).to.deep.equal([]);
  });

  it('should not report a dry-run change when the config names an excluded enabled client', async () => {
    const changes = await buildHandler().dryRunChanges({
      connections: [
        { name: 'github-conn', strategy: 'github', enabled_clients: ['App A', 'App X'] },
      ],
      exclude,
    });

    expect(changes.update).to.deep.equal([]);
  });

  it('should report a dry-run change for the same config when nothing is excluded', async () => {
    const changes = await buildHandler().dryRunChanges({
      connections: [{ name: 'github-conn', strategy: 'github', enabled_clients: ['App A'] }],
    });

    expect(changes.update.map((c) => c.name)).to.deep.equal(['github-conn']);
  });

  it('should keep an excluded enabled client when an import changes the other enabled clients', async () => {
    const changes = await buildHandler().calcChanges({
      connections: [
        { name: 'github-conn', strategy: 'github', enabled_clients: ['App A', 'App N'] },
      ],
      exclude,
    });

    expect(changes.update).to.have.length(1);
    expect(changes.update[0].enabled_clients).to.have.members(['ca', 'cn', 'cx']);
  });
});
