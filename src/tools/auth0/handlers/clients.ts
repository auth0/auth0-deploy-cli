import { Management } from 'auth0';
import { has, isEqual, omit, pick } from 'lodash';
import { Assets, Auth0APIClient, CalculatedChanges } from '../../../types';
import { ConfigFunction } from '../../../configFactory';
import { paginate } from '../client';
import DefaultAPIHandler from './default';
import { calculateChanges } from '../../calculateChanges';
import { getConnectionProfile } from './connectionProfiles';
import { getUserAttributeProfiles } from './userAttributeProfiles';
import log from '../../../logger';
import {
  isDeleteAllowed,
  shouldExcludeThirdPartyClients,
  writeSkippingUnavailableFields,
} from '../../utils';
import ValidationError from '../../validationError';
import {
  assertWorkloadFederationAvailable,
  resolveWorkloadFederationIssuers,
} from '../workloadIdentityIssuersApi';

const multiResourceRefreshTokenPoliciesSchema = {
  type: ['array', 'null'],
  description:
    'A collection of policies governing multi-resource refresh token exchange (MRRT), defining how refresh tokens can be used across different resource servers',
  items: {
    type: 'object',
    properties: {
      audience: {
        type: 'string',
      },
      scope: {
        type: 'array',
        items: {
          type: 'string',
        },
        uniqueItems: true,
      },
    },
    required: ['audience', 'scope'],
  },
};

const myOrganizationConfigurationSchema = {
  type: ['object', 'null'],
  description: 'Configuration related to the My Organization API for the client.',
  properties: {
    connection_profile_id: {
      type: 'string',
      description: 'The name of the connection profile to use for this application',
    },
    user_attribute_profile_id: {
      type: 'string',
      description: 'The name of the user attribute profile to use for this application',
    },
    allowed_strategies: {
      type: 'array',
      description: 'The allowed connection strategies for the My Organization configuration',
      items: {
        type: 'string',
        enum: Object.values(Management.ClientMyOrganizationConfigurationAllowedStrategiesEnum),
      },
      uniqueItems: true,
    },
    connection_deletion_behavior: {
      type: 'string',
      enum: Object.values(Management.ClientMyOrganizationDeletionBehaviorEnum),
      description: 'The deletion behavior for My Organization connections created by this client',
    },
    third_party_client_access: {
      type: 'object',
      description:
        'Controls whether third-party clients can access the organization via the My Organization API.',
      properties: {
        default_value: {
          type: 'string',
          enum: Object.values(
            Management.ClientMyOrganizationConfigurationThirdPartyClientAccessDefaultValueEnum
          ),
          description: 'The default third-party client access value.',
        },
        allowed_values: {
          type: 'array',
          items: {
            type: 'string',
            enum: Object.values(
              Management.ClientMyOrganizationConfigurationThirdPartyClientAccessAllowedValuesEnum
            ),
          },
          uniqueItems: true,
          description: 'The allowed third-party client access values.',
        },
      },
      required: ['default_value', 'allowed_values'],
    },
    invitation_landing_client_id: {
      type: 'string',
      description:
        'The client ID of the invitation landing client for the My Organization configuration',
    },
    enforce_permission_ceiling: {
      type: 'boolean',
      description:
        'When true, limits the permissions that organization admins can assign to members to only those held by the admin themselves. Early Access, requires this feature to be enabled on the tenant.',
    },
    enforce_self_assignment_restriction: {
      type: 'boolean',
      description:
        'When true, prevents organization admins from assigning permissions to themselves. Early Access, requires this feature to be enabled on the tenant.',
    },
  },
  required: ['allowed_strategies', 'connection_deletion_behavior'],
};

const tokenVaultPrivilegedAccessSchema = {
  type: ['object', 'null'],
  description:
    'Settings for Token Vault Privileged Access, hardening a privileged client by restricting the caller IPs, connections, and scopes it may use at runtime. Early Access, requires this feature to be enabled on the tenant. Export-only: this object is exported for visibility but is not deployed by the Deploy CLI (it is stripped from create/update payloads because the required credentials are tenant-specific ids). Manage it directly on the tenant.',
  properties: {
    ip_allowlist: {
      type: 'array',
      description:
        'IPv4/IPv6 addresses or CIDR ranges permitted to call token exchange on behalf of this privileged client. When the EA flag is on, this is required (non-empty) on create if token_vault_privileged_access is being set.',
      items: {
        type: 'string',
      },
    },
    grants: {
      type: 'array',
      description:
        'Connection/scope pin objects restricting which federated connections and OAuth scopes the privileged client may use at runtime. Maximum 5 connections; maximum 20 scopes in total across all connections.',
      items: {
        type: 'object',
        properties: {
          connection: {
            type: 'string',
            description:
              'The connection name (e.g. google-oauth2). Validated at runtime; the connection need not exist at configuration time.',
          },
          scopes: {
            type: 'array',
            description: 'The OAuth scopes permitted for that connection.',
            items: {
              type: 'string',
            },
          },
        },
        required: ['connection', 'scopes'],
      },
    },
  },
};

// Shared with client profiles. Mirrors the API shape rules for is_allowed, allow_all_scopes and allowed_scopes.
export const oidcSupportSchema = {
  type: 'object',
  properties: {
    is_allowed: { type: 'boolean' },
    allow_all_scopes: { type: 'boolean' },
    allowed_scopes: {
      type: 'array',
      items: { type: 'string', enum: ['profile', 'email', 'address', 'phone'] },
    },
  },
  required: ['is_allowed'],
  if: { properties: { is_allowed: { const: false } } },
  then: { properties: { allow_all_scopes: false, allowed_scopes: false } },
  else: {
    not: {
      anyOf: [
        {
          required: ['allow_all_scopes', 'allowed_scopes'],
          properties: { allow_all_scopes: { const: true } },
        },
        {
          required: ['allow_all_scopes'],
          properties: { allow_all_scopes: { const: false } },
          not: { required: ['allowed_scopes'] },
        },
      ],
    },
  },
};

// The API returns a class default when nothing is stored; omit it so an import does not pin it as explicit.
export const omitDefaultOidcSupport = (client: Client): Client => {
  if (!client.oidc_support) return client;
  const strictThirdParty =
    client.is_first_party === false && client.third_party_security_mode === 'strict';
  const classDefault = strictThirdParty
    ? { is_allowed: false }
    : { is_allowed: true, allow_all_scopes: true };
  return isEqual(client.oidc_support, classDefault)
    ? (omit(client, 'oidc_support') as Client)
    : client;
};

export const schema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      name: { type: 'string', minLength: 1, pattern: '[^<>]+' },
      external_client_id: {
        type: 'string',
        description:
          'Alternative identifier for the client. For CIMD clients, this is the HTTPS URL to the OAuth 2.0 Client ID Metadata Document. Client name should match the client_name value in the metadata document.',
      },
      external_metadata_type: {
        type: 'string',
        description: 'Type of external client registration metadata.',
      },
      external_metadata_created_by: {
        type: 'string',
        description:
          'Indicates who created the external metadata client: admin for Management API, client for dynamic registration.',
      },
      external_metadata_status: {
        type: 'string',
        description:
          'Read-only. Whether the metadata document of a CIMD client is resolvable (available or unavailable). Never sent to the API.',
      },
      jwks_uri: {
        type: 'string',
        description: 'JSON Web Key Set endpoint associated with the client.',
      },
      mobile: {
        type: 'object',
        properties: {
          android: {
            type: 'object',
            properties: {
              app_package_name: { type: 'string' },
              sha256_cert_fingerprints: {
                type: 'array',
                items: { type: 'string' },
              },
            },
          },
          ios: {
            type: 'object',
            properties: {
              team_id: { type: 'string' },
              app_bundle_identifier: { type: 'string' },
            },
          },
        },
      },
      native_social_login: {
        type: 'object',
        properties: {
          apple: {
            type: 'object',
            properties: {
              enabled: { type: 'boolean' },
            },
          },
          facebook: {
            type: 'object',
            properties: {
              enabled: { type: 'boolean' },
            },
          },
          google: {
            type: 'object',
            properties: {
              enabled: { type: 'boolean' },
            },
          },
        },
      },
      refresh_token: {
        type: ['object', 'null'],
        description: 'Refresh token configuration',
        properties: {
          policies: multiResourceRefreshTokenPoliciesSchema,
        },
      },
      token_quota: {
        type: ['object', 'null'],
        properties: {
          client_credentials: {
            type: 'object',
            properties: {
              enforce: {
                type: 'boolean',
                default: true,
              },
              per_day: {
                type: 'integer',
                minimum: 1,
              },
              per_hour: {
                type: 'integer',
                minimum: 1,
              },
            },
            additionalProperties: false,
            minProperties: 1,
          },
        },
        required: ['client_credentials'],
      },
      session_transfer: {
        type: 'object',
        properties: {
          can_create_session_transfer_token: {
            type: 'boolean',
            description:
              "Indicates whether an app can issue a Session Transfer Token through Token Exchange. If set to 'false', the app will not be able to issue a Session Transfer Token. Usually configured in the native application.",
            default: false,
          },
          enforce_cascade_revocation: {
            type: 'boolean',
            description:
              'Indicates whether revoking the parent Refresh Token that initiated a Native to Web flow and was used to issue a Session Transfer Token should trigger a cascade revocation affecting its dependent child entities. Usually configured in the native application.',
            default: true,
          },
          allowed_authentication_methods: {
            type: ['array', 'null'],
            description:
              'Indicates whether an app can create a session from a Session Transfer Token received via indicated methods. Can include `cookie` and/or `query`. Usually configured in the web application.',
            items: {
              type: 'string',
              enum: ['cookie', 'query'],
            },
          },
          enforce_device_binding: {
            type: 'string',
            description:
              "Indicates whether device binding security should be enforced for the app. If set to 'ip', the app will enforce device binding by IP, meaning that consumption of Session Transfer Token must be done from the same IP of the issuer. Likewise, if set to 'asn', device binding is enforced by ASN, meaning consumption of Session Transfer Token must be done from the same ASN as the issuer. If set to 'null', device binding is not enforced. Usually configured in the web application.",
            enum: ['ip', 'asn', 'none'],
            default: 'ip',
          },
          allow_refresh_token: {
            type: 'boolean',
            description:
              'Indicates whether Refresh Tokens are allowed to be issued when authenticating with a Session Transfer Token. Usually configured in the web application.',
            default: false,
          },
          enforce_online_refresh_tokens: {
            type: 'boolean',
            description:
              "Indicates whether Refresh Tokens created during a native-to-web session are tied to that session's lifetime. This determines if such refresh tokens should be automatically revoked when their corresponding sessions are. Usually configured in the web application.",
            default: true,
          },
          delegation: {
            type: 'object',
            description:
              'Settings for impersonation via session transfer. Required to accept Session Transfer Tokens that contain an Actor.',
            properties: {
              allow_delegated_access: {
                type: 'boolean',
                description:
                  'Allows clients to access an impersonated session via SSO by accepting STTs that contain an Actor.',
              },
              enforce_device_binding: {
                type: 'string',
                description:
                  "Enforces device binding for impersonation sessions. Defaults to 'ip' when omitted.",
                enum: ['ip', 'asn'],
              },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: true,
      },
      identity_assertion_authorization_grant: {
        type: 'object',
        description:
          'Settings for Cross App Access (ID-JAG) token exchange. Early Access. Enables the client to request identity assertion authorization grants.',
        properties: {
          active: {
            type: 'boolean',
            description:
              'Indicates whether the client can request an identity assertion authorization grant (ID-JAG) via token exchange.',
          },
        },
        required: ['active'],
        additionalProperties: false,
      },
      anonymous_sessions: {
        type: 'object',
        description: 'Configuration for anonymous sessions for this client.',
        properties: {
          active: {
            type: 'boolean',
            description: 'Whether anonymous sessions are enabled for this client.',
          },
        },
        required: ['active'],
        additionalProperties: false,
      },
      app_type: {
        type: 'string',
        description: 'The type of application this client represents',
      },
      b2b_integration_configuration: {
        type: ['object', 'null'],
        description:
          'B2B integration configuration. Early Access. Requires this feature to be enabled on the tenant.',
        properties: {
          integration_type: {
            type: 'string',
            enum: ['custom_auth_server', 'third_party', 'application'],
            description: 'The type of integration used to connect to this B2B integration client.',
          },
          sso_profiles: {
            type: 'array',
            description:
              'List of SSO profile IDs linked to this B2B integration client. Maximum 1 entry.',
            items: { type: 'string' },
          },
        },
        additionalProperties: false,
      },
      resource_server_identifier: {
        type: 'string',
        description:
          'The identifier of a resource server in your tenant. This property links a client to a resource server indicating that the client IS that resource server. Can only be set when app_type=resource_server.',
      },
      organization_usage: {
        type: 'string',
        enum: ['deny', 'allow', 'require'],
      },
      organization_require_behavior: {
        type: 'string',
        enum: ['no_prompt', 'pre_login_prompt', 'post_login_prompt'],
      },
      organization_discovery_methods: {
        type: ['array', 'null'],
        items: {
          type: 'string',
          enum: ['email', 'organization_name'],
        },
      },
      my_organization_configuration: myOrganizationConfigurationSchema,
      async_approval_notification_channels: {
        type: ['array', 'null'],
        description:
          'An ordered array of notification channels enabled for CIBA (Client-Initiated Backchannel Authentication) requests. Channels are evaluated in the order specified.',
        items: {
          type: 'string',
          enum: ['guardian-push', 'email', 'my-account'],
        },
      },
      skip_non_verifiable_callback_uri_confirmation_prompt: {
        type: ['boolean', 'null'],
        description: 'Whether to skip the confirmation prompt for non-verifiable callback URIs',
      },
      express_configuration: {
        type: ['object', 'null'],
        description:
          'Application specific configuration for use with the OIN Express Configuration feature',
        properties: {
          initiate_login_uri_template: {
            type: 'string',
            description:
              'The URI users should bookmark to log in to this application. Variable substitution is permitted for the following properties: organization_name, organization_id, and connection_name.',
          },
          user_attribute_profile_id: {
            type: 'string',
            description: 'The ID of the user attribute profile to use for this application',
          },
          connection_profile_id: {
            type: 'string',
            description: 'The ID of the connection profile to use for this application',
          },
          enable_client: {
            type: 'boolean',
            description:
              'When true, all connections made via express configuration will be enabled for this application',
          },
          enable_organization: {
            type: 'boolean',
            description:
              'When true, all connections made via express configuration will have the associated organization enabled',
          },
          linked_clients: {
            type: 'array',
            description:
              'List of client IDs that are linked to this express configuration (e.g. web or mobile clients)',
            items: {
              type: 'object',
              properties: {
                client_id: {
                  type: 'string',
                  description: 'The ID of the linked client',
                },
              },
              required: ['client_id'],
            },
          },
          okta_oin_client_id: {
            type: 'string',
            description:
              'This is the unique identifier for the Okta OIN Express Configuration Client, which Okta will use for this application',
          },
          admin_login_domain: {
            type: 'string',
            description:
              'This is the domain that admins are expected to log in via for authenticating for express configuration. It can be either the canonical domain or a registered custom domain',
          },
          oin_submission_id: {
            type: 'string',
            description: 'The identifier of the published application in the OKTA OIN',
          },
          okta_oin_listing_url: {
            type: 'string',
            description:
              "URL of the application's listing in the Okta Integration Network (OIN) catalog, used to redirect customers into OIN Express Configuration. Must be an https URL on an okta.com domain with no query string or fragment",
          },
        },
        required: [
          'initiate_login_uri_template',
          'user_attribute_profile_id',
          'connection_profile_id',
          'enable_client',
          'enable_organization',
          'okta_oin_client_id',
          'admin_login_domain',
        ],
      },
      token_exchange: {
        type: ['object', 'null'],
        description: 'Token exchange configuration for the client',
        properties: {
          allow_any_profile_of_type: {
            type: 'array',
            description: 'List of enabled token exchange profile types for this client',
            items: {
              type: 'string',
              enum: ['custom_authentication', 'on_behalf_of_token_exchange'],
            },
          },
        },
      },
      token_vault_privileged_access: tokenVaultPrivilegedAccessSchema,
      third_party_security_mode: {
        type: 'string',
        enum: ['strict', 'permissive'],
        description:
          'Indicates the security mode for a Third Party Client, to apply new security semantics and improvements.',
      },
      oidc_support: oidcSupportSchema,
      google_account_linking: {
        type: ['object', 'null'],
        description:
          'Configuration for Google streamlined account linking. Early Access, requires this feature to be enabled on the tenant. null clears the configuration on update.',
        properties: {
          allow_streamlined_linking: {
            type: 'boolean',
            description: 'Enables the Google streamlined account linking flow for this client.',
          },
        },
        minProperties: 1,
        additionalProperties: false,
      },
      redirection_policy: {
        type: 'string',
        enum: ['allow_always', 'open_redirect_protection'],
        description:
          'Determines how OAuth2/OIDC errors are handled when a non-recoverable error happens.',
      },
      oidc_logout: {
        type: ['object', 'null'],
        description: 'Configuration for OIDC backchannel logout',
        properties: {
          backchannel_logout_urls: {
            type: 'array',
            description:
              'Comma-separated list of URLs that are valid to call back from Auth0 for OIDC backchannel logout. Currently only one URL is allowed.',
            items: {
              type: 'string',
            },
          },
          backchannel_logout_initiators: {
            type: 'object',
            description: 'Configuration for OIDC backchannel logout initiators',
            properties: {
              mode: {
                type: 'string',
                schemaName: 'ClientOIDCBackchannelLogoutInitiatorsModeEnum',
                enum: ['custom', 'all'],
                description:
                  'The `mode` property determines the configuration method for enabling initiators. `custom` enables only the initiators listed in the selected_initiators array, `all` enables all current and future initiators.',
              },
              selected_initiators: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: [
                    'rp-logout',
                    'idp-logout',
                    'password-changed',
                    'session-expired',
                    'session-revoked',
                    'account-deleted',
                    'email-identifier-changed',
                    'mfa-phone-unenrolled',
                    'account-deactivated',
                  ],
                  description:
                    'The `selected_initiators` property contains the list of initiators to be enabled for the given application.',
                },
              },
            },
          },
          backchannel_logout_session_metadata: {
            type: ['object', 'null'],
            description:
              'Controls whether session metadata is included in the logout token. Default value is null.',
            properties: {
              include: {
                type: 'boolean',
                description:
                  'The `include` property determines whether session metadata is included in the logout token.',
              },
            },
          },
        },
      },
      fedcm_login: {
        type: ['object', 'null'],
        description: 'Configuration for FedCM (Federated Credential Management) login',
        properties: {
          google: {
            type: 'object',
            properties: {
              is_enabled: { type: 'boolean' },
            },
            required: ['is_enabled'],
          },
        },
        required: ['google'],
      },
    },
    required: ['name'],
  },
};

export type Client = Management.Client;

// Retries a client write without each EA field the tenant doesn't have enabled
const writeSkippingUnavailableClientFields = <P extends object, T>(
  payload: P,
  label: string,
  write: (payload: P) => Promise<T>
): Promise<T> =>
  writeSkippingUnavailableFields(payload, ['oidc_support', 'google_account_linking'], label, write);

// Dynamic CIMD clients register themselves during the authorization flow; they are not
// managed by the Deploy CLI.
export const isDynamicCimdClient = (client: Client): boolean =>
  client.external_metadata_type === 'cimd' && client.external_metadata_created_by === 'client';

// A dynamic CIMD client's name comes from an external metadata document, so it can collide
// with a managed client's name. Exclude them from name-based client lookups.
export const excludeDynamicCimdClients = (clients: Client[]): Client[] =>
  clients.filter((client) => !isDynamicCimdClient(client));

/*
 * Keeps the clients the CLI manages, for validation, import and dry run. Filters out:
 * - The client used to access Auth0 Management API
 * - Clients in the exclusion list
 * - Third-party clients when AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS is enabled
 */
export const managedClientFilter = (
  config: ConfigFunction,
  assets: Assets
): ((list: Client[]) => Client[]) => {
  const excludedClients = (assets.exclude && assets.exclude.clients) || [];
  const currentClient = config('AUTH0_CLIENT_ID') || '';
  const excludeThirdParty = shouldExcludeThirdPartyClients(config);

  return (list) =>
    list.filter(
      (item) =>
        item.client_id !== currentClient &&
        item.name &&
        !excludedClients.includes(item.name) &&
        (!excludeThirdParty || item.is_first_party)
    );
};

// The tenant client a configured client is applied to, matched like calcChanges: client_id, then name
export const findClientByIdOrName = <T extends Client>(list: T[], client: Client): T | undefined =>
  list.find((c) => client.client_id && c.client_id === client.client_id) ||
  list.find((c) => c.name === client.name);

type ClientSanitizerChain = {
  sanitizeOidcLogout(): ClientSanitizerChain;
  sanitizeCrossOriginAuth(warn?: boolean): ClientSanitizerChain;
  get(): Client[];
};

const createClientSanitizer = (clients: Client[]): ClientSanitizerChain => {
  let sanitized = clients;

  return {
    sanitizeCrossOriginAuth(warn = true) {
      const deprecatedClients: string[] = [];

      sanitized = sanitized.map((client) => {
        let updated: Client = { ...client };

        if (has(updated, 'cross_origin_auth')) {
          const clientName = client.name || client.client_id || 'unknown client';
          deprecatedClients.push(clientName);

          if (!has(updated, 'cross_origin_authentication')) {
            updated.cross_origin_authentication = updated.cross_origin_auth;
          }

          updated = omit(updated, 'cross_origin_auth') as Client;
        }

        return updated;
      });

      if (warn && deprecatedClients.length > 0) {
        log.warn(
          "The 'cross_origin_auth' parameter is deprecated. Use 'cross_origin_authentication' going forward."
        );
      }

      return this;
    },

    sanitizeOidcLogout() {
      const deprecatedClients: string[] = [];

      sanitized = sanitized.map((client) => {
        let updated: Client = { ...client };

        if (has(updated, 'oidc_backchannel_logout')) {
          const clientName = client.name || client.client_id || 'unknown client';
          deprecatedClients.push(clientName);

          if (!has(updated, 'oidc_logout')) {
            updated.oidc_logout = updated.oidc_backchannel_logout;
          }

          updated = omit(updated, 'oidc_backchannel_logout') as Client;
        }

        return updated;
      });

      if (deprecatedClients.length > 0) {
        log.warn(
          "The 'oidc_backchannel_logout' parameter is deprecated in clients and scheduled for removal in future releases.\n" +
            `Use 'oidc_logout' going forward. Clients using the deprecated setting: [${deprecatedClients.join(
              ', '
            )}]`
        );
      }

      return this;
    },

    get: () => {
      return sanitized;
    },
  };
};

/**
 * On export, remove `credentials` from `token_vault_privileged_access`.
 *
 * Auth0 returns these as tenant-specific credential references (`{ id }`) — never
 * names or key material — so they are not portable across tenants and must never be
 * written to disk. `ip_allowlist` and `grants` are kept for visibility. Mutates and
 * returns the same client.
 */
const stripTokenVaultCredentialsOnExport = (client: Client): Client => {
  const tvpa = (client as { token_vault_privileged_access?: { credentials?: unknown } })
    .token_vault_privileged_access;

  if (tvpa && 'credentials' in tvpa) {
    delete tvpa.credentials;
  }

  return client;
};

/**
 * On write (create/update), remove the entire `token_vault_privileged_access` object.
 *
 * The Management API requires `credentials` whenever `token_vault_privileged_access`
 * is present in the payload, but those credentials are tenant-specific ids that the
 * Deploy CLI intentionally never persists (see stripTokenVaultCredentialsOnExport).
 * Sending the object without `credentials` fails validation ("Missing required
 * property: credentials"); sending it with exported ids would re-send stale ids on a
 * cross-tenant deploy. The Deploy CLI therefore does not manage this field — it is
 * export-only. Manage `token_vault_privileged_access` directly on the tenant.
 * Mutates and returns the same client.
 */
const stripTokenVaultPrivilegedAccessOnWrite = (client: Client): Client => {
  if ('token_vault_privileged_access' in client) {
    delete (client as { token_vault_privileged_access?: unknown }).token_vault_privileged_access;
  }

  return client;
};

export default class ClientHandler extends DefaultAPIHandler {
  existing: Client[];

  existingDynamicCimd: Client[];

  constructor(config: DefaultAPIHandler) {
    super({
      ...config,
      type: 'clients',
      id: 'client_id',
      identifiers: ['client_id', 'name'],
      objectFields: ['client_metadata'],
      // agent_id is stripped from payloads, so it is never a change
      ignoreDryRunFields: ['agent_id'],
      stripCreateFields: [
        // Read-only timestamps an export carries; Workload Federation clients reject them on create
        'created_at',
        'updated_at',
        'external_metadata_type',
        'external_metadata_created_by',
        'external_metadata_status',
        'jwks_uri',
        // Agent links are managed by the agents handler
        'agent_id',
      ],
      stripUpdateFields: [
        // Fields not allowed during updates
        'callback_url_template',
        'signing_keys',
        'global',
        'tenant',
        'jwt_configuration.secret_encoded',
        'resource_server_identifier',
        'external_metadata_type',
        'external_metadata_created_by',
        'external_metadata_status',
        'jwks_uri',
        // third_party_security_mode is immutable after creation; PATCH returns 400
        'third_party_security_mode',
        // API-generated timestamps; PATCH returns 400 if present
        'created_at',
        'updated_at',
        // Agent links are managed by the agents handler
        'agent_id',
      ],
      functions: {
        create: (client: Client) => this.createClient(client),
        update: (clientId: string, client: Client) => this.updateClient(clientId, client),
      },
    });
  }

  objString(item): string {
    return super.objString({ name: item.name, client_id: item.client_id });
  }

  // Config clients the Deploy CLI can manage. Requires getType() to have run so
  // existingDynamicCimd is populated.
  private getManagedConfigClients(clients: Client[]): Client[] {
    // Dynamic CIMD clients are registered by the client itself during the authorization
    // flow, so they cannot be created or managed from config (register returns 409).
    const dynamicCimdClients = clients.filter((c: Client) => isDynamicCimdClient(c));
    if (dynamicCimdClients.length > 0) {
      log.warn(
        `Skipping dynamically registered CIMD clients (external_metadata_created_by: client), ` +
          `which are not managed by the Deploy CLI: ${dynamicCimdClients
            .map((c: Client) => c.name || c.external_client_id)
            .join(', ')}. These can be removed from the config.`
      );
    }
    const managedClients = excludeDynamicCimdClients(clients);

    // A CIMD client whose external_client_id is already registered dynamically on the tenant
    // cannot also be registered manually (register returns 409).
    const dynamicExternalIds = new Set(
      (this.existingDynamicCimd || []).map((c: Client) => c.external_client_id)
    );
    const conflictingCimdClients = managedClients.filter(
      (c: Client) => this.isCimdClient(c) && dynamicExternalIds.has(c.external_client_id)
    );
    if (conflictingCimdClients.length > 0) {
      log.warn(
        `Skipping CIMD clients whose external_client_id is already registered as a dynamic ` +
          `CIMD client on the tenant: ${conflictingCimdClients
            .map((c: Client) => c.name || c.external_client_id)
            .join(', ')}. Delete the dynamic client in Auth0 to manage it from config.`
      );
    }

    return managedClients.filter((c: Client) => !conflictingCimdClients.includes(c));
  }

  async dryRunChanges(assets: Assets): Promise<CalculatedChanges> {
    const clients = assets[this.type];

    if (!clients) {
      return { del: [], create: [], conflicts: [], update: [] };
    }

    await this.getType();
    const changes = await super.dryRunChanges({
      ...assets,
      clients: this.getManagedConfigClients(clients),
    });

    const filterClients = managedClientFilter(this.config, assets);
    return {
      del: filterClients(changes.del as Client[]),
      update: filterClients(changes.update as Client[]),
      create: filterClients(changes.create as Client[]),
      conflicts: filterClients(changes.conflicts as Client[]),
    };
  }

  async validate(assets: Assets): Promise<void> {
    await super.validate(assets);

    const { clients } = assets;
    if (!clients) return;

    // Checked here so a failure leaves the tenant untouched: the issuers handler runs before this
    // one, and excluded clients are never written, so they must not fail the import
    const managedClients = managedClientFilter(this.config, assets)(clients);
    await assertWorkloadFederationAvailable(this.client, managedClients);
    await this.assertWorkloadFederationNotAddedToExisting(managedClients);
  }

  async calcChanges(assets: Assets): Promise<CalculatedChanges> {
    const clients = assets[this.type];

    if (!clients) {
      return { del: [], create: [], conflicts: [], update: [] };
    }

    const existing = await this.getType();
    const allowDelete = isDeleteAllowed(this.config);

    const managedClients = this.getManagedConfigClients(clients);
    const cimdClients = managedClients.filter((c: Client) => this.isCimdClient(c));
    const existingCimd = (existing || []).filter((c: Client) => this.isCimdClient(c));

    const regularClients = managedClients.filter((c: Client) => !this.isCimdClient(c));
    const existingRegular = (existing || []).filter((c: Client) => !this.isCimdClient(c));

    const regularChanges = calculateChanges({
      handler: this,
      assets: regularClients,
      existing: existingRegular,
      identifiers: ['client_id', 'name'],
      allowDelete,
    });

    // CIMD clients:
    // If external_client_id changes (and no client_id match), old client is deleted
    // and new registration is created with the new external_client_id.
    const cimdChanges = calculateChanges({
      handler: this,
      assets: cimdClients,
      existing: existingCimd,
      identifiers: ['client_id', 'external_client_id'],
      allowDelete,
    });

    return {
      del: [...regularChanges.del, ...cimdChanges.del],
      update: [...regularChanges.update, ...cimdChanges.update],
      create: [...regularChanges.create, ...cimdChanges.create],
      conflicts: [...regularChanges.conflicts, ...cimdChanges.conflicts],
    };
  }

  async processChanges(assets: Assets): Promise<void> {
    const { clients } = assets;

    // Do nothing if not set
    if (!clients) return;

    // agent_id is a tenant-specific id and is stripped from payloads; agent links are managed
    // by the agents handler. Warn so a configured agent_id isn't silently ignored.
    const clientsWithAgentId = clients
      .filter((client) => client.agent_id !== undefined)
      .map((client) => `"${client.name}"`);
    if (clientsWithAgentId.length > 0) {
      log.warn(
        `Ignoring agent_id on client(s) ${clientsWithAgentId.join(
          ', '
        )}. Link clients to agents with the clients list of each agent instead.`
      );
    }

    // Excluded clients are never written, so they must not fail the import
    const filterClients = managedClientFilter(this.config, assets);
    await resolveWorkloadFederationIssuers(this.client, filterClients(clients), {
      requireMatch: true,
    });
    assets.clients = await this.sanitizeMapClientReferences(this.client, clients);

    const { del, update, create, conflicts } = await this.calcChanges(assets);

    // Sanitize client fields
    const sanitizeClientFields = (list: Client[]): Client[] => {
      const sanitizedClients = createClientSanitizer(list)
        .sanitizeCrossOriginAuth()
        .sanitizeOidcLogout()
        .get();

      return sanitizedClients.map((item: Client) => {
        if (item.app_type === 'resource_server') {
          if ('oidc_backchannel_logout' in item) {
            delete item.oidc_backchannel_logout;
          }
          if ('oidc_logout' in item) {
            delete item.oidc_logout;
          }
          if ('refresh_token' in item) {
            delete item.refresh_token;
          }
        }

        // Strip client_authentication_methods — the clientAuthCredentials handler (order 70)
        // owns this field, except workload_federation, which is sent with the client (below).
        // Auth0 rejects credential objects with name/credential_type in PATCH.
        // Strip token_endpoint_auth_method only when client_authentication_methods is present in config:
        // Auth0 rejects it in PATCH while a client has active credentials. For these clients the
        // clientAuthCredentials handler (order 70) owns token_endpoint_auth_method too.
        // For clients without client_authentication_methods, credentials were already cleared by
        // clientAuthCredentialsPre (order 40), so token_endpoint_auth_method passes through safely.
        if (item.client_authentication_methods) {
          delete item.token_endpoint_auth_method;
        }
        // workload_federation has no credentials and can only be set when the client is created,
        // so it is sent with the client instead. The API rejects empty or null rules; omitting
        // them is what clears them.
        const workloadFederation = item.client_authentication_methods?.workload_federation;
        delete item.client_authentication_methods;
        if (workloadFederation) {
          const { rules, ...withoutRules } = workloadFederation;
          item.client_authentication_methods = {
            workload_federation: rules?.length ? workloadFederation : withoutRules,
          };
        }

        // token_vault_privileged_access requires tenant-specific credential ids that
        // the Deploy CLI never persists. Strip the whole object on write so we neither
        // re-send stale ids nor fail validation for the missing credentials property.
        stripTokenVaultPrivilegedAccessOnWrite(item);

        return item;
      });
    };

    const changes = {
      del: sanitizeClientFields(filterClients(del as Client[])),
      update: sanitizeClientFields(filterClients(update as Client[])),
      create: sanitizeClientFields(filterClients(create as Client[])),
      conflicts: sanitizeClientFields(filterClients(conflicts as Client[])),
    };

    await super.processChanges(assets, {
      ...changes,
    });
  }

  async getType() {
    if (this.existing) return this.existing;

    const clients = await paginate<Client>(this.client.clients.list, {
      paginate: true,
      is_global: false,
      ...(shouldExcludeThirdPartyClients(this.config) && { is_first_party: true }),
    });

    // Dynamic CIMD clients are registered at runtime by the client itself, not by config.
    // Never export, update or delete them.
    this.existingDynamicCimd = clients.filter(isDynamicCimdClient);
    const managedClients = excludeDynamicCimdClients(clients);

    const sanitized = createClientSanitizer(managedClients)
      .sanitizeCrossOriginAuth(false)
      .get()
      // token_vault_privileged_access.credentials are returned as tenant-specific
      // ids — strip them so they are never exported to disk.
      .map(stripTokenVaultCredentialsOnExport)
      // external_metadata_status is read-only runtime state, not configuration.
      // agent_id is a tenant-specific id; agent links are managed by the agents handler.
      .map((client) => omit(client, ['external_metadata_status', 'agent_id']) as Client);

    // Enrich credential stubs with name and credential_type for export.
    // Auth0 does not return pem on read — it is never exported.
    await Promise.all(
      sanitized.map(async (client) => {
        if (!client.client_authentication_methods) return;
        try {
          const creds = await this.client.clients.credentials.list(client.client_id as string);
          const credMap = new Map((creds as any[]).map((c) => [c.id, c]));
          Object.values(client.client_authentication_methods).forEach((method: any) => {
            if (method?.credentials) {
              method.credentials = method.credentials
                .map((stub: any) => {
                  const full = credMap.get(stub.id);
                  if (!full?.name) return null;
                  return { name: full.name, credential_type: full.credential_type };
                })
                .filter(Boolean);
            }
          });
        } catch (_) {
          // leave stubs as-is if the credentials API call fails
        }
      })
    );

    this.existing = sanitized;
    return this.existing;
  }

  private isCimdClient(client: Client): boolean {
    return !!client.external_client_id;
  }

  private async createClient(
    client: Client
  ): Promise<Management.RegisterCimdClientResponseContent | Client> {
    if (!this.isCimdClient(client)) {
      // null clears the field on update; create rejects it
      const createPayload =
        client.google_account_linking === null ? omit(client, 'google_account_linking') : client;
      return writeSkippingUnavailableClientFields(
        createPayload,
        `client "${client.name}"`,
        (payload) => this.client.clients.create(payload as Management.CreateClientRequestContent)
      );
    }

    const externalClientId = client.external_client_id!;

    const registration = await this.client.clients.registerCimdClient({
      external_client_id: externalClientId,
    });

    return registration;
  }

  private getCIMDEditableFields(client: Client): Management.UpdateClientRequestContent {
    // Only a subset of fields are editable for CIMD clients.
    return pick(client, [
      'description',
      'app_type',
      'allowed_origins',
      'web_origins',
      'grant_types',
      'oidc_conformant',
      'organization_discovery_methods',
      'client_metadata',
      'default_organization',
      'require_proof_of_possession',
      'token_quota',
      'skip_non_verifiable_callback_uri_confirmation_prompt',
      'jwt_configuration',
      'refresh_token',
      'oidc_support',
      'google_account_linking',
      'redirection_policy',
    ]) as Management.UpdateClientRequestContent;
  }

  private async updateClient(clientId: string, client: Client): Promise<Client> {
    // For non-CIMD clients
    if (!this.isCimdClient(client)) {
      const payload = { ...client } as Management.UpdateClientRequestContent & {
        b2b_integration_configuration?: unknown;
      };

      // b2b_integration_configuration: PATCH only allowed if client already has the object.
      // Sending it to a client that lacks it returns 400 invalid_body.
      // null clears the object — but only for clients that already have it; stripping
      // null for a client without the field is a safe no-op.
      if ('b2b_integration_configuration' in payload) {
        const existing = (this.existing || []).find(
          (c) => c.client_id === (client.client_id || clientId)
        );
        if (!existing?.b2b_integration_configuration) {
          if (payload.b2b_integration_configuration !== null) {
            log.warn(
              `b2b_integration_configuration cannot be added to an existing client via PATCH ` +
                `(client: ${client.name || clientId}). Skipping field. ` +
                `Re-create the client to set this field.`
            );
          }
          delete payload.b2b_integration_configuration;
        }
      }

      return writeSkippingUnavailableClientFields(
        payload,
        `client "${client.name || clientId}"`,
        (body) => this.client.clients.update(clientId, body)
      );
    }

    const updatePayload = this.getCIMDEditableFields(client);
    const registrationClientId = client.client_id || clientId;

    if (registrationClientId && Object.keys(updatePayload).length > 0) {
      return writeSkippingUnavailableClientFields(
        updatePayload,
        `client "${client.name || registrationClientId}"`,
        (body) => this.client.clients.update(registrationClientId, body)
      );
    }

    return client;
  }

  // The API only accepts workload_federation when a client is created and rejects it on an existing
  // client with a different authentication method, so fail before anything is written.
  private async assertWorkloadFederationNotAddedToExisting(clients: Client[]): Promise<void> {
    const withWorkloadFederation = clients.filter(
      (client) => client.client_authentication_methods?.workload_federation
    );
    if (withWorkloadFederation.length === 0) return;

    const existing = (await this.getType()) || [];
    const names = withWorkloadFederation
      .filter((client) => {
        const match = findClientByIdOrName(existing, client);
        return match && !match.client_authentication_methods?.workload_federation;
      })
      .map((client) => `"${client.name}"`);

    if (names.length > 0) {
      throw new ValidationError(
        `Cannot set client_authentication_methods.workload_federation on existing client(s) ${names.join(
          ', '
        )}. Workload Federation can only be set when a client is created, and the authentication method of a client cannot be changed afterwards.`
      );
    }
  }

  // convert names back to IDs for client reference-based configuration
  async sanitizeMapClientReferences(
    auth0Client: Auth0APIClient,
    clientList: Client[]
  ): Promise<Client[]> {
    const hasExpressConfiguration = clientList.some((client) => client.express_configuration);
    const hasMyOrganizationConfiguration = clientList.some(
      (client) => client.my_organization_configuration
    );

    if (!hasExpressConfiguration && !hasMyOrganizationConfiguration) {
      return clientList;
    }

    const clientData = await this.getType();
    const connectionProfiles = await getConnectionProfile(auth0Client);
    const userAttributeProfiles = await getUserAttributeProfiles(auth0Client);

    return clientList.map((client) => {
      if (client.express_configuration) {
        const userAttributeProfileName = client.express_configuration.user_attribute_profile_id;
        if (userAttributeProfileName) {
          const userAttributeProfile = userAttributeProfiles?.find(
            (uap) => uap.name === userAttributeProfileName
          );
          if (userAttributeProfile?.id) {
            client.express_configuration.user_attribute_profile_id = userAttributeProfile.id;
          }
        }

        const connectionProfileName = client.express_configuration.connection_profile_id;
        if (connectionProfileName) {
          const connectionProfile = connectionProfiles?.find(
            (cp) => cp.name === connectionProfileName
          );
          if (connectionProfile?.id) {
            client.express_configuration.connection_profile_id = connectionProfile.id;
          }
        }

        const oktaOinClientName = client.express_configuration.okta_oin_client_id;
        if (oktaOinClientName) {
          const oktaOinClient = clientData?.find((c) => c.name === oktaOinClientName);
          if (oktaOinClient?.client_id) {
            client.express_configuration.okta_oin_client_id = oktaOinClient.client_id;
          }
        }
      }

      if (!client.my_organization_configuration) {
        return client;
      }

      const myOrganizationUserAttributeProfileName =
        client.my_organization_configuration.user_attribute_profile_id;
      if (myOrganizationUserAttributeProfileName) {
        const userAttributeProfile = userAttributeProfiles?.find(
          (uap) => uap.name === myOrganizationUserAttributeProfileName
        );
        if (userAttributeProfile?.id) {
          client.my_organization_configuration.user_attribute_profile_id = userAttributeProfile.id;
        }
      }

      const myOrganizationConnectionProfileName =
        client.my_organization_configuration.connection_profile_id;
      if (myOrganizationConnectionProfileName) {
        const connectionProfile = connectionProfiles?.find(
          (cp) => cp.name === myOrganizationConnectionProfileName
        );
        if (connectionProfile?.id) {
          client.my_organization_configuration.connection_profile_id = connectionProfile.id;
        }
      }

      const invitationLandingClientName =
        client.my_organization_configuration.invitation_landing_client_id;
      if (invitationLandingClientName) {
        const invitationLandingClient = clientData?.find(
          (c) => c.name === invitationLandingClientName
        );
        if (invitationLandingClient?.client_id) {
          client.my_organization_configuration.invitation_landing_client_id =
            invitationLandingClient.client_id;
        }
      }

      return client;
    });
  }
}
