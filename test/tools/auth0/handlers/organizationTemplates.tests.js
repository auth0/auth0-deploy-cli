const { PromisePoolExecutor } = require('promise-pool-executor');

const Ajv = require('ajv');
const { expect } = require('chai');
const organizationTemplates = require('../../../../src/tools/auth0/handlers/organizationTemplates');
const { mockPagedData } = require('../../../utils');
const pageClient = require('../../../../src/tools/auth0/client').default;

const pool = new PromisePoolExecutor({
  concurrencyLimit: 3,
  frequencyLimit: 1000,
  frequencyWindow: 1000, // 1 sec
});

const baseTemplate = {
  name: 'Default Template',
  organization_deletion_behavior: 'allow_if_empty',
  enforce_permission_ceiling: true,
  enforce_self_assignment_restriction: false,
};

// Tenant resources that templates can reference
const references = {
  connectionProfiles: [{ id: 'cop_1', name: 'Enterprise Profile' }],
  userAttributeProfiles: [{ id: 'uap_1', name: 'Default UAP' }],
  clients: [{ client_id: 'client_1', name: 'Invite App' }],
  roles: [{ id: 'rol_1', name: 'Org Admin' }],
};

const mockClient = (templateOverrides = {}, templates = []) => ({
  organizationTemplates: {
    list: (params) => mockPagedData(params, 'organization_templates', templates),
    create: () => Promise.resolve({}),
    update: () => Promise.resolve({}),
    ...templateOverrides,
  },
  connectionProfiles: {
    list: (params) => mockPagedData(params, 'connection_profiles', references.connectionProfiles),
  },
  userAttributeProfiles: {
    list: (params) =>
      mockPagedData(params, 'user_attribute_profiles', references.userAttributeProfiles),
  },
  clients: {
    list: (params) => mockPagedData(params, 'clients', references.clients),
  },
  roles: {
    list: (params) => mockPagedData(params, 'roles', references.roles),
  },
  pool,
});

describe('#organizationTemplates handler', () => {
  const config = function (key) {
    return config.data && config.data[key];
  };

  beforeEach(() => {
    config.data = {
      AUTH0_ALLOW_DELETE: true,
    };
  });

  describe('#organizationTemplates schema', () => {
    const ajv = new Ajv({ useDefaults: true, nullable: true });

    it('should pass validation with all fields', () => {
      const valid = ajv.validate(organizationTemplates.schema, [
        {
          ...baseTemplate,
          is_default: true,
          connection_deletion_behavior: 'allow',
          connection_profile_id: 'Enterprise Profile',
          user_attribute_profile_id: null,
          allowed_strategies: ['okta', 'samlp'],
          invitation_landing_client_id: 'Invite App',
          admin_roles_assignment: ['Org Admin'],
          use_for_organization_discovery: { default_value: false, allowed_values: [false, true] },
          third_party_client_access: { default_value: 'block', allowed_values: ['block'] },
        },
      ]);
      expect(valid).to.equal(true);
      expect(ajv.errors).to.be.null;
    });

    it('should fail validation with allow as the third_party_client_access default', () => {
      const valid = ajv.validate(organizationTemplates.schema, [
        {
          ...baseTemplate,
          third_party_client_access: { default_value: 'allow', allowed_values: ['allow', 'block'] },
        },
      ]);
      expect(valid).to.equal(false);
    });

    it('should pass validation with allow in third_party_client_access allowed_values', () => {
      const valid = ajv.validate(organizationTemplates.schema, [
        {
          ...baseTemplate,
          third_party_client_access: { default_value: 'block', allowed_values: ['allow', 'block'] },
        },
      ]);
      expect(valid).to.equal(true);
    });

    it('should fail validation with an unknown allowed strategy', () => {
      const valid = ajv.validate(organizationTemplates.schema, [
        { ...baseTemplate, allowed_strategies: ['auth0'] },
      ]);
      expect(valid).to.equal(false);
    });

    it('should fail validation with an unknown organization_deletion_behavior', () => {
      const valid = ajv.validate(organizationTemplates.schema, [
        { ...baseTemplate, organization_deletion_behavior: 'never' },
      ]);
      expect(valid).to.equal(false);
    });

    it('should fail validation without a name', () => {
      const { name, ...withoutName } = baseTemplate;
      expect(name).to.be.a('string');
      const valid = ajv.validate(organizationTemplates.schema, [withoutName]);
      expect(valid).to.equal(false);
    });
  });

  describe('#organizationTemplates validate', () => {
    it('should not allow same names', async () => {
      const handler = new organizationTemplates.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;

      try {
        await stageFn.apply(handler, [
          { organizationTemplates: [{ ...baseTemplate }, { ...baseTemplate }] },
        ]);
        expect.fail('validate should have thrown');
      } catch (err) {
        expect(err.message).to.include('Names must be unique');
      }
    });

    it('should not allow more than one default template', async () => {
      const handler = new organizationTemplates.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;

      try {
        await stageFn.apply(handler, [
          {
            organizationTemplates: [
              { ...baseTemplate, name: 'A', is_default: true },
              { ...baseTemplate, name: 'B', is_default: true },
            ],
          },
        ]);
        expect.fail('validate should have thrown');
      } catch (err) {
        expect(err.message).to.include('Only one organization template can have is_default');
        expect(err.message).to.include('A, B');
      }
    });

    it('should pass validation with a single default template', async () => {
      const handler = new organizationTemplates.default({ client: {}, config });
      const stageFn = Object.getPrototypeOf(handler).validate;

      await stageFn.apply(handler, [
        {
          organizationTemplates: [
            { ...baseTemplate, name: 'A', is_default: true },
            { ...baseTemplate, name: 'B', is_default: false },
          ],
        },
      ]);
    });
  });

  describe('#organizationTemplates getType', () => {
    it('should export references by name', async () => {
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient({}, [
            {
              id: 'ort_1',
              ...baseTemplate,
              connection_profile_id: 'cop_1',
              user_attribute_profile_id: 'uap_1',
              invitation_landing_client_id: 'client_1',
              admin_roles_assignment: ['rol_1', 'rol_sys_unknown'],
            },
          ])
        ),
        config,
      });

      const data = await handler.getType();
      expect(data).to.deep.equal([
        {
          id: 'ort_1',
          ...baseTemplate,
          connection_profile_id: 'Enterprise Profile',
          user_attribute_profile_id: 'Default UAP',
          invitation_landing_client_id: 'Invite App',
          // Unresolvable IDs (e.g. System Roles) are kept as-is
          admin_roles_assignment: ['Org Admin', 'rol_sys_unknown'],
        },
      ]);
    });

    it('should not fetch reference data when templates have no references', async () => {
      const client = mockClient({}, [{ id: 'ort_1', ...baseTemplate }]);
      client.roles.list = () => {
        throw new Error('roles should not be listed');
      };
      const handler = new organizationTemplates.default({ client: pageClient(client), config });

      const data = await handler.getType();
      expect(data).to.deep.equal([{ id: 'ort_1', ...baseTemplate }]);
    });

    [403, 404, 501].forEach((statusCode) => {
      it(`should return null when the API returns ${statusCode}`, async () => {
        const handler = new organizationTemplates.default({
          client: pageClient(
            mockClient({
              list: () => {
                const err = new Error('unavailable');
                err.statusCode = statusCode;
                return Promise.reject(err);
              },
            })
          ),
          config,
        });

        const data = await handler.getType();
        expect(data).to.equal(null);
      });
    });

    it('should return null when the feature is off (400 feature_not_enabled)', async () => {
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient({
            list: () => {
              const err = new Error('feature not enabled');
              err.statusCode = 400;
              err.body = { errorCode: 'feature_not_enabled' };
              return Promise.reject(err);
            },
          })
        ),
        config,
      });

      expect(await handler.getType()).to.equal(null);
    });

    it('should rethrow other 400 errors', async () => {
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient({
            list: () => {
              const err = new Error('bad request');
              err.statusCode = 400;
              err.body = { errorCode: 'invalid_query_string' };
              return Promise.reject(err);
            },
          })
        ),
        config,
      });

      try {
        await handler.getType();
        expect.fail('getType should have thrown');
      } catch (err) {
        expect(err.message).to.equal('bad request');
      }
    });

    it('should rethrow unexpected errors', async () => {
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient({
            list: () => {
              const err = new Error('boom');
              err.statusCode = 500;
              return Promise.reject(err);
            },
          })
        ),
        config,
      });

      try {
        await handler.getType();
        expect.fail('getType should have thrown');
      } catch (err) {
        expect(err.message).to.equal('boom');
      }
    });
  });

  describe('#organizationTemplates process', () => {
    it('should create a template with references resolved to IDs', async () => {
      let createPayload;
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient({
            create: (data) => {
              createPayload = data;
              return Promise.resolve({ id: 'ort_new', ...data });
            },
          })
        ),
        config,
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          organizationTemplates: [
            {
              ...baseTemplate,
              connection_profile_id: 'Enterprise Profile',
              user_attribute_profile_id: 'Default UAP',
              invitation_landing_client_id: 'Invite App',
              admin_roles_assignment: ['Org Admin'],
            },
          ],
        },
      ]);

      expect(createPayload).to.deep.equal({
        ...baseTemplate,
        connection_profile_id: 'cop_1',
        user_attribute_profile_id: 'uap_1',
        invitation_landing_client_id: 'client_1',
        admin_roles_assignment: ['rol_1'],
      });
      expect(handler.created).to.equal(1);
    });

    it('should update an existing template matched by name, without read-only fields', async () => {
      let updateId;
      let updatePayload;
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient(
            {
              update: (id, data) => {
                updateId = id;
                updatePayload = data;
                return Promise.resolve({ id, ...data });
              },
              create: () => {
                throw new Error('create should not be called');
              },
            },
            [
              {
                id: 'ort_1',
                ...baseTemplate,
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-01T00:00:00.000Z',
              },
            ]
          )
        ),
        config,
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          organizationTemplates: [
            {
              ...baseTemplate,
              enforce_permission_ceiling: false,
              connection_profile_id: 'Enterprise Profile',
              created_at: '2026-12-01T00:00:00.000Z',
            },
          ],
        },
      ]);

      expect(updateId).to.equal('ort_1');
      expect(updatePayload).to.deep.equal({
        ...baseTemplate,
        enforce_permission_ceiling: false,
        connection_profile_id: 'cop_1',
      });
    });

    it('should keep unresolvable references as-is', async () => {
      let createPayload;
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient({
            create: (data) => {
              createPayload = data;
              return Promise.resolve({ id: 'ort_new', ...data });
            },
          })
        ),
        config,
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [
        {
          organizationTemplates: [
            {
              ...baseTemplate,
              connection_profile_id: 'cop_raw',
              admin_roles_assignment: ['rol_x'],
            },
          ],
        },
      ]);

      expect(createPayload.connection_profile_id).to.equal('cop_raw');
      expect(createPayload.admin_roles_assignment).to.deep.equal(['rol_x']);
    });

    it('should leave deletes to the delete pass, even when AUTH0_ALLOW_DELETE is true', async () => {
      const client = mockClient({}, [{ id: 'ort_1', ...baseTemplate }]);
      client.organizationTemplates.delete = () => {
        throw new Error('delete should not be called');
      };
      client.organizationTemplates.update = () => {
        throw new Error('update should not be called');
      };
      const handler = new organizationTemplates.default({ client: pageClient(client), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ organizationTemplates: [] }]);
      expect(handler.deleted).to.equal(0);
    });

    it('should do nothing when organizationTemplates is not set', async () => {
      const client = mockClient({
        list: () => {
          throw new Error('list should not be called');
        },
      });
      const handler = new organizationTemplates.default({ client: pageClient(client), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{}]);
    });

    it('should surface API errors on create', async () => {
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient({
            create: () => {
              const err = new Error('tenant already has 100 templates');
              err.statusCode = 403;
              return Promise.reject(err);
            },
          })
        ),
        config: (key) => ({ AUTH0_MAX_RETRIES: 0 }[key]),
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      try {
        await stageFn.apply(handler, [{ organizationTemplates: [{ ...baseTemplate }] }]);
        expect.fail('processChanges should have thrown');
      } catch (err) {
        expect(err.message).to.include('Problem creating organizationTemplates');
        expect(err.message).to.include('tenant already has 100 templates');
      }
    });
  });

  describe('#organizationTemplates dryRunChanges', () => {
    it('should report no changes when the local config matches the exported template', async () => {
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient({}, [{ id: 'ort_1', ...baseTemplate, connection_profile_id: 'cop_1' }])
        ),
        config,
      });

      const changes = await handler.dryRunChanges({
        organizationTemplates: [{ ...baseTemplate, connection_profile_id: 'Enterprise Profile' }],
      });
      expect(changes.create).to.have.length(0);
      expect(changes.update).to.have.length(0);
    });

    it('should preview deletes for templates missing from the config', async () => {
      const handler = new organizationTemplates.default({
        client: pageClient(
          mockClient({}, [
            { id: 'ort_1', ...baseTemplate },
            { id: 'ort_2', ...baseTemplate, name: 'Other Template' },
          ])
        ),
        config,
      });

      const changes = await handler.dryRunChanges({
        organizationTemplates: [{ ...baseTemplate, enforce_permission_ceiling: false }],
      });
      expect(changes.del.map((t) => t.name)).to.deep.equal(['Other Template']);
      expect(changes.update.map((t) => t.name)).to.deep.equal([baseTemplate.name]);
    });
  });
});
