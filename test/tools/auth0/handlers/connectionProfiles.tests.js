const Ajv = require('ajv');
const { expect } = require('chai');
const connectionProfiles = require('../../../../src/tools/auth0/handlers/connectionProfiles');
const { mockPagedData } = require('../../../utils');
const pageClient = require('../../../../src/tools/auth0/client').default;

const pool = {
  addEachTask: (data) => {
    if (data.data && data.data.length) {
      data.generator(data.data[0]);
    }
    return { promise: () => null };
  },
};

describe('#connectionProfiles handler', () => {
  const config = function (key) {
    return config.data && config.data[key];
  };

  config.data = {
    AUTH0_ALLOW_DELETE: true,
  };

  describe('#connectionProfiles schema', () => {
    const ajv = new Ajv({ useDefaults: true, nullable: true });

    it('should pass validation with cross_app_access_resource_app', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        {
          name: 'someProfile',
          cross_app_access_resource_app: {
            status: {
              default_value: 'enabled',
              allowed_values: ['enabled', 'disabled'],
            },
          },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should pass validation with cross_app_access_resource_app omitting optional allowed_values', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        {
          name: 'someProfile',
          cross_app_access_resource_app: {
            status: {
              default_value: 'disabled',
            },
          },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should fail validation with cross_app_access_resource_app.status missing default_value', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        {
          name: 'someProfile',
          cross_app_access_resource_app: {
            status: {
              allowed_values: ['enabled', 'disabled'],
            },
          },
        },
      ]);
      expect(valid).to.equal(false);
    });

    it('should fail validation with cross_app_access_resource_app missing status', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        {
          name: 'someProfile',
          cross_app_access_resource_app: {},
        },
      ]);
      expect(valid).to.equal(false);
    });

    it('should pass validation with directory_sync in enabled_features (API default)', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        {
          name: 'someProfile',
          enabled_features: ['scim', 'universal_logout', 'directory_sync'],
          strategy_overrides: {
            okta: { enabled_features: ['directory_sync'] },
          },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should fail validation with an unknown enabled_features value', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        { name: 'someProfile', enabled_features: ['scim', 'not_a_feature'] },
      ]);
      expect(valid).to.equal(false);
    });

    it('should pass validation with provisioning and domain_aliases_config', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        {
          name: 'someProfile',
          provisioning: {
            scim: {
              tokens: {
                scopes: ['get:users', 'post:users'],
                default_expiry: 3600,
                max_allowed_expiry: null,
              },
            },
            google_workspace: { sync_users: true },
          },
          strategy_overrides: {
            okta: {
              provisioning: { scim: { tokens: { scopes: ['get:users'] } } },
            },
          },
          domain_aliases_config: { domain_verification: 'required' },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should pass validation with null provisioning and domain_aliases_config', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        { name: 'someProfile', provisioning: null, domain_aliases_config: null },
      ]);
      expect(valid).to.equal(true);
    });

    it('should fail validation with an unknown provisioning scope', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        {
          name: 'someProfile',
          provisioning: { scim: { tokens: { scopes: ['get:groups'] } } },
        },
      ]);
      expect(valid).to.equal(false);
    });

    it('should fail validation with an unknown domain_verification value', () => {
      const valid = ajv.validate(connectionProfiles.schema, [
        { name: 'someProfile', domain_aliases_config: { domain_verification: 'sometimes' } },
      ]);
      expect(valid).to.equal(false);
    });
  });

  describe('#connectionProfiles validate', () => {
    it('should not allow same names', async () => {
      const handler = new connectionProfiles.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'someProfile',
        },
        {
          name: 'someProfile',
        },
      ];

      try {
        await stageFn.apply(handler, [{ connectionProfiles: data }]);
      } catch (err) {
        expect(err).to.be.an('object');
        expect(err.message).to.include('Names must be unique');
      }
    });

    it('should pass validation', async () => {
      const handler = new connectionProfiles.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'someProfile',
        },
      ];

      await stageFn.apply(handler, [{ connectionProfiles: data }]);
    });
  });

  describe('#connectionProfiles process', () => {
    it('should create connectionProfile', async () => {
      const auth0 = {
        connectionProfiles: {
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('someProfile');
            return Promise.resolve({ data });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: (params) => mockPagedData(params, 'connectionProfiles', []),
        },
        pool,
      };

      const handler = new connectionProfiles.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ connectionProfiles: [{ name: 'someProfile' }] }]);
    });

    it('should update connectionProfile', async () => {
      const auth0 = {
        connectionProfiles: {
          create: () => Promise.resolve({ data: [] }),
          update: function (id, data) {
            (() => expect(this).to.not.be.undefined)();
            expect(id).to.be.a('string');
            expect(id).to.equal('cp_123');
            expect(data).to.be.an('object');
            expect(data.enabled_features).to.deep.equal(['scim']);
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'connectionProfiles', [
              { id: 'cp_123', name: 'someProfile', enabled_features: [] },
            ]),
        },
        pool,
      };

      const handler = new connectionProfiles.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        { connectionProfiles: [{ name: 'someProfile', enabled_features: ['scim'] }] },
      ]);
    });

    it('should send directory_sync, provisioning and domain_aliases_config on update', async () => {
      const desired = {
        name: 'someProfile',
        enabled_features: ['scim', 'directory_sync'],
        provisioning: {
          scim: {
            tokens: { scopes: ['get:users'], default_expiry: 7200, max_allowed_expiry: null },
          },
        },
        domain_aliases_config: { domain_verification: 'optional' },
      };
      let updatePayload;
      const auth0 = {
        connectionProfiles: {
          create: () => Promise.resolve({ data: [] }),
          update: (id, data) => {
            updatePayload = data;
            return Promise.resolve({ data });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: (params) =>
            mockPagedData(params, 'connectionProfiles', [{ id: 'cp_123', name: 'someProfile' }]),
        },
        pool,
      };

      const handler = new connectionProfiles.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ connectionProfiles: [{ ...desired }] }]);
      expect(updatePayload).to.deep.include(desired);
    });

    it('should delete connectionProfile', async () => {
      const auth0 = {
        connectionProfiles: {
          create: () => Promise.resolve({ data: [] }),
          update: () => Promise.resolve({ data: [] }),
          delete: function (id) {
            (() => expect(this).to.not.be.undefined)();
            expect(id).to.be.a('string');
            expect(id).to.equal('cp_123');
            return Promise.resolve({ data: [] });
          },
          list: (params) =>
            mockPagedData(params, 'connectionProfiles', [{ id: 'cp_123', name: 'someProfile' }]),
        },
        pool,
      };

      const handler = new connectionProfiles.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ connectionProfiles: [] }]);
    });
  });
});
