import path from 'path';
import fs from 'fs-extra';
import rmdirSync from 'rmdir-sync';
import mkdirp from 'mkdirp';
import chai from 'chai';
import chaiAsPromised from 'chai-as-promised';
import log from '../src/logger';

log.level = 'debug';

chai.use(chaiAsPromised);

export const localDir = 'local';
export const testDataDir = path.resolve(localDir, 'testData');

export function mockPagedData(params, key, data, pages = []) {
  // SDK v5 Page<T> always returns data as an array, with total as a separate property
  const remainingPages = Array.isArray(pages) ? [...pages] : [];

  const pagedResponse = {
    data,
    hasNextPage: () => remainingPages.length > 0,
    getNextPage: () => {
      if (!remainingPages.length) {
        return Promise.resolve({
          data: [],
          hasNextPage: () => false,
          getNextPage: () => Promise.resolve({ data: [], hasNextPage: () => false }),
        });
      }

      const next = remainingPages.shift();
      return Promise.resolve(mockPagedData(params, key, next, remainingPages));
    },
  };

  if (params && params.include_totals) {
    pagedResponse.total = data.length || 0;
    return pagedResponse;
  }

  return pagedResponse;
}

export function mockMgmtClient() {
  // Fake Mgmt Client. Bit hacky but good enough for now.
  return {
    rules: { list: (params) => mockPagedData(params, 'rules', []) },
    hooks: { list: (params) => mockPagedData(params, 'hooks', []) },
    actions: {
      list: () => mockPagedData({ include_totals: true }, 'actions', []),
      modules: {
        list: (params) => mockPagedData(params, 'modules', []),
      },
      triggers: {
        list: () => {},
        bindings: {
          list: (_triggerId) => Promise.resolve({ data: [] }),
        },
      },
    },
    databases: { list: (params) => mockPagedData(params, 'databases', []) },
    connections: { list: (params) => mockPagedData(params, 'connections', []) },
    resourceServers: { list: (params) => mockPagedData(params, 'resource_servers', []) },
    rulesConfigs: { list: (params) => mockPagedData(params, 'rules_configs', []) },
    emails: {
      provider: {
        get: () => ({
          name: 'smtp',
          enabled: true,
        }),
      },
    },
    clientGrants: { list: (params) => mockPagedData(params, 'client_grants', []) },
    guardian: {
      factors: {
        list: () => [],
        sms: {
          getTwilioProvider: () => [],
          getTemplates: () => [],
          getSelectedProvider: () => ({ provider: 'twilio' }),
        },
        phone: {
          getMessageTypes: () => ({ message_types: ['sms'] }),
          getSelectedProvider: () => ({ provider: 'twilio' }),
          get: () => ({ otp_length: 6, otp_expiration_time: 300 }),
          set: (data) => data,
        },
        email: {
          get: () => ({ otp_length: 6, otp_expiration_time: 300 }),
          set: (data) => data,
        },
        pushNotification: {
          getSnsProvider: () => [],
        },
      },
      policies: {
        list: () => [],
      },
      get: () => ({
        display_remember_me_checkbox: true,
        remember_me_default_value: false,
        mfa_session_inactivity_timeout: 604800,
        mfa_session_overall_timeout: 2592000,
      }),
      set: (data) => data,
    },
    emailTemplates: {
      get: (template) => {
        const templateName = typeof template === 'string' ? template : template.templateName;

        return {
          template: templateName,
          enabled: true,
          body: 'fake template',
        };
      },
    },
    clients: {
      list: (params) => {
        const client = {
          name: 'Global Client',
          client_id: 'FMfcgxvzLDvPsgpRFKkLVrnKqGgkHhQV',
          client_secret: 'dummy_client_secret',
          custom_login_page_on: true,
          custom_login_page: '<html>page</html>',
        };

        return mockPagedData(params, 'clients', [client]);
      },
    },
    roles: {
      list: (params) =>
        mockPagedData(params, 'roles', [
          {
            name: 'App Admin',
            id: 'myRoleId',
            description: 'Admin of app',
          },
        ]),
      permissions: {
        list: (params) =>
          mockPagedData(params, 'permissions', [
            {
              permission_name: 'create:data',
              resource_server_identifier: 'urn:ref',
            },
          ]),
      },
    },
    tenants: {
      settings: {
        get: () =>
          new Promise((resolve) => {
            resolve({
              friendly_name: 'Test',
              default_directory: 'users',
              enabled_locales: ['en'],
            });
          }),
      },
      getCustomTextByLanguage: () => Promise.resolve({}),
    },
    attackProtection: {
      botDetection: {
        get: () => ({}),
      },
      breachedPasswordDetection: {
        get: () => ({}),
      },
      bruteForceProtection: {
        get: () => ({}),
      },
      captcha: {
        get: () => ({}),
      },
      suspiciousIpThrottling: {
        get: () => ({}),
      },
      phoneProviderProtection: {
        get: () => ({}),
        patch: (data) => Promise.resolve(data),
      },
    },
    branding: {
      get: () => ({}),
      themes: {
        getDefault: () => {
          const err = new Error('Not found');
          err.statusCode = 404;
          return Promise.reject(err);
        },
      },
      phone: {
        providers: {
          list: () => Promise.resolve({ providers: [] }),
          get: (_id) => Promise.resolve({}),
          create: (data) => Promise.resolve(data),
          update: (_id, data) => Promise.resolve(data),
          delete: (_id) => Promise.resolve(),
        },
        templates: {
          list: () => Promise.resolve({ templates: [] }),
          create: (data) => Promise.resolve(data),
          update: (_id, data) => Promise.resolve(data),
          delete: (_id) => Promise.resolve(),
        },
      },
    },
    logStreams: { list: () => Promise.resolve([]) },
    prompts: {
      customText: {
        get: (_promptType, _language, _options) => Promise.resolve({}),
      },
      partials: {
        get: (_prompt, _options) => Promise.resolve({}),
      },
      rendering: {
        list: () => Promise.resolve({ data: [] }),
      },
      getSettings: () => Promise.resolve(Object.create(null)),
      updateSettings: () => Promise.resolve({}),
    },
    customDomains: {
      // Auth0 SDK v5 returns an array (not Page<T>) for custom domains
      list: () => [],
    },
    forms: { list: (params) => mockPagedData(params, 'forms', []) },
    flows: {
      list: (params) => mockPagedData(params, 'flows', []),
      vault: {
        connections: {
          list: (params) => mockPagedData(params, 'connections', []),
        },
      },
    },
    selfServiceProfiles: {
      list: (params) => mockPagedData(params, 'selfServiceProfiles', []),
    },
    networkAcls: {
      list: (params) => mockPagedData(params, 'network_acls', []),
    },
    keys: {
      networkAcls: {
        list: () => Promise.resolve({ keys: [] }),
      },
    },
    organizations: {
      list: (params) => mockPagedData(params, 'organizations', []),
      enabledConnections: {
        list: (_orgId, params) => mockPagedData(params, 'enabled_connections', []),
      },
      clientGrants: {
        list: (_orgId, params) => mockPagedData(params, 'client_grants', []),
      },
    },
    userAttributeProfiles: {
      list: (params) => mockPagedData(params, 'userAttributeProfiles', []),
    },
    connectionProfiles: {
      list: (params) => mockPagedData(params, 'connectionProfiles', []),
    },
    organizationTemplates: {
      list: (params) => mockPagedData(params, 'organizationTemplates', []),
    },
    clientProfiles: {
      list: (params) => mockPagedData(params, 'clientProfiles', []),
    },
    agents: {
      list: (params) => mockPagedData(params, 'agents', []),
    },
    portals: {
      list: () => Promise.resolve({ portals: [] }),
    },
    tokenExchangeProfiles: {
      list: (params) => mockPagedData(params, 'tokenExchangeProfiles', []),
    },
    workloadIdentityIssuers: {
      list: (params) => mockPagedData(params, 'workload_identity_issuers', []),
    },
    riskAssessments: {
      settings: {
        get: () => Promise.resolve({ enabled: false }),
        newDevice: {
          get: () => Promise.resolve({ remember_for: 30 }),
        },
      },
    },
    supplementalSignals: {
      get: () => Promise.resolve({ akamai_enabled: false }),
    },
    rateLimitPolicies: {
      list: (params) => mockPagedData(params, 'rate_limit_policies', []),
    },
    eventStreams: {
      list: () =>
        Promise.resolve({
          data: [],
          hasNextPage: () => false,
          getNextPage: () => Promise.resolve({ data: [], hasNextPage: () => false }),
        }),
    },
    metricStreams: {
      list: () =>
        Promise.resolve({
          data: [],
          hasNextPage: () => false,
          getNextPage: () => Promise.resolve({ data: [], hasNextPage: () => false }),
        }),
    },
    experimentation: {
      featureFlags: {
        list: () =>
          Promise.resolve({
            data: [],
            hasNextPage: () => false,
            getNextPage: () => Promise.resolve({ data: [], hasNextPage: () => false }),
          }),
        variations: {
          list: () => Promise.resolve({ variations: [] }),
        },
      },
      segments: {
        list: () =>
          Promise.resolve({
            data: [],
            hasNextPage: () => false,
            getNextPage: () => Promise.resolve({ data: [], hasNextPage: () => false }),
          }),
      },
      experiments: {
        list: () =>
          Promise.resolve({
            data: [],
            hasNextPage: () => false,
            getNextPage: () => Promise.resolve({ data: [], hasNextPage: () => false }),
          }),
      },
    },
  };
}

export function cleanThenMkdir(dir) {
  try {
    rmdirSync(dir);
  } catch (err) {
    log.error(err);
  }
  mkdirp.sync(dir);
}

export function createDir(repoDir, files) {
  Object.keys(files).forEach((type) => {
    const configDir = path.resolve(repoDir, type);
    cleanThenMkdir(configDir);
    Object.entries(files[type]).forEach(([name, content]) => {
      const filePath = path.join(configDir, name);
      fs.writeFileSync(filePath, content);
    });
  });
}

export function createDirWithNestedDir(repoDir, files) {
  Object.keys(files).forEach((type) => {
    const typeDir = path.resolve(repoDir, type);
    cleanThenMkdir(typeDir);

    Object.entries(files[type]).forEach(([subtype, content]) => {
      const subtypeDir = path.join(typeDir, subtype);

      if (typeof content === 'string') {
        fs.writeFileSync(subtypeDir, content);
      } else if (typeof content === 'object') {
        cleanThenMkdir(subtypeDir);
        Object.entries(content).forEach(([fileName, fileContent]) => {
          const filePath = path.join(subtypeDir, fileName);
          if (typeof fileContent !== 'string') {
            throw new TypeError(
              `Expected content to be a string, but received ${typeof fileContent}`
            );
          }
          fs.writeFileSync(filePath, fileContent);
        });
      } else {
        throw new TypeError(
          `Expected content to be a string or object, but received ${typeof content}`
        );
      }
    });
  });
}

// 403 the Management API returns when a write carries an EA field (e.g. oidc_support) the tenant doesn't have enabled
export function notEnabledError(message = 'oidc_support is not available for this tenant.') {
  return Object.assign(new Error('Forbidden'), {
    statusCode: 403,
    body: { errorCode: 'feature_not_enabled', message },
  });
}

export async function withCapturedWarnings(fn) {
  const warnings = [];
  const originalWarn = log.warn;
  log.warn = (message) => warnings.push(message);
  try {
    await fn();
  } finally {
    log.warn = originalWarn;
  }
  return warnings;
}
