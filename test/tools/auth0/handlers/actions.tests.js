import chai, { expect } from 'chai';
import chaiAsPromised from 'chai-as-promised';
import pageClient from '../../../../src/tools/auth0/client';

const actions = require('../../../../src/tools/auth0/handlers/actions');
const { mockPagedData } = require('../../../utils');

chai.use(chaiAsPromised);

const pool = {
  addEachTask: (data) => {
    if (data.data && data.data.length) {
      data.generator(data.data[0]);
    }
    return { promise: () => null };
  },
};

describe('#actions handler', () => {
  const config = function (key) {
    return config.data && config.data[key];
  };

  config.data = {
    AUTH0_ALLOW_DELETE: true,
  };

  describe('#Actions validate', () => {
    it('should not allow same names', (done) => {
      const auth0 = {
        actions: {
          list: () => Promise.resolve({ data: [] }),
        },
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'actions-one',
          supported_triggers: [
            {
              id: 'post-login',
              version: 'v1',
            },
          ],
        },
        {
          name: 'actions-one',
          supported_triggers: [
            {
              id: 'credentials-exchange',
              version: 'v1',
            },
          ],
        },
      ];

      stageFn
        .apply(handler, [{ actions: data }])
        .then(() => done(new Error('Expecting error')))
        .catch((err) => {
          expect(err).to.be.an('object');
          expect(err.message).to.include('Names must be unique');
          done();
        });
    });

    it('should pass validation', async () => {
      const auth0 = {
        actions: {
          list: () => Promise.resolve({ data: [] }),
        },
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).validate;
      const data = [
        {
          name: 'action-one',
          supported_triggers: [
            {
              id: 'post-login',
              version: 'v1',
            },
          ],
          deployed_version: {
            code: 'some code',
            dependencies: [],
            secrets: [],
            runtime: 'node12',
          },
        },
        {
          name: 'action-two',
          supported_triggers: [
            {
              id: 'post-login',
              version: 'v1',
            },
          ],
        },
      ];

      await stageFn.apply(handler, [{ actions: data }]);
    });
  });

  describe('#action process', () => {
    it('should create action', async () => {
      const version = {
        code: 'action-code',
        dependencies: [],
        id: 'version-id',
        runtime: 'node12',
        secrets: [],
      };

      const actionId = 'new-action-id';
      const action = {
        name: 'action-test',
        supported_triggers: [
          {
            id: 'post-login',
            version: 'v1',
          },
        ],
      };

      const auth0 = {
        actions: {
          get: (params) => {
            expect(params.id).to.equal(actionId);
            return Promise.resolve({ data: { ...action, id: actionId } });
          },
          create: function (data) {
            (() => expect(this).to.not.be.undefined)();
            expect(data).to.be.an('object');
            expect(data.name).to.equal('action-test');
            expect(data.supported_triggers[0].id).to.equal('post-login');
            expect(data.supported_triggers[0].version).to.equal('v1');
            return Promise.resolve({ data: { ...data, id: actionId } });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: () => {
            if (!auth0.listCalled) {
              auth0.listCalled = true;
              return Promise.resolve({ data: [] });
            }
            return Promise.resolve({
              data: [
                {
                  name: action.name,
                  supported_triggers: action.supported_triggers,
                  id: actionId,
                },
              ],
            });
          },
          createVersion: () => Promise.resolve({ data: version }),
        },
        pool,
        listCalled: true,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ actions: [action] }]);
    });

    it('newly-created action should get deployed', async () => {
      let didDeployGetCalled = false;

      const version = {
        code: 'action-code',
        dependencies: [],
        id: 'version-id',
        runtime: 'node12',
        secrets: [],
      };

      const actionId = 'new-action-id';
      const action = {
        name: 'action-test',
        deployed: true,
        supported_triggers: [
          {
            id: 'post-login',
            version: 'v1',
          },
        ],
      };

      const auth0 = {
        actions: {
          get: (params) => {
            expect(params.id).to.equal(actionId);
            return Promise.resolve({ data: { ...action, id: actionId } });
          },
          create: (data) => Promise.resolve({ data: { ...data, id: actionId } }),
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: () => {
            if (!auth0.listCalled) {
              auth0.listCalled = true;
              return Promise.resolve(mockPagedData({ include_totals: true }, 'actions', []));
            }

            return Promise.resolve(
              mockPagedData({ include_totals: true }, 'actions', [
                {
                  name: action.name,
                  supported_triggers: action.supported_triggers,
                  id: actionId,
                },
              ])
            );
          },
          createVersion: () => Promise.resolve({ data: version }),
          deploy: (id) => {
            expect(id).to.equal(actionId);
            didDeployGetCalled = true;
          },
        },
        pool,
        listCalled: false,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ actions: [action] }]);

      expect(didDeployGetCalled).to.equal(true);
    });

    it('should create action with node26 runtime', async () => {
      let didCreateGetCalled = false;
      const actionId = 'new-action-id';
      const action = {
        name: 'action-node26',
        code: 'exports.onExecutePostLogin = async (event, api) => {};',
        runtime: 'node26',
        supported_triggers: [
          {
            id: 'post-login',
            version: 'v3',
          },
        ],
      };

      const auth0 = {
        actions: {
          get: () => Promise.resolve({ data: { ...action, id: actionId } }),
          create: (data) => {
            expect(data.name).to.equal('action-node26');
            expect(data.runtime).to.equal('node26');
            didCreateGetCalled = true;
            return Promise.resolve({ data: { ...data, id: actionId } });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: () => Promise.resolve({ data: [] }),
        },
        pool,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ actions: [action] }]);

      expect(didCreateGetCalled).to.equal(true);
    });

    it('should update action runtime from node22 to node26', async () => {
      let didUpdateGetCalled = false;
      const actionId = 'existing-action-id';
      const action = {
        name: 'action-node26',
        code: 'exports.onExecutePostLogin = async (event, api) => {};',
        runtime: 'node26',
        supported_triggers: [
          {
            id: 'post-login',
            version: 'v3',
          },
        ],
      };

      const auth0 = {
        actions: {
          get: () => Promise.resolve({ data: { ...action, id: actionId } }),
          create: () => {
            throw new Error('create should not be called');
          },
          update: (id, data) => {
            expect(id).to.equal(actionId);
            expect(data.runtime).to.equal('node26');
            didUpdateGetCalled = true;
            return Promise.resolve({ data: { ...data, id } });
          },
          delete: () => Promise.resolve({ data: [] }),
          list: () =>
            mockPagedData({ include_totals: true }, 'actions', [
              {
                ...action,
                id: actionId,
                runtime: 'node22',
              },
            ]),
        },
        pool,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ actions: [action] }]);

      expect(didUpdateGetCalled).to.equal(true);
    });

    it('should get actions', async () => {
      const code = 'action-code';

      const actionsData = [
        {
          id: 'action-id-1',
          name: 'action-test-1',
          secrets: [],
          dependencies: [],
          code: code,
          status: 'build',
          supported_triggers: [
            {
              id: 'post-login',
              version: 'v1',
            },
          ],
          deployed: true,
        },
      ];

      const auth0 = {
        actions: {
          list: () => mockPagedData({ include_totals: true }, 'actions', actionsData),
        },
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const data = await handler.getType();
      expect(data).to.deep.include({ ...actionsData[0], deployed: true });
    });

    it('should throw informative error when actions service returns "An internal server error occurred" 500 error', async () => {
      const auth0 = {
        actions: {
          list: () => {
            const error = new Error();
            error.statusCode = 500;
            error.message = 'An internal server error occurred';
            throw error;
          },
        },
        pool,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      await expect(handler.getType()).to.be.rejectedWith(
        "Cannot process actions because the actions service is currently unavailable. Retrying may result in a successful operation. Alternatively, adding 'actions' to `AUTH0_EXCLUDED` configuration property will provide ability to skip until service is restored to actions service. This is not an issue with the Deploy CLI."
      );
    });

    it('should return an empty array for 501 status code', async () => {
      const auth0 = {
        actions: {
          list: () => {
            const error = new Error('Feature is not yet implemented');
            error.statusCode = 501;
            throw error;
          },
        },
        pool,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const data = await handler.getType();
      expect(data).to.deep.equal(null);
    });

    it('should return an empty array for 404 status code', async () => {
      const auth0 = {
        actions: {
          list: () => {
            const error = new Error('Not found');
            error.statusCode = 404;
            throw error;
          },
        },
        pool,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const data = await handler.getType();
      expect(data).to.deep.equal(null);
    });

    it('should return an empty array when the feature flag is disabled', async () => {
      const auth0 = {
        actions: {
          list: () => {
            const error = new Error('Not enabled');
            error.statusCode = 403;
            error.originalError = {
              response: {
                body: {
                  errorCode: 'feature_not_enabled',
                },
              },
            };
            throw error;
          },
        },
        pool,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const data = await handler.getType();
      expect(data).to.deep.equal(null);
    });

    it('should throw an error for all other failed requests', async () => {
      const auth0 = {
        actions: {
          list: () => {
            const error = new Error('Bad request');
            error.statusCode = 500;
            throw error;
          },
        },
        pool,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      try {
        await handler.getType();
      } catch (error) {
        expect(error).to.be.an.instanceOf(Error);
      }
    });

    it('should remove action', async () => {
      const auth0 = {
        actions: {
          create: () => Promise.resolve({ data: [] }),
          update: () => Promise.resolve({ data: [] }),
          delete: (data) => {
            expect(data).to.be.a('string');
            expect(data).to.equal('action-1');
            return Promise.resolve({ data });
          },
          list: () =>
            mockPagedData({ include_totals: true }, 'actions', [
              {
                id: 'action-1',
                name: 'action-test',
                supported_triggers: [
                  {
                    id: 'post-login',
                    version: 'v1',
                  },
                ],
              },
            ]),
          getVersion: () =>
            Promise.resolve({
              data: {
                action: {},
                code: "/** @type {PostLoginAction} */\nmodule.exports = async (event, context) => {\n    console.log('new version');\n    return {};\n  };\n  ",
                dependencies: [],
                runtime: 'node12',
                id: '0906fe5b-f4d6-44ec-a8f1-3c05fc186483',
                deployed: true,
                number: 1,
                built_at: '2020-12-03T15:20:54.413725492Z',
                status: 'built',
                created_at: '2020-12-03T15:20:52.094497448Z',
                updated_at: '2020-12-03T15:20:54.415669983Z',
              },
            }),
        },
        pool,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ actions: [] }]);
    });

    it('should not remove marketplace action', async () => {
      let wasDeleteCalled = false;

      const marketplaceAction = {
        id: 'D1AF7CCF-7ZAB-417F-81C0-533595A926D8',
        name: 'Travel0 Integration',
        supported_triggers: [
          {
            id: 'post-login',
            version: 'v1',
          },
        ],
        created_at: '2022-08-22T23:57:45.856907897Z',
        updated_at: '2022-08-22T23:57:45.856907897Z',
        installed_integration_id: '73f156dc-e7aa-47b4-9dda-0ef741205c31',
        integration: {
          id: '046042e2-5732-48ef-9313-0a93778ea8b1',
          catalog_id: 'travel0-action',
          url_slug: 'travel0-sms',
          partner_id: 'bea44019-d08d-47cd-b4f9-30074ca2ab69',
          name: 'Travel0',
          logo: 'https://cdn.auth0.com/travel0-logo.png',
          updated_at: '2022-05-03T15:05:45.684007768Z',
          created_at: '2021-08-24T20:49:30.446854653Z',
          feature_type: 'action',
          current_release: {
            id: '',
            semver: {},
          },
          all_changes_deployed: false,
        },
      };

      const auth0 = {
        actions: {
          list: () => Promise.resolve({ data: [marketplaceAction] }),
          delete: () => {
            wasDeleteCalled = true;
          },
        },
        pool,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      await stageFn.apply(handler, [{ actions: [] }]);

      expect(wasDeleteCalled).to.equal(false);
    });

    it('should enrich actions with module IDs and version IDs', async () => {
      const actionId = 'action-with-modules-id';
      const moduleId = 'module-id-1';
      const moduleVersionId = 'version-id-1';

      const action = {
        name: 'action-with-modules',
        supported_triggers: [
          {
            id: 'post-login',
            version: 'v1',
          },
        ],
        modules: [
          {
            module_name: 'test-module',
            module_version_number: 1,
          },
        ],
      };

      const auth0 = {
        actions: {
          get: () => Promise.resolve({ data: { ...action, id: actionId } }),
          create: (data) => Promise.resolve({ data: { ...data, id: actionId } }),
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: () => {
            if (!auth0.listCalled) {
              auth0.listCalled = true;
              return mockPagedData({ include_totals: true }, 'actions', []);
            }
            return mockPagedData({ include_totals: true }, 'actions', [
              {
                name: action.name,
                supported_triggers: action.supported_triggers,
                id: actionId,
              },
            ]);
          },
          createVersion: () =>
            Promise.resolve({
              data: {
                code: 'action-code',
                dependencies: [],
                id: 'version-id',
                runtime: 'node12',
                secrets: [],
              },
            }),
          modules: {
            list: () =>
              mockPagedData({ paginate: true }, 'modules', [
                {
                  id: moduleId,
                  name: 'test-module',
                  code: 'module.exports = {};',
                },
              ]),
            versions: {
              list: () =>
                Promise.resolve(
                  mockPagedData({ paginate: true }, 'versions', [
                    {
                      id: moduleVersionId,
                      version_number: 1,
                    },
                  ])
                ),
            },
          },
        },
        pool: {
          addEachTask: (data) => {
            const results = data.data.map(data.generator);
            return { promise: () => Promise.all(results) };
          },
        },
        listCalled: false,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ actions: [action] }]);
    });

    it('should fetch modules from API even when actionModules are provided in assets', async () => {
      const actionId = 'action-with-modules-id';
      const moduleId = 'module-id-from-api';
      const moduleVersionId = 'version-uuid-from-api';

      const action = {
        name: 'action-with-modules',
        supported_triggers: [{ id: 'post-login', version: 'v1' }],
        modules: [{ module_name: 'test-module', module_version_number: 1 }],
      };

      // Local config module — has no `id` field (desired state only)
      const localConfigModule = { name: 'test-module', code: 'module.exports = {};' };

      let modulesListCalled = false;
      let createCalledWith = null;

      const auth0 = {
        actions: {
          get: () => Promise.resolve({ data: { ...action, id: actionId } }),
          create: (data) => {
            createCalledWith = data;
            return Promise.resolve({ data: { ...data, id: actionId } });
          },
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: () => {
            if (!auth0.listCalled) {
              auth0.listCalled = true;
              return mockPagedData({ include_totals: true }, 'actions', []);
            }
            return mockPagedData({ include_totals: true }, 'actions', [
              { name: action.name, supported_triggers: action.supported_triggers, id: actionId },
            ]);
          },
          createVersion: () =>
            Promise.resolve({
              data: {
                code: 'action-code',
                dependencies: [],
                id: 'version-id',
                runtime: 'node12',
                secrets: [],
              },
            }),
          modules: {
            list: () => {
              modulesListCalled = true;
              return mockPagedData({ paginate: true }, 'modules', [
                { id: moduleId, name: 'test-module', code: 'module.exports = {};' },
              ]);
            },
            versions: {
              list: () =>
                Promise.resolve(
                  mockPagedData({ paginate: true }, 'versions', [
                    { id: moduleVersionId, version_number: 1 },
                  ])
                ),
            },
          },
        },
        pool: {
          addEachTask: (data) => {
            const results = data.data.map(data.generator);
            return { promise: () => Promise.all(results) };
          },
        },
        listCalled: false,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      // Pass both actions and actionModules in assets (the bug scenario)
      await stageFn.apply(handler, [{ actions: [action], actionModules: [localConfigModule] }]);

      // API must have been called to resolve module IDs — not the local config shortcut
      expect(modulesListCalled).to.equal(true);

      // The created action must have a valid module_version_id, not undefined or ''
      expect(createCalledWith.modules[0].module_version_id).to.equal(moduleVersionId);
      expect(createCalledWith.modules[0].module_id).to.equal(moduleId);
    });

    it('should throw an error when the requested module version number is not found in API', async () => {
      const actionId = 'action-missing-version-id';
      const moduleId = 'module-id-from-api';

      const action = {
        name: 'action-missing-version',
        supported_triggers: [{ id: 'post-login', version: 'v1' }],
        // references version 99 which does not exist in the API
        modules: [{ module_name: 'test-module', module_version_number: 99 }],
      };

      const auth0 = {
        actions: {
          get: () => Promise.resolve({ data: { ...action, id: actionId } }),
          create: (data) => Promise.resolve({ data: { ...data, id: actionId } }),
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: () => {
            if (!auth0.listCalled) {
              auth0.listCalled = true;
              return mockPagedData({ include_totals: true }, 'actions', []);
            }
            return mockPagedData({ include_totals: true }, 'actions', [
              { name: action.name, supported_triggers: action.supported_triggers, id: actionId },
            ]);
          },
          createVersion: () =>
            Promise.resolve({
              data: {
                code: 'action-code',
                dependencies: [],
                id: 'version-id',
                runtime: 'node12',
                secrets: [],
              },
            }),
          modules: {
            list: () =>
              mockPagedData({ paginate: true }, 'modules', [
                { id: moduleId, name: 'test-module', code: 'module.exports = {};' },
              ]),
            versions: {
              list: () =>
                Promise.resolve(
                  // Only version 1 exists — version 99 is absent
                  mockPagedData({ paginate: true }, 'versions', [
                    { id: 'v1-uuid', version_number: 1 },
                  ])
                ),
            },
          },
        },
        pool: {
          addEachTask: (data) => {
            const results = data.data.map(data.generator);
            return { promise: () => Promise.all(results) };
          },
        },
        listCalled: false,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await expect(stageFn.apply(handler, [{ actions: [action] }])).to.be.rejectedWith(
        /Could not find action module version id for module 'test-module' version '99'/
      );
    });

    it('should successfully process three or more actions that each have modules (regression: pool deadlock)', async () => {
      const moduleId = 'module-id-1';
      const moduleVersionId = 'version-id-1';

      const makeAction = (n) => ({
        name: `action-with-modules-${n}`,
        supported_triggers: [{ id: 'post-login', version: 'v1' }],
        modules: [{ module_name: 'test-module', module_version_number: 1 }],
      });

      const actions3 = [makeAction(1), makeAction(2), makeAction(3)];

      let listCallCount = 0;
      const auth0 = {
        actions: {
          get: (params) => Promise.resolve({ data: { id: params.id } }),
          create: (data) => Promise.resolve({ data: { ...data, id: `${data.name}-id` } }),
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: () => {
            listCallCount += 1;
            if (listCallCount === 1) {
              return mockPagedData({ include_totals: true }, 'actions', []);
            }
            return mockPagedData(
              { include_totals: true },
              'actions',
              actions3.map((a) => ({
                name: a.name,
                supported_triggers: a.supported_triggers,
                id: `${a.name}-id`,
              }))
            );
          },
          modules: {
            list: () =>
              mockPagedData({ paginate: true }, 'modules', [
                { id: moduleId, name: 'test-module', code: 'module.exports = {};' },
              ]),
            versions: {
              list: () =>
                Promise.resolve(
                  mockPagedData({ paginate: true }, 'versions', [
                    { id: moduleVersionId, version_number: 1 },
                  ])
                ),
            },
          },
        },
      };

      // Use real pool via pageClient — this is the scenario that deadlocked before the fix.
      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      // Before the fix this would hang indefinitely; now it should resolve.
      await stageFn.apply(handler, [{ actions: actions3 }]);
    });

    it('should handle actions without modules', async () => {
      const actionId = 'action-no-modules-id';
      const action = {
        name: 'action-no-modules',
        supported_triggers: [
          {
            id: 'post-login',
            version: 'v1',
          },
        ],
      };

      const auth0 = {
        actions: {
          get: () => Promise.resolve({ data: { ...action, id: actionId } }),
          create: (data) => Promise.resolve({ data: { ...data, id: actionId } }),
          update: () => Promise.resolve({ data: [] }),
          delete: () => Promise.resolve({ data: [] }),
          list: () => {
            if (!auth0.listCalled) {
              auth0.listCalled = true;
              return mockPagedData({ include_totals: true }, 'actions', []);
            }
            return mockPagedData({ include_totals: true }, 'actions', [
              {
                name: action.name,
                supported_triggers: action.supported_triggers,
                id: actionId,
              },
            ]);
          },
          createVersion: () =>
            Promise.resolve({
              data: {
                code: 'action-code',
                dependencies: [],
                id: 'version-id',
                runtime: 'node12',
                secrets: [],
              },
            }),
          modules: {
            list: () => mockPagedData({ paginate: true }, 'modules', []),
          },
        },
        pool: {
          addEachTask: (data) => {
            const results = data.data.map(data.generator);
            return { promise: () => Promise.all(results) };
          },
        },
        listCalled: false,
      };

      const handler = new actions.default({ client: pageClient(auth0), config });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ actions: [action] }]);
    });
  });
});
