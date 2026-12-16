import { Management } from 'auth0';
import { Assets, Auth0APIClient } from '../../../types';
import DefaultAPIHandler from './default';
import { paginate } from '../client';
import log from '../../../logger';

const provisioningSchema = {
  type: 'object',
  properties: {
    scim: {
      type: 'object',
      properties: {
        tokens: {
          type: 'object',
          properties: {
            scopes: {
              type: 'array',
              items: {
                type: 'string',
                enum: Object.values(Management.ConnectionProfileProvisioningScimTokenScopeEnum),
              },
              uniqueItems: true,
            },
            // null means no expiry / no maximum
            default_expiry: { type: ['integer', 'null'] },
            max_allowed_expiry: { type: ['integer', 'null'] },
          },
          required: ['scopes'],
        },
      },
      required: ['tokens'],
    },
    google_workspace: {
      type: 'object',
      properties: {
        sync_users: { type: 'boolean' },
      },
      required: ['sync_users'],
    },
  },
};

export const schema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
      },
      organization: {
        type: 'object',
        properties: {
          show_as_button: {
            type: 'string',
            enum: ['none', 'optional', 'required'],
          },
          assign_membership_on_login: {
            type: 'string',
            enum: ['none', 'optional', 'required'],
          },
        },
      },
      connection_name_prefix_template: {
        type: 'string',
      },
      enabled_features: {
        type: 'array',
        items: {
          type: 'string',
          enum: Object.values(Management.EnabledFeaturesEnum),
        },
        uniqueItems: true,
      },
      connection_config: {
        type: ['object', 'null'],
      },
      cross_app_access_resource_app: {
        type: 'object',
        description:
          'Controls whether organization admins may enable Cross App Access (XAA) on their Identity Providers.',
        properties: {
          status: {
            type: 'object',
            properties: {
              default_value: {
                type: 'string',
                enum: Object.values(
                  Management.ConnectionProfileCrossAppAccessResourceAppStatusDefaultValueEnum
                ),
                description: 'The default Cross App Access resource app status.',
              },
              allowed_values: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: Object.values(
                    Management.ConnectionProfileCrossAppAccessResourceAppStatusValueEnum
                  ),
                },
                uniqueItems: true,
                description: 'The allowed Cross App Access resource app status values.',
              },
            },
            // allowed_values is optional per the SDK type (unlike the client's
            // third_party_client_access, which requires both fields).
            required: ['default_value'],
          },
        },
        required: ['status'],
      },
      provisioning: {
        ...provisioningSchema,
        // null on update resets provisioning to the API default
        type: ['object', 'null'],
      },
      domain_aliases_config: {
        type: ['object', 'null'],
        properties: {
          domain_verification: {
            type: 'string',
            enum: Object.values(
              Management.ConnectionProfileDomainAliasesConfigDomainVerificationEnum
            ),
          },
        },
        required: ['domain_verification'],
      },
      strategy_overrides: {
        type: ['object', 'null'],
        properties: {
          pingfederate: {
            type: 'object',
            properties: {
              enabled_features: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: Object.values(Management.EnabledFeaturesEnum),
                },
                uniqueItems: true,
              },
              connection_config: {
                type: 'object',
              },
              provisioning: provisioningSchema,
            },
          },
          ad: {
            type: 'object',
            properties: {
              enabled_features: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: Object.values(Management.EnabledFeaturesEnum),
                },
                uniqueItems: true,
              },
              connection_config: {
                type: 'object',
              },
              provisioning: provisioningSchema,
            },
          },
          adfs: {
            type: 'object',
            properties: {
              enabled_features: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: Object.values(Management.EnabledFeaturesEnum),
                },
                uniqueItems: true,
              },
              connection_config: {
                type: 'object',
              },
              provisioning: provisioningSchema,
            },
          },
          waad: {
            type: 'object',
            properties: {
              enabled_features: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: Object.values(Management.EnabledFeaturesEnum),
                },
                uniqueItems: true,
              },
              connection_config: {
                type: 'object',
              },
              provisioning: provisioningSchema,
            },
          },
          'google-apps': {
            type: 'object',
            properties: {
              enabled_features: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: Object.values(Management.EnabledFeaturesEnum),
                },
                uniqueItems: true,
              },
              connection_config: {
                type: 'object',
              },
              provisioning: provisioningSchema,
            },
          },
          okta: {
            type: 'object',
            properties: {
              enabled_features: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: Object.values(Management.EnabledFeaturesEnum),
                },
                uniqueItems: true,
              },
              connection_config: {
                type: 'object',
              },
              provisioning: provisioningSchema,
            },
          },
          oidc: {
            type: 'object',
            properties: {
              enabled_features: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: Object.values(Management.EnabledFeaturesEnum),
                },
                uniqueItems: true,
              },
              connection_config: {
                type: 'object',
              },
              provisioning: provisioningSchema,
            },
          },
          samlp: {
            type: 'object',
            properties: {
              enabled_features: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: Object.values(Management.EnabledFeaturesEnum),
                },
                uniqueItems: true,
              },
              connection_config: {
                type: 'object',
              },
              provisioning: provisioningSchema,
            },
          },
        },
      },
    },
    required: ['name'],
  },
};

export type ConnectionProfile = Management.ConnectionProfile;

export const getConnectionProfile = async (
  auth0Client: Auth0APIClient
): Promise<ConnectionProfile[]> => {
  try {
    const connectionProfiles = await paginate<ConnectionProfile>(
      auth0Client.connectionProfiles?.list,
      {
        checkpoint: true,
        take: 10,
      }
    );

    return connectionProfiles;
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 501) {
      return [];
    }
    if (err.statusCode === 403) {
      log.debug(
        'Connections Profile is not enabled for this tenant. Please verify `scope` or contact Auth0 support to enable this feature.'
      );
      return [];
    }
    throw err;
  }
};

export default class ConnectionProfilesHandler extends DefaultAPIHandler {
  existing: ConnectionProfile[];

  constructor(config: DefaultAPIHandler) {
    super({
      ...config,
      type: 'connectionProfiles',
      id: 'id',
      identifiers: ['id', 'name'],
    });
  }

  objString(item): string {
    return super.objString({
      name: item.name,
    });
  }

  async getType(): Promise<ConnectionProfile[]> {
    if (this.existing) return this.existing;

    this.existing = await getConnectionProfile(this.client);
    return this.existing;
  }

  async processChanges(assets: Assets): Promise<void> {
    const { connectionProfiles } = assets;

    // Do nothing if not set
    if (!connectionProfiles) return;

    const { del, update, create, conflicts } = await this.calcChanges(assets);

    const changes = {
      del: del,
      update: update,
      create: create,
      conflicts: conflicts,
    };

    // Process using the default implementation
    await super.processChanges(assets, {
      ...changes,
    });
  }
}
