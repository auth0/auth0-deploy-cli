/* eslint-disable camelcase */
import pageClient from '../../../../src/tools/auth0/client';

const Ajv = require('ajv');
const { expect } = require('chai');
const clients = require('../../../../src/tools/auth0/handlers/clients');
const { mockPagedData, notEnabledError, withCapturedWarnings } = require('../../../utils');

const pool = {
  addEachTask: (data) => {
    if (data.data && data.data.length) {
      data.generator(data.data[0]);
    }
    return { promise: () => null };
  },
};

const someNativeClient = {
  name: 'someNativeClient',
  app_type: 'native',
  grant_types: ['authorization_code', 'implicit', 'refresh_token'],
  mobile: {
    android: {
      app_package_name: 'com.my.android.id',
    },
  },
  native_social_login: {
    google: {
      enabled: true,
    },
  },
  session_transfer: {
    can_create_session_transfer_token: true,
    enforce_cascade_revocation: true,
    enforce_device_binding: 'ip',
    allowed_authentication_methods: ['cookie', 'query'],
    allow_refresh_token: true,
    enforce_online_refresh_tokens: true,
  },
};

describe('#clients handler', () => {
  const config = function (key) {
    return config.data && config.data[key];
  };

  config.data = {
    AUTH0_CLIENT_ID: 'client_id',
    AUTH0_ALLOW_DELETE: true,
  };

  describe('#clients schema', () => {
    const ajv = new Ajv({ useDefaults: true, nullable: true });

    it('should pass validation with fedcm_login', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someFedCMClient',
          fedcm_login: { google: { is_enabled: true } },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should pass validation with fedcm_login set to null', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someFedCMClient',
          fedcm_login: null,
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should fail validation with fedcm_login missing google', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someFedCMClient',
          fedcm_login: {},
        },
      ]);
      expect(valid).to.equal(false);
    });

    it('should fail validation with fedcm_login.google missing is_enabled', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someFedCMClient',
          fedcm_login: { google: {} },
        },
      ]);
      expect(valid).to.equal(false);
    });

    const expressConfiguration = {
      initiate_login_uri_template: 'https://{organization_name}.example.com/login',
      user_attribute_profile_id: 'My User Attribute Profile',
      connection_profile_id: 'My Connection Profile',
      enable_client: true,
      enable_organization: true,
      okta_oin_client_id: 'My OIN Client',
      admin_login_domain: 'login.example.com',
    };

    it('should pass validation with express_configuration.okta_oin_listing_url', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someExpressClient',
          express_configuration: {
            ...expressConfiguration,
            okta_oin_listing_url: 'https://www.okta.com/integrations/my-app/',
          },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should fail validation with non-string express_configuration.okta_oin_listing_url', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someExpressClient',
          express_configuration: { ...expressConfiguration, okta_oin_listing_url: 123 },
        },
      ]);
      expect(valid).to.equal(false);
      expect(ajv.errors[0].dataPath).to.include('express_configuration.okta_oin_listing_url');
    });

    it('should pass validation with my_organization_configuration.third_party_client_access', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someMyOrgClient',
          my_organization_configuration: {
            allowed_strategies: ['oidc'],
            connection_deletion_behavior: 'allow',
            third_party_client_access: {
              default_value: 'block',
              allowed_values: ['allow', 'block'],
            },
          },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should fail validation with third_party_client_access missing allowed_values', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someMyOrgClient',
          my_organization_configuration: {
            allowed_strategies: ['oidc'],
            connection_deletion_behavior: 'allow',
            third_party_client_access: {
              default_value: 'block',
            },
          },
        },
      ]);
      expect(valid).to.equal(false);
    });

    it('should pass validation with my_organization_configuration enforce_permission_ceiling and enforce_self_assignment_restriction', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someMyOrgClient',
          my_organization_configuration: {
            allowed_strategies: ['oidc'],
            connection_deletion_behavior: 'allow',
            enforce_permission_ceiling: true,
            enforce_self_assignment_restriction: false,
          },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should pass validation with b2b_integration_configuration', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someB2BClient',
          b2b_integration_configuration: { integration_type: 'custom_auth_server' },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should pass validation with b2b_integration_configuration set to null', () => {
      const valid = ajv.validate(clients.schema, [
        { name: 'someB2BClient', b2b_integration_configuration: null },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should fail validation with b2b_integration_configuration.integration_type invalid value', () => {
      const valid = ajv.validate(clients.schema, [
        {
          name: 'someB2BClient',
          b2b_integration_configuration: { integration_type: 'b2b_integration' },
        },
      ]);
      expect(valid).to.equal(false);
    });
  });

  describe('#clients validate', () => {
    it('should not allow same names', async () => {
      const handler = new clients.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'someClient',
        },
        {
          name: 'someClient',
        },
      ];

      try {
        await stageFn.apply(handler, [{ clients: data }]);
      } catch (err) {
        expect(err).to.be.an('object');
        expect(err.message).to.include('Names must be unique');
      }
    });

    it('should pass validation', async () => {
      const handler = new clients.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'someClient',
        },
      ];

      await stageFn.apply(handler, [{ clients: data }]);
    });

    it('should pass validation with third_party_security_mode and redirection_policy', async () => {
      const handler = new clients.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'someThirdPartyClient',
          third_party_security_mode: 'strict',
          redirection_policy: 'open_redirect_protection',
        },
      ];

      await stageFn.apply(handler, [{ clients: data }]);
    });
  });

  describe('#clients process', () => {
    it('should create CIMD client using the register endpoint without a follow-up patch', async () => {
      const registeredRequests = [];
      const updatedRequests = [];

      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: function (clientId, data) {
            updatedRequests.push({ clientId, data });
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
          registerCimdClient: ({ external_client_id }) => {
            registeredRequests.push(external_client_id);
            return Promise.resolve({
              client_id: 'cimd_client_123',
              mapped_fields: {
                client_name: 'MCP Tool Server',
              },
              validation: {
                valid: true,
                warnings: [],
              },
            });
          },
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'Manual CIMD Client',
              description: 'editable after registration',
              external_client_id: 'https://mcpserver.example.com/client.json',
              external_metadata_type: 'cimd',
              external_metadata_created_by: 'admin',
              jwks_uri: 'https://mcpserver.example.com/jwks.json',
            },
          ],
        },
      ]);

      expect(registeredRequests).to.deep.equal(['https://mcpserver.example.com/client.json']);
      expect(updatedRequests).to.have.lengthOf(0);
    });

    it('should match CIMD clients by external_client_id when updating editable fields', async () => {
      const registeredRequests = [];
      const updatedClients = [];
      let deletedClientId;

      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: function (clientId, data) {
            updatedClients.push({ clientId, data });
            return Promise.resolve({ data });
          },
          delete: (clientId) => {
            deletedClientId = clientId;
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'MCP Tool Server',
                external_client_id: 'https://mcpserver.example.com/client.json',
                external_metadata_type: 'cimd',
                external_metadata_created_by: 'admin',
                jwks_uri: 'https://mcpserver.example.com/jwks.json',
              },
            ]),
          registerCimdClient: ({ external_client_id }) => {
            registeredRequests.push(external_client_id);
            return Promise.resolve({
              client_id: 'client1',
              mapped_fields: {
                external_client_id,
              },
              validation: {
                valid: true,
                warnings: [],
              },
            });
          },
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'Renamed MCP Tool Server',
              description: 'updated description',
              external_client_id: 'https://mcpserver.example.com/client.json',
              external_metadata_type: 'cimd',
              external_metadata_created_by: 'admin',
              jwks_uri: 'https://mcpserver.example.com/jwks.json',
            },
          ],
        },
      ]);

      expect(registeredRequests).to.deep.equal([]);
      expect(deletedClientId).to.equal(undefined);
      expect(updatedClients).to.deep.equal([
        {
          clientId: 'client1',
          data: {
            description: 'updated description',
          },
        },
      ]);
    });

    it('should exclude dynamic CIMD clients and strip external_metadata_status on getType', async () => {
      const auth0 = {
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'dynamic1',
                name: 'Example Agent',
                external_client_id: 'https://agent.example.com/client-metadata.json',
                external_metadata_type: 'cimd',
                external_metadata_created_by: 'client',
                external_metadata_status: 'unavailable',
              },
              {
                client_id: 'manual1',
                name: 'Manual CIMD Client',
                external_client_id: 'https://mcpserver.example.com/client.json',
                external_metadata_type: 'cimd',
                external_metadata_created_by: 'admin',
                external_metadata_status: 'available',
              },
              {
                client_id: 'dcr1',
                name: 'DCR Client',
                external_metadata_type: 'dcr',
                external_metadata_created_by: 'client',
              },
              { client_id: 'regular1', name: 'My Regular App', app_type: 'spa' },
            ]),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const result = await handler.getType();

      expect(result.map((c) => c.client_id)).to.deep.equal(['manual1', 'dcr1', 'regular1']);
      result.forEach((c) => expect(c).to.not.have.property('external_metadata_status'));
      expect(result[0].external_metadata_created_by).to.equal('admin');
    });

    it('should not delete, update or register dynamic CIMD clients', async () => {
      const registeredRequests = [];
      const updatedClients = [];
      const deletedClients = [];

      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: (clientId, data) => {
            updatedClients.push({ clientId, data });
            return Promise.resolve({ data });
          },
          delete: (clientId) => {
            deletedClients.push(clientId);
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'dynamic1',
                name: 'Example Agent',
                external_client_id: 'https://agent.example.com/client-metadata.json',
                external_metadata_type: 'cimd',
                external_metadata_created_by: 'client',
                external_metadata_status: 'available',
              },
            ]),
          registerCimdClient: ({ external_client_id }) => {
            registeredRequests.push(external_client_id);
            return Promise.resolve({ client_id: 'new', mapped_fields: {}, validation: {} });
          },
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      // Config from an older export that still contains a dynamic CIMD client.
      // AUTH0_ALLOW_DELETE is true, and the existing dynamic client is absent from config.
      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'Other Agent',
              external_client_id: 'https://other-agent.example.com/client-metadata.json',
              external_metadata_type: 'cimd',
              external_metadata_created_by: 'client',
              external_metadata_status: 'available',
            },
          ],
        },
      ]);

      expect(registeredRequests).to.deep.equal([]);
      expect(updatedClients).to.deep.equal([]);
      expect(deletedClients).to.deep.equal([]);
    });

    it('should skip a manual CIMD client whose URL is already registered dynamically', async () => {
      const registeredRequests = [];
      const createdClients = [];

      const auth0 = {
        clients: {
          create: (data) => {
            createdClients.push(data);
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'dynamic1',
                name: 'Example Agent',
                external_client_id: 'https://agent.example.com/client-metadata.json',
                external_metadata_type: 'cimd',
                external_metadata_created_by: 'client',
              },
            ]),
          registerCimdClient: ({ external_client_id }) => {
            registeredRequests.push(external_client_id);
            return Promise.resolve({ client_id: 'new', mapped_fields: {}, validation: {} });
          },
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      // Registering the first client would fail with 409 dynamic_client_already_registered.
      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'Example Agent',
              external_client_id: 'https://agent.example.com/client-metadata.json',
              external_metadata_type: 'cimd',
            },
            {
              name: 'Other Agent',
              external_client_id: 'https://other-agent.example.com/client-metadata.json',
              external_metadata_type: 'cimd',
            },
          ],
        },
      ]);

      expect(registeredRequests).to.deep.equal([
        'https://other-agent.example.com/client-metadata.json',
      ]);
      expect(createdClients).to.deep.equal([]);
    });

    it('should leave skipped CIMD clients out of dry run changes', async () => {
      const auth0 = {
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'dynamic1',
                name: 'Example Agent',
                external_client_id: 'https://agent.example.com/client-metadata.json',
                external_metadata_type: 'cimd',
                external_metadata_created_by: 'client',
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });

      const changes = await handler.dryRunChanges({
        clients: [
          {
            name: 'Example Agent',
            external_client_id: 'https://agent.example.com/client-metadata.json',
            external_metadata_type: 'cimd',
          },
          {
            name: 'Old Export Agent',
            external_client_id: 'https://old.example.com/client-metadata.json',
            external_metadata_type: 'cimd',
            external_metadata_created_by: 'client',
          },
          {
            name: 'Other Agent',
            external_client_id: 'https://other-agent.example.com/client-metadata.json',
            external_metadata_type: 'cimd',
          },
        ],
      });

      expect(changes.create.map((c) => c.name)).to.deep.equal(['Other Agent']);
      expect(changes.update).to.deep.equal([]);
    });

    it('should not send external_metadata_status when registering a manual CIMD client', async () => {
      const registeredRequests = [];
      const createdClients = [];

      const auth0 = {
        clients: {
          create: (data) => {
            createdClients.push(data);
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
          registerCimdClient: (data) => {
            registeredRequests.push(data);
            return Promise.resolve({ client_id: 'manual1', mapped_fields: {}, validation: {} });
          },
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'Manual CIMD Client',
              external_client_id: 'https://mcpserver.example.com/client.json',
              external_metadata_type: 'cimd',
              external_metadata_created_by: 'admin',
              external_metadata_status: 'available',
            },
            { name: 'Regular Client', external_metadata_status: 'available' },
          ],
        },
      ]);

      expect(registeredRequests).to.deep.equal([
        { external_client_id: 'https://mcpserver.example.com/client.json' },
      ]);
      expect(createdClients).to.have.lengthOf(1);
      expect(createdClients[0]).to.not.have.property('external_metadata_status');
    });

    it('should create client', async () => {
      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('someClient');
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [{ name: 'someClient' }] }]);
    });

    it('should create native client', async () => {
      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('someNativeClient');
            expect(data.app_type).to.equal('native');
            expect(data.grant_types).to.deep.equal([
              'authorization_code',
              'implicit',
              'refresh_token',
            ]);
            expect(data.mobile).to.deep.equal({
              android: {
                app_package_name: 'com.my.android.id',
              },
            });
            expect(data.native_social_login).to.deep.equal({
              google: {
                enabled: true,
              },
            });
            expect(data.session_transfer).to.deep.equal({
              can_create_session_transfer_token: true,
              enforce_cascade_revocation: true,
              enforce_device_binding: 'ip',
              allowed_authentication_methods: ['cookie', 'query'],
              allow_refresh_token: true,
              enforce_online_refresh_tokens: true,
            });
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [someNativeClient] }]);
    });

    it('should create client with fedcm_login', async () => {
      const fedcmClient = {
        name: 'someFedCMClient',
        fedcm_login: {
          google: {
            is_enabled: true,
          },
        },
      };

      const auth0 = {
        clients: {
          create: function (data) {
            expect(data).to.be.an('object');
            expect(data.name).to.equal('someFedCMClient');
            expect(data.fedcm_login).to.deep.equal({
              google: {
                is_enabled: true,
              },
            });
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [fedcmClient] }]);
    });

    it('should create client with refresh token policies', async () => {
      const clientWithRefreshTokenPolicies = {
        name: 'clientWithRefreshTokenPolicies',
        refresh_token: {
          policies: [
            {
              audience: 'https://api.example.com',
              scope: ['read:users', 'write:users'],
            },
            {
              audience: 'https://other-api.example.com',
              scope: ['read:data'],
            },
          ],
        },
      };

      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('clientWithRefreshTokenPolicies');
            expect(data.refresh_token).to.be.an('object');
            expect(data.refresh_token.policies).to.be.an('array');
            expect(data.refresh_token.policies).to.deep.equal([
              {
                audience: 'https://api.example.com',
                scope: ['read:users', 'write:users'],
              },
              {
                audience: 'https://other-api.example.com',
                scope: ['read:data'],
              },
            ]);
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [clientWithRefreshTokenPolicies] }]);
    });

    it('should allow valid token_quota property in client', async () => {
      const clientWithTokenQuota = {
        name: 'clientWithTokenQuota',
        token_quota: {
          client_credentials: {
            enforce: true,
            per_day: 1000,
            per_hour: 100,
          },
        },
      };
      let wasCreateCalled = false;
      const auth0 = {
        clients: {
          create: function (data) {
            wasCreateCalled = true;
            expect(data).to.be.an('object');
            expect(data.name).to.equal('clientWithTokenQuota');
            expect(data.token_quota).to.deep.equal({
              client_credentials: {
                enforce: true,
                per_day: 1000,
                per_hour: 100,
              },
            });
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };
      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ clients: [clientWithTokenQuota] }]);
      // eslint-disable-next-line no-unused-expressions
      expect(wasCreateCalled).to.be.true;
    });

    it('should pass schema validation for a valid token_vault_privileged_access property', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const valid = ajv.validate(clients.schema, [
        {
          name: 'clientWithTokenVault',
          token_vault_privileged_access: {
            ip_allowlist: ['192.168.1.0/24', '10.0.0.1'],
            grants: [
              {
                connection: 'google-oauth2',
                scopes: ['https://www.googleapis.com/auth/calendar.readonly'],
              },
              {
                connection: 'slack',
                scopes: ['chat:write', 'channels:read'],
              },
            ],
          },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should allow valid session_transfer delegation property in client', async () => {
      const clientWithDelegation = {
        name: 'clientWithDelegation',
        session_transfer: {
          delegation: {
            allow_delegated_access: true,
            enforce_device_binding: 'ip',
          },
        },
      };
      let wasCreateCalled = false;
      const auth0 = {
        clients: {
          create: function (data) {
            wasCreateCalled = true;
            expect(data).to.be.an('object');
            expect(data.name).to.equal('clientWithDelegation');
            expect(data.session_transfer.delegation).to.deep.equal({
              allow_delegated_access: true,
              enforce_device_binding: 'ip',
            });
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };
      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ clients: [clientWithDelegation] }]);
      // eslint-disable-next-line no-unused-expressions
      expect(wasCreateCalled).to.be.true;
    });

    it('should allow valid identity_assertion_authorization_grant property in client', async () => {
      const clientWithIdJag = {
        name: 'clientWithIdJag',
        identity_assertion_authorization_grant: {
          active: true,
        },
      };
      let wasCreateCalled = false;
      const auth0 = {
        clients: {
          create: function (data) {
            wasCreateCalled = true;
            expect(data).to.be.an('object');
            expect(data.name).to.equal('clientWithIdJag');
            expect(data.identity_assertion_authorization_grant).to.deep.equal({
              active: true,
            });
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };
      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ clients: [clientWithIdJag] }]);
      // eslint-disable-next-line no-unused-expressions
      expect(wasCreateCalled).to.be.true;
    });

    it('should create resource server client', async () => {
      let wasCreateCalled = false;
      const resourceServerClient = {
        name: 'My Resource Server Client',
        app_type: 'resource_server',
        resource_server_identifier: 'https://api.example.com/v1',
      };

      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            wasCreateCalled = true;
            expect(data).to.be.an('object');
            expect(data.name).to.equal('My Resource Server Client');
            expect(data.app_type).to.equal('resource_server');
            expect(data.resource_server_identifier).to.equal('https://api.example.com/v1');
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };
      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ clients: [resourceServerClient] }]);
      expect(wasCreateCalled).to.be.equal(true);
    });

    it('should create client with express_configuration and map names to IDs', async () => {
      let wasCreateCalled = false;
      const clientWithExpressConfig = {
        name: 'Client With Express Config',
        app_type: 'regular_web',
        express_configuration: {
          user_attribute_profile_id: 'My User Attribute Profile',
          connection_profile_id: 'My Connection Profile',
          okta_oin_client_id: 'My OIN Client',
          okta_oin_listing_url: 'https://www.okta.com/integrations/my-app/',
        },
      };

      const auth0 = {
        clients: {
          create: function (data) {
            wasCreateCalled = true;
            expect(data).to.be.an('object');
            expect(data.name).to.equal('Client With Express Config');
            expect(data.express_configuration).to.deep.equal({
              user_attribute_profile_id: 'uap_123',
              connection_profile_id: 'cp_123',
              okta_oin_client_id: 'client_123',
              okta_oin_listing_url: 'https://www.okta.com/integrations/my-app/',
            });
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [{ client_id: 'client_123', name: 'My OIN Client' }]),
        },
        connectionProfiles: {
          list: (params) =>
            mockPagedData(params, 'connectionProfiles', [
              { id: 'cp_123', name: 'My Connection Profile' },
            ]),
        },
        userAttributeProfiles: {
          list: (params) =>
            mockPagedData(params, 'userAttributeProfiles', [
              { id: 'uap_123', name: 'My User Attribute Profile' },
            ]),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ clients: [clientWithExpressConfig] }]);
      expect(wasCreateCalled).to.be.equal(true);
    });

    describe('workload_federation', () => {
      const issuerUrl = 'https://token.actions.githubusercontent.com';
      const rules = [{ claim: 'repository', pattern: 'acme/*' }];
      const workloadClient = (issuer_id = issuerUrl) => ({
        name: 'Workload Client',
        client_authentication_methods: { workload_federation: { issuer_id, rules } },
        token_endpoint_auth_method: 'none',
      });
      const workloadAuth0 = ({ existingClients = [], onCreate, onUpdate }) => ({
        clients: {
          create: (data) => {
            onCreate(data);
            return Promise.resolve({ data });
          },
          update: (id, data) => {
            onUpdate(id, data);
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', existingClients),
          credentials: { list: () => Promise.resolve([]) },
        },
        workloadIdentityIssuers: {
          list: (params) =>
            mockPagedData(params, 'workload_identity_issuers', [
              { id: 'wii_github', issuer: issuerUrl },
            ]),
        },
        pool,
      });

      it('should create a client with the issuer URL resolved to its id', async () => {
        let created;
        const auth0 = workloadAuth0({ onCreate: (data) => (created = data), onUpdate: () => {} });

        const handler = new clients.default({ client: pageClient(auth0), config });
        await Object.getPrototypeOf(handler).processChanges.apply(handler, [
          { clients: [workloadClient()] },
        ]);

        expect(created.client_authentication_methods).to.deep.equal({
          workload_federation: { issuer_id: 'wii_github', rules },
        });
        expect(created).to.not.have.property('token_endpoint_auth_method');
      });

      it('should accept an issuer_id that is already an issuer id', async () => {
        let created;
        const auth0 = workloadAuth0({ onCreate: (data) => (created = data), onUpdate: () => {} });

        const handler = new clients.default({ client: pageClient(auth0), config });
        await Object.getPrototypeOf(handler).processChanges.apply(handler, [
          { clients: [workloadClient('wii_github')] },
        ]);

        expect(created.client_authentication_methods.workload_federation.issuer_id).to.equal(
          'wii_github'
        );
      });

      it('should update the issuer and rules of an existing workload federation client', async () => {
        let updated;
        const auth0 = workloadAuth0({
          existingClients: [
            {
              client_id: 'client_wf',
              name: 'Workload Client',
              client_authentication_methods: {
                workload_federation: { issuer_id: 'wii_old', rules },
              },
            },
          ],
          onCreate: () => {},
          onUpdate: (id, data) => (updated = { id, data }),
        });

        const handler = new clients.default({ client: pageClient(auth0), config });
        await Object.getPrototypeOf(handler).processChanges.apply(handler, [
          { clients: [workloadClient()] },
        ]);

        expect(updated.id).to.equal('client_wf');
        expect(updated.data.client_authentication_methods).to.deep.equal({
          workload_federation: { issuer_id: 'wii_github', rules },
        });
        expect(updated.data).to.not.have.property('token_endpoint_auth_method');
      });

      const validate = async (handler, assets) => {
        try {
          await Object.getPrototypeOf(handler).validate.apply(handler, [assets]);
        } catch (err) {
          return err;
        }
        return undefined;
      };

      it('should fail validation when workload_federation is added to an existing client', async () => {
        let wrote = false;
        const auth0 = workloadAuth0({
          existingClients: [{ client_id: 'client_plain', name: 'Workload Client' }],
          onCreate: () => (wrote = true),
          onUpdate: () => (wrote = true),
        });

        const handler = new clients.default({ client: pageClient(auth0), config });
        const error = await validate(handler, { clients: [workloadClient()] });

        expect(error).to.exist;
        expect(error.message).to.include('"Workload Client"');
        expect(error.message).to.include('can only be set when a client is created');
        expect(wrote).to.equal(false);
      });

      it('should match the existing client by client_id before name when validating', async () => {
        const auth0 = workloadAuth0({
          existingClients: [
            { client_id: 'client_plain', name: 'Renamed' },
            {
              client_id: 'client_wf',
              name: 'Workload Client',
              client_authentication_methods: {
                workload_federation: { issuer_id: 'wii_github', rules },
              },
            },
          ],
          onCreate: () => {},
          onUpdate: () => {},
        });

        const handler = new clients.default({ client: pageClient(auth0), config });
        const error = await validate(handler, {
          clients: [{ ...workloadClient(), client_id: 'client_plain' }],
        });

        expect(error.message).to.include('"Workload Client"');
      });

      it('should pass validation for a new or an existing workload federation client', async () => {
        const auth0 = workloadAuth0({
          existingClients: [
            {
              client_id: 'client_wf',
              name: 'Existing Workload',
              client_authentication_methods: {
                workload_federation: { issuer_id: 'wii_github', rules },
              },
            },
          ],
          onCreate: () => {},
          onUpdate: () => {},
        });

        const handler = new clients.default({ client: pageClient(auth0), config });
        const error = await validate(handler, {
          clients: [workloadClient(), { ...workloadClient(), name: 'Existing Workload' }],
        });

        expect(error).to.equal(undefined);
      });

      it('should not check excluded clients when validating', async () => {
        const auth0 = workloadAuth0({
          existingClients: [{ client_id: 'client_plain', name: 'Workload Client' }],
          onCreate: () => {},
          onUpdate: () => {},
        });
        auth0.workloadIdentityIssuers.list = () => Promise.reject(notEnabledError());

        const handler = new clients.default({ client: pageClient(auth0), config });
        const error = await validate(handler, {
          clients: [workloadClient()],
          exclude: { clients: ['Workload Client'] },
        });

        expect(error).to.equal(undefined);
      });

      it('should not call the API when validating clients without workload_federation', async () => {
        const auth0 = workloadAuth0({ onCreate: () => {}, onUpdate: () => {} });
        auth0.clients.list = () => {
          throw new Error('should not list clients');
        };
        auth0.workloadIdentityIssuers.list = () => {
          throw new Error('should not list issuers');
        };

        const handler = new clients.default({ client: pageClient(auth0), config });
        expect(await validate(handler, { clients: [{ name: 'Plain' }] })).to.equal(undefined);
      });

      it('should not send the exported timestamps when creating a client', async () => {
        let created;
        const auth0 = workloadAuth0({ onCreate: (data) => (created = data), onUpdate: () => {} });

        const handler = new clients.default({ client: pageClient(auth0), config });
        await Object.getPrototypeOf(handler).processChanges.apply(handler, [
          {
            clients: [
              {
                ...workloadClient(),
                created_at: '2026-12-10T09:24:09.456Z',
                updated_at: '2026-12-10T09:24:34.509Z',
              },
            ],
          },
        ]);

        expect(created).to.not.have.property('created_at');
        expect(created).to.not.have.property('updated_at');
      });

      it('should not fail the dry run for an existing workload federation client', async () => {
        const auth0 = workloadAuth0({
          existingClients: [
            {
              client_id: 'client_wf',
              name: 'Workload Client',
              client_authentication_methods: {
                workload_federation: { issuer_id: 'wii_github', rules },
              },
            },
          ],
          onCreate: () => {},
          onUpdate: () => {},
        });

        const handler = new clients.default({ client: pageClient(auth0), config });
        const changes = await handler.dryRunChanges({ clients: [workloadClient('wii_github')] });

        expect(changes.update.map((c) => c.name)).to.deep.equal(['Workload Client']);
      });

      it('should fail validation when the feature is not enabled on the tenant', async () => {
        const auth0 = workloadAuth0({ onCreate: () => {}, onUpdate: () => {} });
        auth0.workloadIdentityIssuers.list = () => Promise.reject(notEnabledError());

        const handler = new clients.default({ client: pageClient(auth0), config });
        const error = await validate(handler, { clients: [workloadClient()] });

        expect(error.message).to.include('Workload Federation is not available on this tenant');
      });

      it('should still fail the import with a clear error when the feature is not enabled on the tenant', async () => {
        let wrote = false;
        const auth0 = workloadAuth0({ onCreate: () => (wrote = true), onUpdate: () => {} });
        auth0.workloadIdentityIssuers.list = () => Promise.reject(notEnabledError());

        const handler = new clients.default({ client: pageClient(auth0), config });
        let error;
        try {
          await Object.getPrototypeOf(handler).processChanges.apply(handler, [
            { clients: [workloadClient()] },
          ]);
        } catch (err) {
          error = err;
        }

        expect(error.message).to.include('Workload Federation is not available on this tenant');
        expect(wrote).to.equal(false);
      });

      it('should fail with a clear error when the issuer does not exist', async () => {
        let wrote = false;
        const auth0 = workloadAuth0({ onCreate: () => (wrote = true), onUpdate: () => {} });

        const handler = new clients.default({ client: pageClient(auth0), config });
        let error;
        try {
          await Object.getPrototypeOf(handler).processChanges.apply(handler, [
            { clients: [workloadClient('https://missing.example.com')] },
          ]);
        } catch (err) {
          error = err;
        }

        expect(error.message).to.include('"Workload Client" (https://missing.example.com)');
        expect(error.message).to.include('issuer URL');
        expect(wrote).to.equal(false);
      });

      it('should not require the issuer to exist yet in a dry run', async () => {
        const auth0 = workloadAuth0({ onCreate: () => {}, onUpdate: () => {} });

        const handler = new clients.default({ client: pageClient(auth0), config });
        const changes = await handler.dryRunChanges({
          clients: [workloadClient('https://not-created-yet.example.com')],
        });

        expect(changes.create.map((c) => c.name)).to.deep.equal(['Workload Client']);
      });

      it('should still strip client_authentication_methods without workload_federation', async () => {
        let created;
        const auth0 = workloadAuth0({ onCreate: (data) => (created = data), onUpdate: () => {} });

        const handler = new clients.default({ client: pageClient(auth0), config });
        await Object.getPrototypeOf(handler).processChanges.apply(handler, [
          {
            clients: [
              {
                name: 'Key Client',
                client_authentication_methods: {
                  private_key_jwt: { credentials: [{ name: 'key', pem: 'PEM' }] },
                },
              },
            ],
          },
        ]);

        expect(created).to.not.have.property('client_authentication_methods');
      });

      it('should not check or write an excluded client on import', async () => {
        const created = [];
        const updated = [];
        const auth0 = workloadAuth0({
          existingClients: [{ client_id: 'client_plain', name: 'Workload Client' }],
          onCreate: (data) => created.push(data.name),
          onUpdate: (id) => updated.push(id),
        });

        const handler = new clients.default({ client: pageClient(auth0), config });
        await Object.getPrototypeOf(handler).processChanges.apply(handler, [
          {
            clients: [
              workloadClient(),
              { ...workloadClient('https://missing.example.com'), name: 'Unknown Issuer Client' },
              { name: 'Managed Client' },
            ],
            exclude: { clients: ['Workload Client', 'Unknown Issuer Client'] },
          },
        ]);

        expect(created).to.deep.equal(['Managed Client']);
        expect(updated).to.deep.equal([]);
      });

      it('should not fail the dry run for an excluded client', async () => {
        const auth0 = workloadAuth0({
          existingClients: [{ client_id: 'client_plain', name: 'Workload Client' }],
          onCreate: () => {},
          onUpdate: () => {},
        });

        const handler = new clients.default({ client: pageClient(auth0), config });
        const changes = await handler.dryRunChanges({
          clients: [workloadClient('wii_github')],
          exclude: { clients: ['Workload Client'] },
        });

        expect(changes.update).to.deep.equal([]);
      });

      [
        ['an empty array', []],
        ['null', null],
      ].forEach(([label, emptyRules]) => {
        it(`should omit rules that are ${label}, which is what clears them`, async () => {
          let created;
          let updated;
          const auth0 = workloadAuth0({
            existingClients: [
              {
                client_id: 'client_wf',
                name: 'Existing Workload Client',
                client_authentication_methods: {
                  workload_federation: { issuer_id: 'wii_github', rules },
                },
              },
            ],
            onCreate: (data) => (created = data),
            onUpdate: (id, data) => (updated = data),
          });
          const withRules = (name) => ({
            name,
            client_authentication_methods: {
              workload_federation: { issuer_id: issuerUrl, rules: emptyRules },
            },
          });

          const handler = new clients.default({ client: pageClient(auth0), config });
          await Object.getPrototypeOf(handler).processChanges.apply(handler, [
            { clients: [withRules('Workload Client'), withRules('Existing Workload Client')] },
          ]);

          [created, updated].forEach((payload) => {
            expect(payload.client_authentication_methods).to.deep.equal({
              workload_federation: { issuer_id: 'wii_github' },
            });
          });
        });
      });
    });

    it('should create client with my_organization_configuration and map names to IDs', async () => {
      let wasCreateCalled = false;
      const clientWithMyOrganizationConfig = {
        name: 'Client With My Org Config',
        app_type: 'regular_web',
        my_organization_configuration: {
          user_attribute_profile_id: 'My User Attribute Profile',
          connection_profile_id: 'My Connection Profile',
          invitation_landing_client_id: 'My Invitation Landing Client',
          allowed_strategies: ['okta', 'samlp'],
          connection_deletion_behavior: 'allow_if_empty',
        },
      };

      const clientWithUnknownInvitation = {
        name: 'Client With Unknown Invitation',
        app_type: 'regular_web',
        my_organization_configuration: {
          invitation_landing_client_id: 'Unknown Client',
          allowed_strategies: ['okta'],
          connection_deletion_behavior: 'allow_if_empty',
        },
      };

      const auth0 = {
        clients: {
          create: function (data) {
            wasCreateCalled = true;
            expect(data).to.be.an('object');
            if (data.name === 'Client With My Org Config') {
              expect(data.my_organization_configuration).to.deep.equal({
                user_attribute_profile_id: 'uap_123',
                connection_profile_id: 'cp_123',
                invitation_landing_client_id: 'cli_abc',
                allowed_strategies: ['okta', 'samlp'],
                connection_deletion_behavior: 'allow_if_empty',
              });
            } else if (data.name === 'Client With Unknown Invitation') {
              expect(data.my_organization_configuration.invitation_landing_client_id).to.equal(
                'Unknown Client'
              );
            }
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              { client_id: 'cli_abc', name: 'My Invitation Landing Client' },
            ]),
        },
        connectionProfiles: {
          list: (params) =>
            mockPagedData(params, 'connectionProfiles', [
              { id: 'cp_123', name: 'My Connection Profile' },
            ]),
        },
        userAttributeProfiles: {
          list: (params) =>
            mockPagedData(params, 'userAttributeProfiles', [
              { id: 'uap_123', name: 'My User Attribute Profile' },
            ]),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [
        { clients: [clientWithMyOrganizationConfig, clientWithUnknownInvitation] },
      ]);
      expect(wasCreateCalled).to.be.equal(true);
    });

    it('should create client with skip_non_verifiable_callback_uri_confirmation_prompt', async () => {
      let wasCreateCalled = false;
      const clientWithSkipConfirmation = {
        name: 'Client With Skip Confirmation',
        skip_non_verifiable_callback_uri_confirmation_prompt: true,
      };

      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            wasCreateCalled = true;
            expect(data).to.be.an('object');
            expect(data.name).to.equal('Client With Skip Confirmation');
            expect(data.skip_non_verifiable_callback_uri_confirmation_prompt).to.equal(true);
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };
      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ clients: [clientWithSkipConfirmation] }]);
      expect(wasCreateCalled).to.be.equal(true);
    });

    it('should ignore third-party clients if AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS is true', async () => {
      let wasCreateCalled = false;
      const thirdPartyClient = {
        name: 'Third-Party Client',
        is_first_party: false,
      };

      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            wasCreateCalled = true;
            expect(data).to.be.an('object');
            expect(data.name).to.equal('Third-Party Client');
            expect(data.is_first_party).to.equal(false);
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const testConfig = function (key) {
        return testConfig.data && testConfig.data[key];
      };
      testConfig.data = {
        AUTH0_CLIENT_ID: 'client_id',
        AUTH0_ALLOW_DELETE: true,
        AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS: true,
      };

      const handler = new clients.default({
        client: pageClient(auth0),
        config: testConfig,
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ clients: [thirdPartyClient] }]);
      expect(wasCreateCalled).to.be.equal(false);
    });

    it('should include third-party clients if AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS is false', async () => {
      let wasCreateCalled = false;
      const thirdPartyClient = {
        name: 'Third-Party Client',
        is_first_party: false,
      };

      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            wasCreateCalled = true;
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const testConfig = function (key) {
        return testConfig.data && testConfig.data[key];
      };
      testConfig.data = {
        AUTH0_CLIENT_ID: 'client_id',
        AUTH0_ALLOW_DELETE: true,
        AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS: false,
      };

      const handler = new clients.default({
        client: pageClient(auth0),
        config: testConfig,
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ clients: [thirdPartyClient] }]);
      expect(wasCreateCalled).to.be.equal(true);
    });

    it('should get clients with is_first_party when AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS is enabled', async () => {
      const listParams = [];
      const auth0 = {
        clients: {
          list: (params) => {
            listParams.push(params);
            return mockPagedData(params, 'clients', [
              { name: 'first party client', client_id: 'first-party-client-id' },
            ]);
          },
        },
        pool,
      };

      const testConfig = function (key) {
        return testConfig.data && testConfig.data[key];
      };
      testConfig.data = {
        AUTH0_CLIENT_ID: 'client_id',
        AUTH0_ALLOW_DELETE: true,
        AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS: true,
      };

      const handler = new clients.default({ client: pageClient(auth0), config: testConfig });
      await handler.getType();

      expect(listParams.length).to.be.greaterThan(0);
      const firstCallParams = listParams[0];
      expect(firstCallParams).to.be.an('object');
      expect(firstCallParams.is_first_party).to.equal(true);
      expect(firstCallParams.is_global).to.equal(false);
    });

    it('should migrate deprecated cross_origin_auth to cross_origin_authentication on export', async () => {
      const auth0 = {
        clients: {
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'deprecatedOnlyClient',
                app_type: 'spa',
                cross_origin_auth: true,
              },
              {
                client_id: 'client2',
                name: 'bothFieldsClient',
                app_type: 'spa',
                cross_origin_auth: false,
                cross_origin_authentication: true,
              },
              {
                client_id: 'client3',
                name: 'newOnlyClient',
                app_type: 'spa',
                cross_origin_authentication: false,
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const data = await handler.getType();

      expect(data).to.have.lengthOf(3);

      const deprecatedOnlyClient = data.find((c) => c.name === 'deprecatedOnlyClient');
      expect(deprecatedOnlyClient).to.not.have.property('cross_origin_auth');
      expect(deprecatedOnlyClient.cross_origin_authentication).to.equal(true);

      const bothFieldsClient = data.find((c) => c.name === 'bothFieldsClient');
      expect(bothFieldsClient).to.not.have.property('cross_origin_auth');
      expect(bothFieldsClient.cross_origin_authentication).to.equal(true);

      const newOnlyClient = data.find((c) => c.name === 'newOnlyClient');
      expect(newOnlyClient).to.not.have.property('cross_origin_auth');
      expect(newOnlyClient.cross_origin_authentication).to.equal(false);
    });

    it('should keep client_metadata keys missing from the config when AUTH0_ALLOW_DELETE is the string false from an environment variable', async () => {
      let updatePayload;
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: {} }),
          update: function (clientId, data) {
            updatePayload = data;
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'someClient',
                client_metadata: { team: 'web', owner: 'alice' },
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };
      const envFalse = (key) => ({ ...config.data, AUTH0_ALLOW_DELETE: 'false' }[key]);

      const handler = new clients.default({ client: pageClient(auth0), config: envFalse });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await withCapturedWarnings(() =>
        stageFn.apply(handler, [
          { clients: [{ name: 'someClient', client_metadata: { team: 'web' } }] },
        ])
      );

      expect(updatePayload.client_metadata).to.deep.equal({ team: 'web' });
    });

    it('should update client', async () => {
      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('array');
            expect(data.length).to.equal(0);
            return Promise.resolve({ data });
          },
          update: function (clientId, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(clientId).to.be.a('string');
            expect(clientId).to.equal('client1');
            expect(data).to.be.an('object');
            expect(data.description).to.equal('new description');
            expect(data.session_transfer).to.deep.equal({
              can_create_session_transfer_token: false,
              enforce_cascade_revocation: false,
              enforce_device_binding: 'asn',
              allowed_authentication_methods: ['query'],
              allow_refresh_token: false,
              enforce_online_refresh_tokens: false,
            });

            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'someClient',
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'someClient',
              description: 'new description',
              session_transfer: {
                can_create_session_transfer_token: false,
                enforce_cascade_revocation: false,
                enforce_device_binding: 'asn',
                allowed_authentication_methods: ['query'],
                allow_refresh_token: false,
                enforce_online_refresh_tokens: false,
              },
            },
          ],
        },
      ]);
    });

    it('should update client with skip_non_verifiable_callback_uri_confirmation_prompt', async () => {
      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('array');
            expect(data.length).to.equal(0);
            return Promise.resolve({ data });
          },
          update: function (client_id, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(client_id).to.be.a('string');
            expect(client_id).to.equal('client1');
            expect(data).to.be.an('object');
            expect(data.skip_non_verifiable_callback_uri_confirmation_prompt).to.equal(false);

            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'someClient',
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'someClient',
              skip_non_verifiable_callback_uri_confirmation_prompt: false,
            },
          ],
        },
      ]);
    });

    it('should update client and remove my_organization_configuration by setting it to null', async () => {
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: function (client_id, data) {
            expect(client_id).to.equal('client1');
            expect(data).to.have.property('my_organization_configuration', null);
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'My Client',
                my_organization_configuration: {
                  user_attribute_profile_id: 'uap_123',
                  allowed_strategies: ['okta'],
                  connection_deletion_behavior: 'allow',
                },
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'My Client',
              my_organization_configuration: null,
            },
          ],
        },
      ]);
    });

    it('should update express_configuration without okta_oin_listing_url when it is omitted', async () => {
      let wasUpdateCalled = false;
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: function (client_id, data) {
            if (client_id !== 'client1') return Promise.resolve({ data });
            wasUpdateCalled = true;
            expect(data.express_configuration).to.deep.equal({
              user_attribute_profile_id: 'uap_123',
              connection_profile_id: 'cp_123',
              okta_oin_client_id: 'client_123',
            });
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'My Client',
                express_configuration: {
                  user_attribute_profile_id: 'uap_123',
                  connection_profile_id: 'cp_123',
                  okta_oin_client_id: 'client_123',
                  okta_oin_listing_url: 'https://www.okta.com/integrations/my-app/',
                },
              },
              { client_id: 'client_123', name: 'My OIN Client' },
            ]),
        },
        connectionProfiles: {
          list: (params) =>
            mockPagedData(params, 'connectionProfiles', [
              { id: 'cp_123', name: 'My Connection Profile' },
            ]),
        },
        userAttributeProfiles: {
          list: (params) =>
            mockPagedData(params, 'userAttributeProfiles', [
              { id: 'uap_123', name: 'My User Attribute Profile' },
            ]),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'My Client',
              express_configuration: {
                user_attribute_profile_id: 'My User Attribute Profile',
                connection_profile_id: 'My Connection Profile',
                okta_oin_client_id: 'My OIN Client',
              },
            },
            { name: 'My OIN Client' },
          ],
        },
      ]);
      expect(wasUpdateCalled).to.equal(true);
    });

    it('should delete client and create another one instead', async () => {
      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('someClient');
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: function (params) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.a('string');
            expect(params).to.equal('client1');
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'clients', [
              { client_id: 'client1', name: 'existingClient' },
              { client_id: 'client_id', name: 'deploy client' },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [{ name: 'someClient' }] }]);
    });

    it('should delete all clients', async () => {
      let removed = false;
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: () => Promise.resolve({ data: [] }),
          delete: function (params) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.a('string');
            expect(params).to.equal('client1');
            removed = true;
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'clients', [
              { client_id: 'client1', name: 'existingClient' },
              { client_id: 'client_id', name: 'deploy client' },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [] }]);
      expect(removed).to.equal(true);
    });

    it('should not remove client if it is not allowed by config', async () => {
      config.data.AUTH0_ALLOW_DELETE = false;
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: () => Promise.resolve({ data: [] }),
          delete: function (params) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.an('undefined');
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'clients', [{ client_id: 'client1', name: 'existingClient' }]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [{ name: 'newClient' }] }]);
    });

    it('should not remove, update or create client if it is excluded', async () => {
      config.data.AUTH0_ALLOW_DELETE = true;
      const auth0 = {
        clients: {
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
          list: (params) => Promise.resolve(mockPagedData(params, 'clients', [])),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const assets = {
        clients: [{ name: 'Client 1' }, { name: 'Client 2' }],
        exclude: {
          clients: ['Client 1', 'Client 2'],
        },
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [assets]);
    });

    it('should not remove clients if run by extension', async () => {
      config.data = {
        EXTENSION_SECRET: 'some-secret',
      };

      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: () => Promise.resolve({ data: [] }),
          delete: function (params) {
            (() => expect(this).to.not.be.undefined)();
            expect(params).to.be.an('undefined');
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'clients', [
              { client_id: 'client1', name: 'existingClient' },
              { client_id: 'client2', name: 'existingClient2' },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [] }]);
    });

    it('should process clients even if AUTH0_CLIENT_ID is not defined', async () => {
      let wasCreateCalled = false;
      let wasUpdateCalled = false;
      let wasDeleteCalled = false;
      const auth0 = {
        clients: {
          create: function (data) {
            wasCreateCalled = true;
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('Client 3');
            return Promise.resolve({ data });
          },
          update: function (clientId, data) {
            wasUpdateCalled = true;
            (() => expect(this).to.not.be.undefined)();
            expect(clientId).to.be.a('string');
            expect(clientId).to.equal('client-1');
            expect(data).to.be.an('object');
            return Promise.resolve({ data });
          },
          delete: function (data) {
            wasDeleteCalled = true;
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.a('string');
            expect(data).to.equal('client-2');
            return Promise.resolve({ data });
          },
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client-1',
                name: 'Client 1',
              },
              {
                client_id: 'client-2',
                name: 'Client 2',
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({
        client: pageClient(auth0),
        config: (key) =>
          ({
            // Notably omitted is AUTH0_CLIENT_ID which
            AUTH0_ACCESS_TOKEN:
              'some-fake-access-token-which-is-why-AUTH0_CLIENT_ID-does-not-exists',
            AUTH0_ALLOW_DELETE: true,
          }[key]),
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [{ name: 'Client 1' }, { name: 'Client 3' }],
        },
      ]);
      // eslint-disable-next-line no-unused-expressions
      expect(wasCreateCalled).to.be.true;
      // eslint-disable-next-line no-unused-expressions
      expect(wasUpdateCalled).to.be.true;
      // eslint-disable-next-line no-unused-expressions
      expect(wasDeleteCalled).to.be.true;
    });

    it('should create client with organization properties', async () => {
      const clientWithOrganization = {
        name: 'My Client',
        oidc_conformant: true,
        organization_usage: 'require',
        organization_require_behavior: 'pre_login_prompt',
        organization_discovery_methods: ['email'],
        async_approval_notification_channels: ['guardian-push'],
      };

      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('My Client');
            expect(data.oidc_conformant).to.equal(true);
            expect(data.organization_usage).to.equal('require');
            expect(data.organization_require_behavior).to.equal('pre_login_prompt');
            expect(data.organization_discovery_methods).to.deep.equal(['email']);
            expect(data.async_approval_notification_channels).to.deep.equal(['guardian-push']);
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [clientWithOrganization] }]);
    });

    it('should handle organization_discovery_methods with multiple values', async () => {
      const clientWithMultipleMethods = {
        name: 'My Client',
        organization_usage: 'require',
        organization_require_behavior: 'pre_login_prompt',
        organization_discovery_methods: ['organization_name', 'email'],
        async_approval_notification_channels: ['email', 'guardian-push'],
      };

      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data.organization_discovery_methods).to.deep.equal([
              'organization_name',
              'email',
            ]);
            expect(data.async_approval_notification_channels).to.deep.equal([
              'email',
              'guardian-push',
            ]);
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [clientWithMultipleMethods] }]);
    });

    it('should accept my-account in async_approval_notification_channels', async () => {
      const clientWithMyAccountChannel = {
        name: 'My Client',
        async_approval_notification_channels: ['guardian-push', 'email', 'my-account'],
      };

      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data.async_approval_notification_channels).to.deep.equal([
              'guardian-push',
              'email',
              'my-account',
            ]);
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [clientWithMyAccountChannel] }]);
    });

    it('should update client organization_usage while preserving organization_require_behavior', async () => {
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: function (client_id, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(client_id).to.equal('client1');
            expect(data.organization_usage).to.equal('allow');
            // organization_require_behavior should be preserved if not updated
            expect(data).to.not.have.property('organization_require_behavior');
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'My Client',
                organization_usage: 'require',
                organization_require_behavior: 'pre_login_prompt',
                organization_discovery_methods: ['email'],
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'My Client',
              organization_usage: 'allow',
            },
          ],
        },
      ]);
    });

    it('should update client and remove organization_discovery_methods by setting to null', async () => {
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: function (client_id, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(client_id).to.equal('client1');
            expect(data.organization_require_behavior).to.equal('post_login_prompt');
            // eslint-disable-next-line no-unused-expressions
            expect(data.organization_discovery_methods).to.be.null;
            // eslint-disable-next-line no-unused-expressions
            expect(data.async_approval_notification_channels).to.be.null;
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'My Client',
                organization_usage: 'allow',
                organization_require_behavior: 'pre_login_prompt',
                organization_discovery_methods: ['email'],
                async_approval_notification_channels: ['guardian-push', 'email'],
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'My Client',
              organization_require_behavior: 'post_login_prompt',
              organization_discovery_methods: null,
              async_approval_notification_channels: null,
            },
          ],
        },
      ]);
    });

    it('should migrate deprecated cross_origin_auth to cross_origin_authentication on create', async () => {
      const createdClients = [];
      const auth0 = {
        clients: {
          create: function (data) {
            createdClients.push(data);
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'deprecatedOnlyClient',
              app_type: 'spa',
              cross_origin_auth: true,
            },
            {
              name: 'bothFieldsClient',
              app_type: 'spa',
              cross_origin_auth: false,
              cross_origin_authentication: true,
            },
            {
              name: 'newOnlyClient',
              app_type: 'spa',
              cross_origin_authentication: false,
            },
          ],
        },
      ]);

      expect(createdClients).to.have.lengthOf(3);

      const deprecatedOnlyClient = createdClients.find((c) => c.name === 'deprecatedOnlyClient');
      expect(deprecatedOnlyClient).to.not.have.property('cross_origin_auth');
      expect(deprecatedOnlyClient.cross_origin_authentication).to.equal(true);

      const bothFieldsClient = createdClients.find((c) => c.name === 'bothFieldsClient');
      expect(bothFieldsClient).to.not.have.property('cross_origin_auth');
      expect(bothFieldsClient.cross_origin_authentication).to.equal(true);

      const newOnlyClient = createdClients.find((c) => c.name === 'newOnlyClient');
      expect(newOnlyClient).to.not.have.property('cross_origin_auth');
      expect(newOnlyClient.cross_origin_authentication).to.equal(false);
    });

    it('should migrate deprecated cross_origin_auth to cross_origin_authentication on update', async () => {
      const updatedClients = [];
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: function (clientId, data) {
            updatedClients.push({ ...data, client_id: clientId });
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              { client_id: 'client1', name: 'deprecatedOnlyClient' },
              { client_id: 'client2', name: 'bothFieldsClient' },
              { client_id: 'client3', name: 'newOnlyClient' },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'deprecatedOnlyClient',
              app_type: 'spa',
              cross_origin_auth: true,
            },
            {
              name: 'bothFieldsClient',
              app_type: 'spa',
              cross_origin_auth: false,
              cross_origin_authentication: true,
            },
            {
              name: 'newOnlyClient',
              app_type: 'spa',
              cross_origin_authentication: false,
            },
          ],
        },
      ]);

      expect(updatedClients).to.have.lengthOf(3);

      const deprecatedOnlyClient = updatedClients.find((c) => c.client_id === 'client1');
      expect(deprecatedOnlyClient).to.not.have.property('cross_origin_auth');
      expect(deprecatedOnlyClient.cross_origin_authentication).to.equal(true);

      const bothFieldsClient = updatedClients.find((c) => c.client_id === 'client2');
      expect(bothFieldsClient).to.not.have.property('cross_origin_auth');
      expect(bothFieldsClient.cross_origin_authentication).to.equal(true);

      const newOnlyClient = updatedClients.find((c) => c.client_id === 'client3');
      expect(newOnlyClient).to.not.have.property('cross_origin_auth');
      expect(newOnlyClient.cross_origin_authentication).to.equal(false);
    });

    it('should create client with on_behalf_of_token_exchange in token_exchange', async () => {
      let wasCreateCalled = false;
      const clientWithOnBehalfOf = {
        name: 'My On-Behalf-Of Client',
        token_exchange: {
          allow_any_profile_of_type: ['on_behalf_of_token_exchange'],
        },
      };

      const auth0 = {
        clients: {
          create: function (data) {
            wasCreateCalled = true;
            expect(data).to.be.an('object');
            expect(data.name).to.equal('My On-Behalf-Of Client');
            expect(data.token_exchange).to.deep.equal({
              allow_any_profile_of_type: ['on_behalf_of_token_exchange'],
            });
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ clients: [clientWithOnBehalfOf] }]);
      expect(wasCreateCalled).to.be.true;
    });

    it('should update client with on_behalf_of_token_exchange in token_exchange', async () => {
      let wasUpdateCalled = false;

      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: function (client_id, data) {
            wasUpdateCalled = true;
            expect(client_id).to.equal('client1');
            expect(data.token_exchange).to.deep.equal({
              allow_any_profile_of_type: ['on_behalf_of_token_exchange'],
            });
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'My Client',
                token_exchange: {
                  allow_any_profile_of_type: ['custom_authentication'],
                },
              },
            ]),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'My Client',
              token_exchange: {
                allow_any_profile_of_type: ['on_behalf_of_token_exchange'],
              },
            },
          ],
        },
      ]);
      expect(wasUpdateCalled).to.be.true;
    });

    it('should create client with oidc_logout configuration', async () => {
      const clientWithOidcLogout = {
        name: 'My Client with OIDC Logout',
        app_type: 'regular_web',
        oidc_logout: {
          backchannel_logout_urls: ['https://example.com/logout'],
          backchannel_logout_initiators: {
            mode: 'custom',
            selected_initiators: ['rp-logout', 'idp-logout'],
          },
          backchannel_logout_session_metadata: {
            include: true,
          },
        },
      };

      const auth0 = {
        clients: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('My Client with OIDC Logout');
            expect(data.oidc_logout).to.deep.equal({
              backchannel_logout_urls: ['https://example.com/logout'],
              backchannel_logout_initiators: {
                mode: 'custom',
                selected_initiators: ['rp-logout', 'idp-logout'],
              },
              backchannel_logout_session_metadata: {
                include: true,
              },
            });
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'clients', []),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ clients: [clientWithOidcLogout] }]);
    });

    it('should update client with oidc_logout configuration', async () => {
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: [] }),
          update: function (client_id, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(client_id).to.equal('client1');
            expect(data.oidc_logout).to.deep.equal({
              backchannel_logout_urls: ['https://new-example.com/logout'],
              backchannel_logout_initiators: {
                mode: 'all',
                selected_initiators: [],
              },
              backchannel_logout_session_metadata: {
                include: false,
              },
            });
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'My Client',
                oidc_logout: {
                  backchannel_logout_urls: ['https://example.com/logout'],
                  backchannel_logout_initiators: {
                    mode: 'custom',
                    selected_initiators: ['rp-logout'],
                  },
                },
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'My Client',
              oidc_logout: {
                backchannel_logout_urls: ['https://new-example.com/logout'],
                backchannel_logout_initiators: {
                  mode: 'all',
                  selected_initiators: [],
                },
                backchannel_logout_session_metadata: {
                  include: false,
                },
              },
            },
          ],
        },
      ]);
    });
  });

  describe('#clients getType credential enrichment', () => {
    it('should enrich credential stubs with full metadata for clients with client_authentication_methods', async () => {
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: {} }),
          update: () => Promise.resolve({ data: {} }),
          delete: () => Promise.resolve({ data: {} }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'My App',
                client_authentication_methods: {
                  private_key_jwt: { credentials: [{ id: 'cred_abc' }] },
                },
              },
            ]),
          credentials: {
            list: () =>
              Promise.resolve([
                {
                  id: 'cred_abc',
                  name: 'my-key',
                  credential_type: 'public_key',
                  kid: 'kid123',
                  alg: 'RS256',
                },
              ]),
          },
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const result = await handler.getType();

      const cred = result[0].client_authentication_methods.private_key_jwt.credentials[0];
      expect(cred.name).to.equal('my-key');
      expect(cred.credential_type).to.equal('public_key');
      expect(cred.id).to.equal(undefined);
      expect(cred.kid).to.equal(undefined);
      expect(cred.alg).to.equal(undefined);
    });

    it('should strip token_vault_privileged_access.credentials on export while keeping ip_allowlist and grants', async () => {
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: {} }),
          update: () => Promise.resolve({ data: {} }),
          delete: () => Promise.resolve({ data: {} }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'Privileged App',
                token_vault_privileged_access: {
                  credentials: [{ id: 'cred_abc' }],
                  ip_allowlist: ['10.0.0.1'],
                  grants: [{ connection: 'google-oauth2', scopes: ['openid'] }],
                },
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const result = await handler.getType();

      const tvpa = result[0].token_vault_privileged_access;
      expect(tvpa).to.not.have.property('credentials');
      expect(tvpa.ip_allowlist).to.deep.equal(['10.0.0.1']);
      expect(tvpa.grants).to.deep.equal([{ connection: 'google-oauth2', scopes: ['openid'] }]);
    });
  });

  describe('#clients pem stripping in processChanges', () => {
    it('should always strip client_authentication_methods from PATCH', async () => {
      const updatePayloads = {};
      const auth0 = {
        clients: {
          create: () => Promise.resolve({ data: {} }),
          update: (clientId, data) => {
            updatePayloads[clientId] = data;
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: {} }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'App With PEM',
                client_authentication_methods: {
                  private_key_jwt: { credentials: [{ id: 'cred_abc', name: 'my-key' }] },
                },
              },
              {
                client_id: 'client2',
                name: 'App Without PEM',
                client_authentication_methods: {
                  private_key_jwt: {
                    credentials: [{ name: 'other-key', credential_type: 'public_key' }],
                  },
                },
              },
            ]),
          credentials: {
            list: () =>
              Promise.resolve([{ id: 'cred_abc', name: 'my-key', credential_type: 'public_key' }]),
          },
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              client_id: 'client1',
              name: 'App With PEM',
              client_authentication_methods: {
                private_key_jwt: {
                  credentials: [
                    {
                      name: 'my-key',
                      pem: '-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----\n',
                      credential_type: 'public_key',
                    },
                  ],
                },
              },
            },
            {
              client_id: 'client2',
              name: 'App Without PEM',
              client_authentication_methods: {
                private_key_jwt: {
                  credentials: [{ name: 'other-key', credential_type: 'public_key' }],
                },
              },
            },
          ],
        },
      ]);

      expect(updatePayloads['client1']).to.not.have.property('client_authentication_methods');
      expect(updatePayloads['client2']).to.not.have.property('client_authentication_methods');
    });

    it('should strip the entire token_vault_privileged_access object from create/update', async () => {
      const createPayloads = [];
      const updatePayloads = {};
      const auth0 = {
        clients: {
          create: (data) => {
            createPayloads.push(data);
            return Promise.resolve({ data });
          },
          update: (clientId, data) => {
            updatePayloads[clientId] = data;
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: {} }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'Existing Privileged App',
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      const tvpa = {
        credentials: [{ id: 'cred_stale' }],
        ip_allowlist: ['10.0.0.1'],
        grants: [{ connection: 'google-oauth2', scopes: ['openid'] }],
      };

      await stageFn.apply(handler, [
        {
          clients: [
            // Existing client -> update
            {
              client_id: 'client1',
              name: 'Existing Privileged App',
              token_vault_privileged_access: { ...tvpa },
            },
            // New client -> create
            { name: 'New Privileged App', token_vault_privileged_access: { ...tvpa } },
          ],
        },
      ]);

      // The Management API requires credentials whenever token_vault_privileged_access
      // is sent, but those are non-portable tenant-specific ids the CLI never persists.
      // The whole object is therefore stripped on write — the field is export-only.
      expect(updatePayloads['client1']).to.not.have.property('token_vault_privileged_access');
      expect(createPayloads[0]).to.not.have.property('token_vault_privileged_access');
    });

    it('should strip b2b_integration_configuration from PATCH when existing client lacks it', async () => {
      const updatePayloads = {};
      const auth0 = {
        clients: {
          create: (data) => Promise.resolve({ data }),
          update: (clientId, data) => {
            updatePayloads[clientId] = data;
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: {} }),
          list: (params) =>
            mockPagedData(params, 'clients', [{ client_id: 'client1', name: 'Existing Client' }]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              client_id: 'client1',
              name: 'Existing Client',
              b2b_integration_configuration: { integration_type: 'custom_auth_server' },
            },
          ],
        },
      ]);

      expect(updatePayloads['client1']).to.not.have.property('b2b_integration_configuration');
    });

    it('should strip null b2b_integration_configuration from PATCH when existing client lacks it', async () => {
      const updatePayloads = {};
      const auth0 = {
        clients: {
          create: (data) => Promise.resolve({ data }),
          update: (clientId, data) => {
            updatePayloads[clientId] = data;
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: {} }),
          list: (params) =>
            mockPagedData(params, 'clients', [{ client_id: 'client1', name: 'Existing Client' }]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              client_id: 'client1',
              name: 'Existing Client',
              b2b_integration_configuration: null,
            },
          ],
        },
      ]);

      // null for a client that never had the field is a no-op — strip silently, no API error.
      expect(updatePayloads['client1']).to.not.have.property('b2b_integration_configuration');
    });

    it('should pass b2b_integration_configuration in PATCH when existing client already has it', async () => {
      const updatePayloads = {};
      const auth0 = {
        clients: {
          create: (data) => Promise.resolve({ data }),
          update: (clientId, data) => {
            updatePayloads[clientId] = data;
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: {} }),
          list: (params) =>
            mockPagedData(params, 'clients', [
              {
                client_id: 'client1',
                name: 'Existing B2B Client',
                b2b_integration_configuration: { integration_type: 'custom_auth_server' },
              },
            ]),
        },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };

      const handler = new clients.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              client_id: 'client1',
              name: 'Existing B2B Client',
              b2b_integration_configuration: { integration_type: 'third_party' },
            },
          ],
        },
      ]);

      expect(updatePayloads['client1']).to.have.property('b2b_integration_configuration');
      expect(updatePayloads['client1'].b2b_integration_configuration).to.deep.equal({
        integration_type: 'third_party',
      });
    });
  });

  describe('#clients oidc_support', () => {
    const mockAuth0 = (overrides = {}, existing = []) => ({
      clients: {
        create: (data) => Promise.resolve({ data }),
        update: (clientId, data) => Promise.resolve({ data }),
        delete: () => Promise.resolve({ data: {} }),
        list: (params) => mockPagedData(params, 'clients', existing),
        ...overrides,
      },
      connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
      userAttributeProfiles: {
        list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
      },
      pool,
    });

    const runProcessChanges = async (auth0, assets) => {
      const handler = new clients.default({ client: pageClient(auth0), config });
      await Object.getPrototypeOf(handler).processChanges.apply(handler, [assets]);
    };

    describe('schema', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });

      it('should accept is_allowed with allow_all_scopes', () => {
        const valid = ajv.validate(clients.schema, [
          { name: 'c', oidc_support: { is_allowed: true, allow_all_scopes: true } },
        ]);
        expect(valid).to.equal(true);
      });

      it('should accept is_allowed with allowed_scopes', () => {
        const valid = ajv.validate(clients.schema, [
          { name: 'c', oidc_support: { is_allowed: true, allowed_scopes: ['profile', 'email'] } },
        ]);
        expect(valid).to.equal(true);
      });

      it('should accept is_allowed false on its own', () => {
        const valid = ajv.validate(clients.schema, [
          { name: 'c', oidc_support: { is_allowed: false } },
        ]);
        expect(valid).to.equal(true);
      });

      it('should reject null', () => {
        const valid = ajv.validate(clients.schema, [{ name: 'c', oidc_support: null }]);
        expect(valid).to.equal(false);
      });

      it('should reject openid as an allowed scope', () => {
        const valid = ajv.validate(clients.schema, [
          { name: 'c', oidc_support: { is_allowed: true, allowed_scopes: ['openid'] } },
        ]);
        expect(valid).to.equal(false);
      });

      [
        ['is_allowed alone', { is_allowed: true }, true],
        ['an empty allowed_scopes', { is_allowed: true, allowed_scopes: [] }, true],
        [
          'allow_all_scopes false with allowed_scopes',
          { is_allowed: true, allow_all_scopes: false, allowed_scopes: ['email'] },
          true,
        ],
        [
          'allow_all_scopes false without allowed_scopes',
          { is_allowed: true, allow_all_scopes: false },
          false,
        ],
        [
          'allow_all_scopes true with allowed_scopes',
          { is_allowed: true, allow_all_scopes: true, allowed_scopes: ['email'] },
          false,
        ],
        [
          'allowed_scopes when is_allowed is false',
          { is_allowed: false, allowed_scopes: ['email'] },
          false,
        ],
        [
          'allow_all_scopes when is_allowed is false',
          { is_allowed: false, allow_all_scopes: false },
          false,
        ],
      ].forEach(([title, value, expected]) => {
        it(`should ${expected ? 'accept' : 'reject'} ${title}`, () => {
          const valid = ajv.validate(clients.schema, [{ name: 'c', oidc_support: value }]);
          expect(valid).to.equal(expected);
        });
      });

      it('should reject a missing is_allowed', () => {
        const valid = ajv.validate(clients.schema, [
          { name: 'c', oidc_support: { allow_all_scopes: true } },
        ]);
        expect(valid).to.equal(false);
      });
    });

    it('should send oidc_support when creating a client', async () => {
      let created;
      const auth0 = mockAuth0({
        create: (data) => {
          created = data;
          return Promise.resolve({ data });
        },
      });

      await runProcessChanges(auth0, {
        clients: [{ name: 'strictClient', oidc_support: { is_allowed: false } }],
      });

      expect(created.oidc_support).to.deep.equal({ is_allowed: false });
    });

    it('should send oidc_support when updating a client', async () => {
      let updated;
      const auth0 = mockAuth0(
        {
          update: (clientId, data) => {
            updated = data;
            return Promise.resolve({ data });
          },
        },
        [{ client_id: 'client1', name: 'c', oidc_support: { is_allowed: false } }]
      );

      await runProcessChanges(auth0, {
        clients: [
          {
            client_id: 'client1',
            name: 'c',
            oidc_support: { is_allowed: true, allowed_scopes: ['profile'] },
          },
        ],
      });

      expect(updated.oidc_support).to.deep.equal({ is_allowed: true, allowed_scopes: ['profile'] });
    });

    it('should create without oidc_support and warn when the tenant does not have it enabled', async () => {
      const payloads = [];
      const auth0 = mockAuth0({
        create: (data) => {
          payloads.push(data);
          if (data.oidc_support) return Promise.reject(notEnabledError());
          return Promise.resolve({ data });
        },
      });

      const warnings = await withCapturedWarnings(() =>
        runProcessChanges(auth0, {
          clients: [{ name: 'someClient', oidc_support: { is_allowed: false } }],
        })
      );

      expect(payloads).to.have.length(2);
      expect(payloads[1]).to.not.have.property('oidc_support');
      expect(payloads[1].name).to.equal('someClient');
      expect(warnings.some((w) => w.includes('oidc_support') && w.includes('someClient'))).to.equal(
        true
      );
    });

    it('should update without oidc_support and warn when the tenant does not have it enabled', async () => {
      const payloads = [];
      const auth0 = mockAuth0(
        {
          update: (clientId, data) => {
            payloads.push(data);
            if (data.oidc_support) return Promise.reject(notEnabledError());
            return Promise.resolve({ data });
          },
        },
        [{ client_id: 'client1', name: 'c', description: 'old' }]
      );

      const warnings = await withCapturedWarnings(() =>
        runProcessChanges(auth0, {
          clients: [
            {
              client_id: 'client1',
              name: 'c',
              description: 'new',
              oidc_support: { is_allowed: false },
            },
          ],
        })
      );

      expect(payloads).to.have.length(2);
      expect(payloads[1]).to.not.have.property('oidc_support');
      expect(payloads[1].description).to.equal('new');
      expect(warnings.some((w) => w.includes('oidc_support'))).to.equal(true);
    });

    describe('omitDefaultOidcSupport', () => {
      const allowAll = { is_allowed: true, allow_all_scopes: true };

      it('should drop the allow-all default for a first-party client', () => {
        const client = { name: 'c', is_first_party: true, oidc_support: allowAll };
        expect(clients.omitDefaultOidcSupport(client)).to.deep.equal({
          name: 'c',
          is_first_party: true,
        });
      });

      it('should treat a missing is_first_party as first-party', () => {
        expect(
          clients.omitDefaultOidcSupport({ name: 'c', oidc_support: allowAll })
        ).to.not.have.property('oidc_support');
      });

      it('should ignore third_party_security_mode on a first-party client', () => {
        const client = {
          name: 'c',
          is_first_party: true,
          third_party_security_mode: 'strict',
          oidc_support: allowAll,
        };
        expect(clients.omitDefaultOidcSupport(client)).to.not.have.property('oidc_support');
      });

      it('should drop the allow-all default for a permissive third-party client', () => {
        const client = { name: 'c', is_first_party: false, oidc_support: allowAll };
        expect(clients.omitDefaultOidcSupport(client)).to.not.have.property('oidc_support');
      });

      it('should drop the deny default for a strict third-party client', () => {
        const client = {
          name: 'c',
          is_first_party: false,
          third_party_security_mode: 'strict',
          oidc_support: { is_allowed: false },
        };
        expect(clients.omitDefaultOidcSupport(client)).to.not.have.property('oidc_support');
      });

      it('should keep a value that is the default for another class', () => {
        const strictWithAllowAll = {
          name: 'c',
          is_first_party: false,
          third_party_security_mode: 'strict',
          oidc_support: allowAll,
        };
        const firstPartyDenied = {
          name: 'c',
          is_first_party: true,
          oidc_support: { is_allowed: false },
        };
        expect(clients.omitDefaultOidcSupport(strictWithAllowAll)).to.equal(strictWithAllowAll);
        expect(clients.omitDefaultOidcSupport(firstPartyDenied)).to.equal(firstPartyDenied);
      });

      it('should keep a non-default value and return clients without oidc_support unchanged', () => {
        const scoped = {
          name: 'c',
          is_first_party: true,
          oidc_support: { is_allowed: true, allowed_scopes: ['profile'] },
        };
        const plain = { name: 'c' };
        expect(clients.omitDefaultOidcSupport(scoped)).to.equal(scoped);
        expect(clients.omitDefaultOidcSupport(plain)).to.equal(plain);
      });

      it('should not mutate the client it is given', () => {
        const client = { name: 'c', is_first_party: true, oidc_support: allowAll };
        clients.omitDefaultOidcSupport(client);
        expect(client.oidc_support).to.deep.equal(allowAll);
      });
    });

    describe('CIMD clients', () => {
      const cimdUrl = 'https://mcpserver.example.com/client.json';
      const existingCimd = [
        { client_id: 'client1', name: 'MCP Tool Server', external_client_id: cimdUrl },
      ];
      const localCimd = {
        name: 'MCP Tool Server',
        external_client_id: cimdUrl,
        description: 'updated description',
        oidc_support: { is_allowed: true, allowed_scopes: ['profile'] },
      };

      it('should send oidc_support when updating a CIMD client', async () => {
        const updates = [];
        const auth0 = mockAuth0(
          {
            update: (clientId, data) => {
              updates.push({ clientId, data });
              return Promise.resolve({ data });
            },
          },
          existingCimd
        );

        await runProcessChanges(auth0, { clients: [localCimd] });

        expect(updates).to.deep.equal([
          {
            clientId: 'client1',
            data: {
              description: 'updated description',
              oidc_support: { is_allowed: true, allowed_scopes: ['profile'] },
            },
          },
        ]);
      });

      it('should send redirection_policy when updating a CIMD client', async () => {
        const updates = [];
        const auth0 = mockAuth0(
          {
            update: (clientId, data) => {
              updates.push({ clientId, data });
              return Promise.resolve({ data });
            },
          },
          [{ ...existingCimd[0], redirection_policy: 'open_redirect_protection' }]
        );

        await runProcessChanges(auth0, {
          clients: [
            {
              name: 'MCP Tool Server',
              external_client_id: cimdUrl,
              redirection_policy: 'allow_always',
              // Sourced from the metadata document; the API rejects these on CIMD clients
              callbacks: ['http://localhost/callback'],
              token_endpoint_auth_method: 'none',
            },
          ],
        });

        expect(updates).to.deep.equal([
          {
            clientId: 'client1',
            data: { redirection_policy: 'allow_always' },
          },
        ]);
      });

      it('should update a CIMD client without oidc_support and warn when the tenant does not have it enabled', async () => {
        const payloads = [];
        const auth0 = mockAuth0(
          {
            update: (clientId, data) => {
              payloads.push(data);
              if (data.oidc_support) return Promise.reject(notEnabledError());
              return Promise.resolve({ data });
            },
          },
          existingCimd
        );

        const warnings = await withCapturedWarnings(() =>
          runProcessChanges(auth0, { clients: [localCimd] })
        );

        expect(payloads).to.deep.equal([
          { description: 'updated description', oidc_support: localCimd.oidc_support },
          { description: 'updated description' },
        ]);
        expect(
          warnings.some((w) => w.includes('oidc_support') && w.includes('MCP Tool Server'))
        ).to.equal(true);
      });
    });
  });

  describe('#clients google_account_linking', () => {
    const galNotEnabled = () =>
      notEnabledError('google_account_linking is not available for this tenant.');

    const mockAuth0 = (overrides = {}, existing = []) => ({
      clients: {
        create: (data) => Promise.resolve({ data }),
        update: (clientId, data) => Promise.resolve({ data }),
        delete: () => Promise.resolve({ data: {} }),
        list: (params) => mockPagedData(params, 'clients', existing),
        ...overrides,
      },
      connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
      userAttributeProfiles: {
        list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
      },
      pool,
    });

    const runProcessChanges = async (auth0, assets) => {
      const handler = new clients.default({ client: pageClient(auth0), config });
      await Object.getPrototypeOf(handler).processChanges.apply(handler, [assets]);
    };

    describe('schema', () => {
      const ajv = new Ajv({ useDefaults: true, nullable: true });
      const validate = (value) =>
        ajv.validate(clients.schema, [{ name: 'c', google_account_linking: value }]);

      [{ allow_streamlined_linking: true }, { allow_streamlined_linking: false }, null].forEach(
        (value) => {
          it(`should accept ${JSON.stringify(value)}`, () => {
            expect(validate(value)).to.equal(true);
          });
        }
      );

      [
        {},
        { allow_streamlined_linking: 'yes' },
        { allow_streamlined_linking: true, other: 1 },
        'enabled',
      ].forEach((value) => {
        it(`should reject ${JSON.stringify(value)}`, () => {
          expect(validate(value)).to.equal(false);
        });
      });
    });

    it('should send google_account_linking when creating a client', async () => {
      let created;
      const auth0 = mockAuth0({
        create: (data) => {
          created = data;
          return Promise.resolve({ data });
        },
      });

      await runProcessChanges(auth0, {
        clients: [{ name: 'c', google_account_linking: { allow_streamlined_linking: true } }],
      });

      expect(created.google_account_linking).to.deep.equal({ allow_streamlined_linking: true });
    });

    it('should drop a null google_account_linking when creating a client', async () => {
      let created;
      const auth0 = mockAuth0({
        create: (data) => {
          created = data;
          return Promise.resolve({ data });
        },
      });

      await runProcessChanges(auth0, { clients: [{ name: 'c', google_account_linking: null }] });

      expect(created).to.deep.equal({ name: 'c' });
    });

    it('should send google_account_linking when updating a client', async () => {
      let updated;
      const auth0 = mockAuth0(
        {
          update: (clientId, data) => {
            updated = data;
            return Promise.resolve({ data });
          },
        },
        [
          {
            client_id: 'client1',
            name: 'c',
            google_account_linking: { allow_streamlined_linking: true },
          },
        ]
      );

      await runProcessChanges(auth0, {
        clients: [
          {
            client_id: 'client1',
            name: 'c',
            google_account_linking: { allow_streamlined_linking: false },
          },
        ],
      });

      expect(updated.google_account_linking).to.deep.equal({ allow_streamlined_linking: false });
    });

    it('should send a null google_account_linking when updating a client to clear it', async () => {
      let updated;
      const auth0 = mockAuth0(
        {
          update: (clientId, data) => {
            updated = data;
            return Promise.resolve({ data });
          },
        },
        [
          {
            client_id: 'client1',
            name: 'c',
            google_account_linking: { allow_streamlined_linking: true },
          },
        ]
      );

      await runProcessChanges(auth0, {
        clients: [{ client_id: 'client1', name: 'c', google_account_linking: null }],
      });

      expect(updated).to.have.property('google_account_linking', null);
    });

    it('should create without google_account_linking and warn when the tenant does not have it enabled', async () => {
      const payloads = [];
      const auth0 = mockAuth0({
        create: (data) => {
          payloads.push(data);
          if (data.google_account_linking) return Promise.reject(galNotEnabled());
          return Promise.resolve({ data });
        },
      });

      const warnings = await withCapturedWarnings(() =>
        runProcessChanges(auth0, {
          clients: [
            { name: 'someClient', google_account_linking: { allow_streamlined_linking: false } },
          ],
        })
      );

      expect(payloads).to.have.length(2);
      expect(payloads[1]).to.deep.equal({ name: 'someClient' });
      expect(
        warnings.some((w) => w.includes('google_account_linking') && w.includes('someClient'))
      ).to.equal(true);
    });

    it('should update without google_account_linking and warn when the tenant does not have it enabled', async () => {
      const payloads = [];
      const auth0 = mockAuth0(
        {
          update: (clientId, data) => {
            payloads.push(data);
            if (data.google_account_linking) return Promise.reject(galNotEnabled());
            return Promise.resolve({ data });
          },
        },
        [{ client_id: 'client1', name: 'c', description: 'old' }]
      );

      const warnings = await withCapturedWarnings(() =>
        runProcessChanges(auth0, {
          clients: [
            {
              client_id: 'client1',
              name: 'c',
              description: 'new',
              google_account_linking: { allow_streamlined_linking: true },
            },
          ],
        })
      );

      expect(payloads).to.have.length(2);
      expect(payloads[1]).to.not.have.property('google_account_linking');
      expect(payloads[1].description).to.equal('new');
      expect(warnings.some((w) => w.includes('google_account_linking'))).to.equal(true);
    });

    it('should skip both oidc_support and google_account_linking when the tenant has neither enabled', async () => {
      const payloads = [];
      const auth0 = mockAuth0({
        create: (data) => {
          payloads.push(data);
          if (data.oidc_support) return Promise.reject(notEnabledError());
          if (data.google_account_linking) return Promise.reject(galNotEnabled());
          return Promise.resolve({ data });
        },
      });

      const warnings = await withCapturedWarnings(() =>
        runProcessChanges(auth0, {
          clients: [
            {
              name: 'c',
              oidc_support: { is_allowed: false },
              google_account_linking: { allow_streamlined_linking: true },
            },
          ],
        })
      );

      expect(payloads[payloads.length - 1]).to.deep.equal({ name: 'c' });
      expect(warnings.filter((w) => w.includes('oidc_support'))).to.have.length(1);
      expect(warnings.filter((w) => w.includes('google_account_linking'))).to.have.length(1);
    });

    it('should skip each field once when google_account_linking is rejected before oidc_support', async () => {
      const payloads = [];
      const auth0 = mockAuth0({
        create: (data) => {
          payloads.push(data);
          if (data.google_account_linking) return Promise.reject(galNotEnabled());
          if (data.oidc_support) return Promise.reject(notEnabledError());
          return Promise.resolve({ data });
        },
      });

      const warnings = await withCapturedWarnings(() =>
        runProcessChanges(auth0, {
          clients: [
            {
              name: 'c',
              oidc_support: { is_allowed: false },
              google_account_linking: { allow_streamlined_linking: true },
            },
          ],
        })
      );

      expect(payloads).to.have.length(3);
      expect(payloads[payloads.length - 1]).to.deep.equal({ name: 'c' });
      expect(warnings.filter((w) => w.includes('oidc_support'))).to.have.length(1);
      expect(warnings.filter((w) => w.includes('google_account_linking'))).to.have.length(1);
    });

    it('should keep google_account_linking when only oidc_support is unavailable', async () => {
      const payloads = [];
      const auth0 = mockAuth0({
        create: (data) => {
          payloads.push(data);
          if (data.oidc_support) return Promise.reject(notEnabledError());
          return Promise.resolve({ data });
        },
      });

      await withCapturedWarnings(() =>
        runProcessChanges(auth0, {
          clients: [
            {
              name: 'c',
              oidc_support: { is_allowed: false },
              google_account_linking: { allow_streamlined_linking: true },
            },
          ],
        })
      );

      expect(payloads[payloads.length - 1]).to.deep.equal({
        name: 'c',
        google_account_linking: { allow_streamlined_linking: true },
      });
    });

    it('should rethrow a google_account_linking validation error without retrying', async () => {
      let calls = 0;
      const auth0 = mockAuth0({
        create: () => {
          calls += 1;
          return Promise.reject(
            Object.assign(new Error('Bad'), {
              statusCode: 400,
              body: {
                errorCode: 'invalid_body',
                message:
                  '`google_account_linking` can only be configured for a confidential client',
              },
            })
          );
        },
      });

      let error;
      try {
        await runProcessChanges(auth0, {
          clients: [{ name: 'c', google_account_linking: { allow_streamlined_linking: true } }],
        });
      } catch (err) {
        error = err;
      }

      expect(error).to.be.an('error');
      expect(calls).to.equal(1);
    });

    describe('CIMD clients', () => {
      const cimdUrl = 'https://mcpserver.example.com/client.json';
      const existingCimd = [
        { client_id: 'client1', name: 'MCP Tool Server', external_client_id: cimdUrl },
      ];
      const localCimd = {
        name: 'MCP Tool Server',
        external_client_id: cimdUrl,
        description: 'updated description',
        google_account_linking: { allow_streamlined_linking: true },
      };

      it('should send google_account_linking when updating a CIMD client', async () => {
        const updates = [];
        const auth0 = mockAuth0(
          {
            update: (clientId, data) => {
              updates.push({ clientId, data });
              return Promise.resolve({ data });
            },
          },
          existingCimd
        );

        await runProcessChanges(auth0, { clients: [localCimd] });

        expect(updates).to.deep.equal([
          {
            clientId: 'client1',
            data: {
              description: 'updated description',
              google_account_linking: { allow_streamlined_linking: true },
            },
          },
        ]);
      });

      it('should send a null google_account_linking when updating a CIMD client to clear it', async () => {
        const updates = [];
        const auth0 = mockAuth0(
          {
            update: (clientId, data) => {
              updates.push({ clientId, data });
              return Promise.resolve({ data });
            },
          },
          existingCimd
        );

        await runProcessChanges(auth0, {
          clients: [{ ...localCimd, google_account_linking: null }],
        });

        expect(updates).to.deep.equal([
          {
            clientId: 'client1',
            data: { description: 'updated description', google_account_linking: null },
          },
        ]);
      });

      it('should update a CIMD client without google_account_linking and warn when the tenant does not have it enabled', async () => {
        const payloads = [];
        const auth0 = mockAuth0(
          {
            update: (clientId, data) => {
              payloads.push(data);
              if (data.google_account_linking) return Promise.reject(galNotEnabled());
              return Promise.resolve({ data });
            },
          },
          existingCimd
        );

        const warnings = await withCapturedWarnings(() =>
          runProcessChanges(auth0, { clients: [localCimd] })
        );

        expect(payloads).to.deep.equal([
          {
            description: 'updated description',
            google_account_linking: { allow_streamlined_linking: true },
          },
          { description: 'updated description' },
        ]);
        expect(
          warnings.some(
            (w) => w.includes('google_account_linking') && w.includes('MCP Tool Server')
          )
        ).to.equal(true);
      });
    });
  });

  describe('#clients validate', () => {
    it('should allow validation when external_metadata_type is set without external_client_id', async () => {
      const handler = new clients.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;

      await stageFn.apply(handler, [
        {
          clients: [
            {
              name: 'broken-cimd-client',
              external_metadata_type: 'cimd',
            },
          ],
        },
      ]);
    });
  });

  describe('#clients dryRunChanges exclusions', () => {
    const dryRunConfig = (extra = {}) => {
      const data = { AUTH0_CLIENT_ID: 'deploy_client', AUTH0_ALLOW_DELETE: true, ...extra };
      return (key) => data[key];
    };

    const buildHandler = (tenantClients, handlerConfig) => {
      const auth0 = {
        clients: { list: (params) => mockPagedData(params, 'clients', tenantClients) },
        connectionProfiles: { list: (params) => mockPagedData(params, 'connectionProfiles', []) },
        userAttributeProfiles: {
          list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
        },
        pool,
      };
      return new clients.default({ client: pageClient(auth0), config: handlerConfig });
    };

    const tenantClients = [
      { client_id: 'a', name: 'App A', description: 'old', is_first_party: true },
      { client_id: 'b', name: 'App B', description: 'old', is_first_party: true },
      { client_id: 'deploy_client', name: 'Deploy Client', is_first_party: true },
      { client_id: 'stale', name: 'Stale App', is_first_party: true },
    ];

    it('should leave excluded clients and the management client out of deletes', async () => {
      const handler = buildHandler(tenantClients, dryRunConfig());

      const changes = await handler.dryRunChanges({
        clients: [{ name: 'App A', description: 'old', is_first_party: true }],
        exclude: { clients: ['App B'] },
      });

      expect(changes.del.map((c) => c.name)).to.deep.equal(['Stale App']);
    });

    it('should leave excluded clients out of updates and creates', async () => {
      const handler = buildHandler(tenantClients, dryRunConfig());

      const changes = await handler.dryRunChanges({
        clients: [
          { name: 'App A', description: 'new', is_first_party: true },
          { name: 'App B', description: 'new', is_first_party: true },
          { name: 'Excluded New', is_first_party: true },
          { name: 'Brand New', is_first_party: true },
        ],
        exclude: { clients: ['App B', 'Excluded New'] },
      });

      expect(changes.update.map((c) => c.name)).to.deep.equal(['App A']);
      expect(changes.create.map((c) => c.name)).to.deep.equal(['Brand New']);
    });

    it('should report excluded clients when nothing is excluded', async () => {
      const handler = buildHandler(tenantClients, dryRunConfig());

      const changes = await handler.dryRunChanges({
        clients: [{ name: 'App A', description: 'old', is_first_party: true }],
      });

      expect(changes.del.map((c) => c.name)).to.have.members(['App B', 'Stale App']);
    });

    it('should leave third-party clients out of the changes when AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS is true', async () => {
      const handler = buildHandler(
        tenantClients,
        dryRunConfig({ AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS: true })
      );

      const changes = await handler.dryRunChanges({
        clients: [
          { name: 'Third Party New', is_first_party: false },
          { name: 'First Party New', is_first_party: true },
        ],
      });

      expect(changes.create.map((c) => c.name)).to.deep.equal(['First Party New']);
    });
  });
});
