const { expect } = require('chai');
const organizationTemplatesDelete = require('../../../../src/tools/auth0/handlers/organizationTemplatesDelete');
const { mockPagedData } = require('../../../utils');
const pageClient = require('../../../../src/tools/auth0/client').default;

const template = (name, extra = {}) => ({
  id: `ort_${name}`,
  name,
  organization_deletion_behavior: 'allow',
  enforce_permission_ceiling: false,
  enforce_self_assignment_restriction: false,
  ...extra,
});

// assignedTo maps template ID to the organization IDs explicitly assigned to it
const mockClient = ({ templates = [], assignedTo = {}, deleted = [], list } = {}) => ({
  organizationTemplates: {
    list: list || ((params) => mockPagedData(params, 'organization_templates', templates)),
    listOrganizations: (templateId) => ({
      data: (assignedTo[templateId] || []).map((id) => ({ id })),
      hasNextPage: () => false,
    }),
    delete: (id) => {
      deleted.push(id);
      return Promise.resolve();
    },
  },
});

const run = async (client, assets, allowDelete = true) => {
  const handler = new organizationTemplatesDelete.default({
    client: pageClient(client),
    config: (key) => ({ AUTH0_ALLOW_DELETE: allowDelete }[key]),
  });
  const stageFn = Object.getPrototypeOf(handler).processChanges;
  await stageFn.apply(handler, [assets]);
  return handler;
};

describe('#organizationTemplatesDelete handler', () => {
  it('should run after organizations', () => {
    const { processChanges } = organizationTemplatesDelete.default.prototype;
    expect(processChanges.order).to.equal(75);
  });

  it('should share the organizationTemplates type and contribute nothing to load or dry run', async () => {
    const handler = new organizationTemplatesDelete.default({ client: {}, config: () => true });
    expect(handler.type).to.equal('organizationTemplates');
    expect(await handler.load()).to.deep.equal({});
    expect(await handler.dryRunChanges({ organizationTemplates: [] })).to.deep.equal({
      del: [],
      create: [],
      conflicts: [],
      update: [],
    });
  });

  it('should delete templates that are not in the config', async () => {
    const deleted = [];
    const handler = await run(
      mockClient({ templates: [template('keep'), template('remove')], deleted }),
      { organizationTemplates: [{ name: 'keep' }] }
    );
    expect(deleted).to.deep.equal(['ort_remove']);
    expect(handler.deleted).to.equal(1);
  });

  it('should keep templates matched by id', async () => {
    const deleted = [];
    await run(mockClient({ templates: [template('renamed')], deleted }), {
      organizationTemplates: [{ id: 'ort_renamed', name: 'new name' }],
    });
    expect(deleted).to.deep.equal([]);
  });

  it('should skip the default template', async () => {
    const deleted = [];
    await run(mockClient({ templates: [template('default', { is_default: true })], deleted }), {
      organizationTemplates: [],
    });
    expect(deleted).to.deep.equal([]);
  });

  it('should skip templates still assigned to organizations', async () => {
    const deleted = [];
    await run(
      mockClient({
        templates: [template('assigned'), template('unassigned')],
        assignedTo: { ort_assigned: ['org_1'] },
        deleted,
      }),
      { organizationTemplates: [] }
    );
    expect(deleted).to.deep.equal(['ort_unassigned']);
  });

  it('should not delete when AUTH0_ALLOW_DELETE is false', async () => {
    const deleted = [];
    await run(
      mockClient({
        templates: [template('remove')],
        deleted,
        list: () => {
          throw new Error('list should not be called');
        },
      }),
      { organizationTemplates: [] },
      false
    );
    expect(deleted).to.deep.equal([]);
  });

  it('should do nothing when organizationTemplates is not set', async () => {
    const deleted = [];
    await run(
      mockClient({
        deleted,
        list: () => {
          throw new Error('list should not be called');
        },
      }),
      {}
    );
    expect(deleted).to.deep.equal([]);
  });

  it('should do nothing when organization templates are unavailable', async () => {
    const deleted = [];
    await run(
      mockClient({
        deleted,
        list: () => {
          const err = new Error('Insufficient scope');
          err.statusCode = 403;
          return Promise.reject(err);
        },
      }),
      { organizationTemplates: [] }
    );
    expect(deleted).to.deep.equal([]);
  });

  [403, 404, 501].forEach((statusCode) => {
    it(`should skip, not fail, when delete returns ${statusCode}`, async () => {
      const client = mockClient({ templates: [template('a'), template('b')] });
      const attempted = [];
      client.organizationTemplates.delete = (id) => {
        attempted.push(id);
        const err = new Error('unavailable');
        err.statusCode = statusCode;
        return Promise.reject(err);
      };
      const handler = await run(client, { organizationTemplates: [] });
      // Keeps going after the first failure
      expect(attempted).to.deep.equal(['ort_a', 'ort_b']);
      expect(handler.deleted).to.equal(0);
    });
  });

  it('should surface API errors on delete', async () => {
    const client = mockClient({ templates: [template('remove')] });
    client.organizationTemplates.delete = () => {
      const err = new Error('template is assigned');
      err.statusCode = 409;
      return Promise.reject(err);
    };
    try {
      await run(client, { organizationTemplates: [] });
      expect.fail('processChanges should have thrown');
    } catch (err) {
      expect(err.message).to.include('Problem deleting organizationTemplates {"name":"remove"}');
      expect(err.message).to.include('template is assigned');
    }
  });
});
