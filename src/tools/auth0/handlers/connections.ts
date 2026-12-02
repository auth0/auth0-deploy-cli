import dotProp from 'dot-prop';
import { chunk, cloneDeep, keyBy } from 'lodash';
import { Management, ManagementError } from 'auth0';
import DefaultAPIHandler, { order } from './default';
import {
  filterExcluded,
  convertClientNameToId,
  getEnabledClients,
  sleep,
  filterIncluded,
  collectUnresolvedPlaceholders,
  placeholderKeywordName,
} from '../../utils';
import { CalculatedChanges, Asset, Assets, Auth0APIClient } from '../../../types';
import { ConfigFunction } from '../../../configFactory';
import { paginate } from '../client';
import ScimHandler from './scimHandler';
import log from '../../../logger';
import ValidationError from '../../validationError';
import { Client, excludeDynamicCimdClients } from './clients';

const connectionOptionsSchema = {
  type: 'object',
  additionalProperties: true,
  properties: {
    api_enable_groups: {
      type: 'boolean',
    },
    assertion_decryption_settings: {
      type: 'object',
      nullable: true,
      properties: {
        algorithm_profile: { type: 'string' },
        algorithm_exceptions: { type: 'array', items: { type: 'string' } },
      },
      required: ['algorithm_profile'],
    },
    dpop_signing_alg: {
      type: 'string',
      enum: ['ES256', 'ES384', 'ES512', 'Ed25519'],
    },
    token_endpoint_auth_signing_alg: {
      type: 'string',
      enum: Object.values(Management.ConnectionTokenEndpointAuthSigningAlgEnum),
    },
    id_token_signed_response_algs: {
      type: 'array',
      items: {
        type: 'string',
        enum: Object.values(Management.ConnectionIdTokenSignedResponseAlgEnum),
      },
    },
    token_endpoint_jwtca_aud_format: {
      type: 'string',
      enum: Object.values(Management.ConnectionTokenEndpointJwtcaAudFormatEnumOidc),
    },
  },
};

// Option fields that are only valid for the listed strategies.
const strategyRestrictedConnectionOptionFields = [
  {
    fields: ['id_token_signed_response_algs', 'id_token_session_expiry_supported'],
    strategies: ['oidc', 'okta'],
    label: '"oidc" and "okta"',
  },
  {
    fields: ['token_endpoint_auth_signing_alg', 'token_endpoint_jwtca_aud_format'],
    strategies: ['oidc', 'okta', 'samlp'],
    label: '"oidc", "okta" and "samlp"',
  },
];

export const schema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      strategy: { type: 'string' },
      options: connectionOptionsSchema,
      enabled_clients: { type: 'array', items: { type: 'string' } },
      realms: { type: 'array', items: { type: 'string' } },
      metadata: { type: 'object' },
      scim_configuration: {
        type: 'object',
        properties: {
          connection_name: { type: 'string' },
          mapping: {
            type: 'array',
            items: {
              type: 'object',
              properties: { scim: { type: 'string' }, auth0: { type: 'string' } },
            },
          },
          user_id_attribute: { type: 'string' },
        },
        required: ['mapping', 'user_id_attribute'],
      },
      authentication: {
        type: 'object',
        properties: {
          active: { type: 'boolean' },
        },
        required: ['active'],
        additionalProperties: false,
      },
      connected_accounts: {
        type: 'object',
        properties: {
          active: { type: 'boolean' },
        },
        required: ['active'],
        additionalProperties: false,
      },
      cross_app_access_requesting_app: {
        type: 'object',
        properties: {
          active: { type: 'boolean' },
        },
        required: ['active'],
        additionalProperties: false,
      },
      cross_app_access_resource_app: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['enabled', 'disabled'] },
        },
        required: ['status'],
        additionalProperties: false,
      },
      directory_provisioning_configuration: {
        type: 'object',
        properties: {
          mapping: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                auth0: { type: 'string', description: 'The field location in the Auth0 schema' },
                idp: { type: 'string', description: 'The field location in the IDP schema' },
              },
            },
          },
          synchronize_automatically: {
            type: 'boolean',
            description: 'The field whether periodic automatic synchronization is enabled',
          },
          synchronize_groups: {
            type: 'string',
            enum: Object.values(Management.SynchronizeGroupsEnum),
          },
          synchronized_groups: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                email: { type: 'string' },
                direct_members_count: { type: 'number' },
              },
              required: ['id'],
            },
          },
        },
      },
    },
    required: ['name', 'strategy'],
  },
};

type DirectoryProvisioningConfig = Management.DirectoryProvisioning;

export type Connection = Management.ConnectionForList & {
  enabled_clients?: string[];
  directory_provisioning_configuration?: Pick<
    DirectoryProvisioningConfig,
    'mapping' | 'synchronize_automatically' | 'synchronize_groups'
  > & {
    synchronized_groups?: Management.SynchronizedGroupPayload[];
  };
};

// addExcludedConnectionPropertiesToChanges superimposes excluded properties on the `options` object. The Auth0 API
// will overwrite the options property when updating connections, so it is necessary to add excluded properties back in to prevent those excluded properties from being deleted.
// This use case is common because organizations may not want to expose sensitive connection details, but want to preserve them in the tenant.
// exported only for unit testing purposes
export const addExcludedConnectionPropertiesToChanges = ({
  proposedChanges,
  existingConnections,
  config,
}: {
  proposedChanges: CalculatedChanges;
  existingConnections: Asset[];
  config: ConfigFunction;
}) => {
  if (proposedChanges.update.length === 0) return proposedChanges;

  // @ts-ignore because this expects a parameter to be passed
  const excludedFields = config()?.EXCLUDED_PROPS?.connections || [];
  if (excludedFields.length === 0) return proposedChanges;

  const existingConnectionsMap = keyBy(existingConnections, 'id');
  const excludedOptions = excludedFields.filter(
    // Only include fields that pertain to options
    (excludedField) => excludedField.startsWith('options')
  );

  const newProposedUpdates = proposedChanges.update.map((proposedConnection) => {
    const currConnection = existingConnectionsMap[proposedConnection.id];
    const currentExcludedPropertyValues = excludedOptions.reduce(
      (agg, excludedField) => {
        if (!dotProp.has(currConnection, excludedField)) return agg;

        const currentExcludedFieldValue = dotProp.get(currConnection, excludedField);

        dotProp.set(agg, excludedField, currentExcludedFieldValue);
        return agg;
      },
      {
        options: {},
      }
    );

    return {
      ...proposedConnection,
      options: {
        ...proposedConnection.options,
        ...currentExcludedPropertyValues.options,
      },
    };
  });

  return {
    ...proposedChanges,
    update: newProposedUpdates,
  };
};

// Matched by id first so a renamed connection (config exported with ids) is still found, then by name and strategy.
const findStoredConnection = (connection: Asset, existingConnections: Asset[] | null) =>
  (connection.id && existingConnections?.find((c) => c.id === connection.id)) ||
  existingConnections?.find(
    (c) => c.name === connection.name && c.strategy === connection.strategy
  );

// Unresolved options placeholders are stripped before the update, and options is replaced whole, so the stored
// value would be wiped. Reuse the stored value instead.
// exported only for unit testing purposes
export const restoreUnresolvedOptions = (
  connection: Asset,
  existingConnections: Asset[] | null,
  warned: Set<string>
): Pick<Asset, 'options'> | {} => {
  const unresolved = collectUnresolvedPlaceholders(connection.options ?? null);
  if (unresolved.length === 0) return {};

  const storedOptions = findStoredConnection(connection, existingConnections)?.options;
  if (!storedOptions) return {};

  const restorable = unresolved.filter(({ path }) => dotProp.get(storedOptions, path) != null);
  if (restorable.length === 0) return {};

  const options = cloneDeep(connection.options);
  restorable.forEach(({ path, value }) => {
    dotProp.set(options, path, dotProp.get(storedOptions, path));

    const warnKey = `${connection.strategy}/${connection.name}/${path}`;
    if (warned.has(warnKey)) return;
    warned.add(warnKey);
    log.warn(
      `Reusing the stored options.${path} for connection "${connection.name}" because ${value} is unresolved. ` +
        `To set a new value, define ${placeholderKeywordName(
          value
        )} in AUTH0_KEYWORD_REPLACE_MAPPINGS.`
    );
  });

  return { options };
};

// options is replaced whole on update, so a local config without assertion_decryption_settings would wipe the live value.
// An explicit null (an empty YAML key) also keeps the live value.
// exported only for unit testing purposes
export const preserveAssertionDecryptionSettings = (
  connection: Asset,
  existingConnections: Asset[] | null
): Pick<Asset, 'options'> | {} => {
  if (!connection.options || connection.options.assertion_decryption_settings != null) return {};

  const stored = findStoredConnection(connection, existingConnections)?.options
    ?.assertion_decryption_settings;
  if (stored == null) return {};

  return { options: { ...connection.options, assertion_decryption_settings: cloneDeep(stored) } };
};

/**
 * Retrieves all enabled client IDs for a specific Auth0 connection.
 * @param auth0Client - The Auth0 API client instance used to make requests
 * @param connectionId - The unique identifier of the connection to fetch enabled clients for
 * @returns A promise that resolves to an array of client IDs, or null if connectionId is empty or an error occurs
 */
export const getConnectionEnabledClients = async (
  auth0Client: Auth0APIClient,
  connectionId: string
): Promise<string[] | null> => {
  if (!connectionId) return null;

  try {
    log.debug(`Getting enabled clients for connection ${connectionId}`);

    const enabledClients: Management.ConnectionEnabledClient[] = [];
    let page = await auth0Client.connections.clients.get(connectionId, { take: 100 });

    enabledClients.push(...(page.data || []));

    while (page.hasNextPage && page.hasNextPage()) {
      page = await page.getNextPage();
      enabledClients.push(...(page.data || []));
    }

    return enabledClients.filter((client) => !!client?.client_id).map((client) => client.client_id);
  } catch (error) {
    log.warn(
      `Unable to retrieve enabled clients for connection ${connectionId}: ${error?.message}`
    );
    return null;
  }
};

/**
 * Updates the enabled clients for a specific Auth0 connection.
 *
 * @param auth0Client - The Auth0 API client instance used to make the connection update request
 * @param typeName - The type name of the connection (used for error logging purposes)
 * @param connectionId - The unique identifier of the connection to update
 * @param enabledClientIds - Array of client IDs that should be enabled for this connection
 * @returns Promise that resolves to true if the update was successful, false otherwise
 *
 */
export const updateConnectionEnabledClients = async (
  auth0Client: Auth0APIClient,
  typeName: string,
  connectionId: string,
  enabledClientIds: string[],
  existingConnections: Asset[] | Asset | null
): Promise<boolean> => {
  if (!connectionId || !Array.isArray(enabledClientIds) || !enabledClientIds.length) return false;

  let existingEnabledClients: string[] = [];
  if (Array.isArray(existingConnections)) {
    const existingConnection = existingConnections.find((con) => con.id === connectionId);

    existingEnabledClients = existingConnection?.enabled_clients ?? [];
  }

  // Determine which clients to enable vs. disable by comparing the incoming `enabledClientIds` with the `existingEnabledClients`.
  const enabledClientIdSet = new Set(enabledClientIds);
  const existingClientIdSet = new Set(existingEnabledClients);

  // If both sets are identical, skip the update entirely.
  if (
    enabledClientIdSet.size === existingClientIdSet.size &&
    [...enabledClientIdSet].every((id) => existingClientIdSet.has(id))
  ) {
    log.debug(`Enabled clients for ${typeName}: ${connectionId} are unchanged, skipping update`);
    return true;
  }

  const clientsToEnable = enabledClientIds;
  // Any client that exists on the tenant but not in the provided `enabledClientIds` should be disabled.
  const clientsToDisable = existingEnabledClients.filter(
    (clientId: string) => !enabledClientIdSet.has(clientId)
  );

  const enabledClientUpdatePayloads: Management.UpdateEnabledClientConnectionsRequestContentItem[] =
    [
      ...clientsToEnable.map((clientId) => ({
        client_id: clientId,
        status: true,
      })),
      ...clientsToDisable.map((clientId) => ({
        client_id: clientId,
        status: false,
      })),
    ];

  const payloadChunks = chunk(enabledClientUpdatePayloads, 50);

  try {
    await Promise.all(
      payloadChunks.map((payload) => auth0Client.connections.clients.update(connectionId, payload))
    );
    log.debug(`Updated enabled clients for ${typeName}: ${connectionId}`);
    return true;
  } catch (error) {
    log.error(`Unable to update enabled clients for ${typeName}: ${connectionId}:`, error);
    return false;
  }
};

/**
 * This function processes enabled clients for create, update, and conflict operations.
 * Note: This function mutates the `create` array by adding IDs to the connection objects after creation.
 *
 * @param auth0Client - The Auth0 API client instance used to make API calls
 * @param typeName - The type of connection being processed (e.g., 'database', 'connection')
 * @param changes - Object containing arrays of connections to create, update, and resolve conflicts for
 * @param delayMs - Optional delay in milliseconds before fetching new connections (default: 2500ms)
 *
 * @returns A Promise that resolves when all enabled client updates are complete
 */
export const processConnectionEnabledClients = async (
  auth0Client: Auth0APIClient,
  typeName: string,
  existingConnections: Asset[] | null,
  changes: CalculatedChanges,
  delayMs: number = 2500 // Default delay is 2.5 seconds
) => {
  const { create, update, conflicts } = changes;

  let createWithId: Asset[] = [];
  if (create.length) {
    await sleep(delayMs); // Wait for the configured duration before fetching new connections

    createWithId = await Promise.all(
      create.map(async (conn) => {
        let newConnections;

        if (typeName === 'database') {
          const { data: connections } = await auth0Client.connections.list({
            name: conn.name,
            take: 1,
            strategy: [Management.ConnectionStrategyEnum.Auth0],
            include_fields: true,
          });
          newConnections = connections;
        } else {
          const { data: connections } = await auth0Client.connections.list({
            name: conn.name,
            take: 1,
            include_fields: true,
          });
          newConnections = connections;
        }

        if (newConnections && newConnections.length) {
          conn.id = newConnections[0]?.id;
        } else {
          log.warn(
            `Unable to find ID for newly created ${typeName} '${conn.name}' when updating enabled clients`
          );
        }
        return conn;
      })
    );
  }

  // Process enabled clients for each change type
  // Delete is handled by the `processChanges` method, removed connection completely
  await Promise.all([
    ...createWithId.map((conn) =>
      updateConnectionEnabledClients(
        auth0Client,
        typeName,
        conn.id,
        conn.enabled_clients,
        existingConnections
      )
    ),
    ...update.map((conn) =>
      updateConnectionEnabledClients(
        auth0Client,
        typeName,
        conn.id,
        conn.enabled_clients,
        existingConnections
      )
    ),
    ...conflicts.map((conn) =>
      updateConnectionEnabledClients(
        auth0Client,
        typeName,
        conn.id,
        conn.enabled_clients,
        existingConnections
      )
    ),
  ]);
};

export default class ConnectionsHandler extends DefaultAPIHandler {
  existing: Connection[] | null;

  scimHandler: ScimHandler;

  // On import, limits getType()'s enabled_clients enrichment to connections in
  // the local config, skipping an API call per remote-only connection on large
  // tenants. Null on export, where every connection is enriched.
  private enabledClientsEnrichmentFilter: Set<string> | null = null;

  // Options fields already warned about by restoreUnresolvedOptions, so a preview + apply run warns once.
  private warnedRestoredOptions = new Set<string>();

  constructor(config: DefaultAPIHandler) {
    super({
      ...config,
      type: 'connections',
      stripUpdateFields: ['strategy', 'name'],
      functions: {
        // When `connections` is updated, it can result in `update`,`create` or `delete` action on SCIM.
        // Because, `scim_configuration` is inside `connections`.
        update: async (connectionId: string, bodyParams) =>
          this.scimHandler.updateOverride(connectionId, bodyParams),

        // When a new `connection` is created. We can perform only `create` option on SCIM.
        // When a connection is `deleted`. `scim_configuration` is also deleted along with it; no action on SCIM is required.
        create: async (bodyParams) => this.scimHandler.createOverride(bodyParams),
      },
    });

    // @ts-ignore
    this.scimHandler = new ScimHandler(this.config, this.client.connections, this.client.pool);
  }

  objString(connection): string {
    return super.objString({ name: connection.name, id: connection.id });
  }

  getFormattedOptions(connection, clients) {
    try {
      const { idpinitiated } = connection.options;
      return {
        options: {
          ...connection.options,
          idpinitiated: {
            ...idpinitiated,
            ...(idpinitiated.client_id && {
              client_id: convertClientNameToId(idpinitiated.client_id, clients),
            }),
          },
        },
      };
    } catch (e) {
      return {};
    }
  }

  async validate(assets: Assets): Promise<void> {
    const { connections } = assets;

    if (!connections) {
      await super.validate(assets);
      return;
    }

    connections.forEach((connection) => {
      if (!connection?.options) return;

      const strategy = connection?.strategy ?? 'unknown';

      const errors: string[] = [];
      for (const { fields, strategies, label } of strategyRestrictedConnectionOptionFields) {
        if (strategies.includes(strategy)) continue;

        const unsupportedFields = fields.filter((field) => field in connection.options);
        if (unsupportedFields.length === 0) continue;

        errors.push(
          `Connection "${connection.name}": option(s) ${unsupportedFields
            .map((field) => `"${field}"`)
            .join(', ')} are only supported for strategies ${label}. Found strategy "${strategy}".`
        );
      }

      if (errors.length > 0) throw new ValidationError(errors.join(' '));
    });

    await super.validate(assets);
  }

  /**
   * Retrieves all directory provisioning configurations for all connections.
   * @returns A promise that resolves to the configurations object, or null if not configured/supported
   */
  async getConnectionDirectoryProvisionings(): Promise<DirectoryProvisioningConfig[] | null> {
    let directoryProvisioningConfigs: DirectoryProvisioningConfig[];

    try {
      directoryProvisioningConfigs = await paginate<DirectoryProvisioningConfig>(
        this.client.connections.directoryProvisioning.list,
        {
          checkpoint: true,
        }
      );

      return directoryProvisioningConfigs;
    } catch (error) {
      const errLog = `Unable to fetch directory provisioning for connections. `;
      if (error instanceof ManagementError) {
        const bodyMessage = (error.body as any)?.message;
        log.warn(errLog + bodyMessage);
      } else {
        log.error(errLog, error?.message);
      }
      return null;
    }
  }

  /**
   * Creates directory provisioning configuration for a connection.
   */
  private async createConnectionDirectoryProvisioning(
    connectionId: string,
    payload: Management.CreateDirectoryProvisioningRequestContent
  ): Promise<void> {
    if (!connectionId) {
      throw new Error('Connection ID is required to create directory provisioning configuration.');
    }
    const createPayload: Management.CreateDirectoryProvisioningRequestContent = {
      mapping: payload.mapping,
      synchronize_automatically: payload.synchronize_automatically,
      ...(payload.synchronize_groups && { synchronize_groups: payload.synchronize_groups }),
    };
    await this.client.connections.directoryProvisioning.create(connectionId, createPayload);
    log.debug(`Created directory provisioning for connection '${connectionId}'`);
  }

  /**
   * Updates directory provisioning configuration for a connection.
   */
  private async updateConnectionDirectoryProvisioning(
    connectionId: string,
    payload: Management.UpdateDirectoryProvisioningRequestContent
  ): Promise<void> {
    if (!connectionId) {
      throw new Error('Connection ID is required to update directory provisioning configuration.');
    }

    const updatePayload: Management.UpdateDirectoryProvisioningRequestContent = {
      mapping: payload.mapping,
      synchronize_automatically: payload.synchronize_automatically,
      ...(payload.synchronize_groups && { synchronize_groups: payload.synchronize_groups }),
    };

    await this.client.connections.directoryProvisioning.update(connectionId, updatePayload);
    log.debug(`Updated directory provisioning for connection '${connectionId}'`);
  }

  /**
   * Deletes directory provisioning configuration for a connection.
   */
  private async deleteConnectionDirectoryProvisioning(connectionId: string): Promise<void> {
    if (!connectionId) {
      throw new Error('Connection ID is required to delete directory provisioning configuration.');
    }
    await this.client.connections.directoryProvisioning.delete(connectionId);
    log.debug(`Deleted directory provisioning for connection '${connectionId}'`);
  }

  /**
   * Retrieves all synchronized groups for a connection using checkpoint pagination.
   */
  async getConnectionSynchronizedGroups(
    connectionId: string
  ): Promise<Management.SynchronizedGroupPayload[] | null> {
    try {
      const groups: Management.SynchronizedGroupPayload[] = [];
      let page = await this.client.connections.directoryProvisioning.listSynchronizedGroups(
        connectionId,
        {}
      );
      for (const g of page.data ?? []) {
        groups.push({
          id: g.id,
          ...(g.name !== undefined && { name: g.name }),
          ...(g.email !== undefined && { email: g.email }),
          ...(g.direct_members_count !== undefined && {
            direct_members_count: g.direct_members_count,
          }),
        });
      }
      while (page.hasNextPage?.()) {
        page = await page.getNextPage();
        for (const g of page.data ?? []) {
          groups.push({
            id: g.id,
            ...(g.name !== undefined && { name: g.name }),
            ...(g.email !== undefined && { email: g.email }),
            ...(g.direct_members_count !== undefined && {
              direct_members_count: g.direct_members_count,
            }),
          });
        }
      }
      return groups;
    } catch (error) {
      const errLog = `Unable to fetch synchronized groups for connection '${connectionId}'. `;
      const statusCode = (error as any)?.statusCode;
      if (statusCode != null && [403, 404, 501].includes(statusCode)) {
        const bodyMessage =
          error instanceof ManagementError ? (error.body as any)?.message : error.message;
        log.warn(errLog + bodyMessage);
        return null;
      }
      throw error;
    }
  }

  /**
   * Replaces the synchronized groups for a connection (PUT replace-all semantics).
   */
  private async updateConnectionSynchronizedGroups(
    connectionId: string,
    groups: Management.SynchronizedGroupPayload[]
  ): Promise<void> {
    await this.client.connections.directoryProvisioning.set(connectionId, { groups });
    log.debug(`Updated synchronized groups for connection '${connectionId}'`);
  }

  /**
   * This function processes directory provisioning for create, update, and conflict operations.
   * Directory provisioning is only supported for google-apps strategy connections.
   *
   * @param changes - Object containing arrays of connections to create, update, and resolve conflicts for
   */
  async processConnectionDirectoryProvisioning(changes: CalculatedChanges): Promise<void> {
    const { create, update, conflicts } = changes;

    // Build a map of existing connections by ID for quick lookup
    const existingConnectionsMap = keyBy(this.existing || [], 'id');

    // Filter to only google-apps connections
    const googleAppsWithDirProvFilter = (conn: Asset) => conn.strategy === 'google-apps';

    const connectionsToProcess = [
      ...update.filter(googleAppsWithDirProvFilter),
      ...create.filter(googleAppsWithDirProvFilter),
      ...conflicts.filter(googleAppsWithDirProvFilter),
    ];

    if (connectionsToProcess.length === 0) {
      return;
    }

    const directoryConnectionsToUpdate: Connection[] = [];
    const directoryConnectionsToCreate: Connection[] = [];
    const directoryConnectionsToDelete: Connection[] = [];

    for (const conn of connectionsToProcess) {
      if (!conn.id) continue;

      const existingConn = existingConnectionsMap[conn.id];
      const existingConfig = existingConn?.directory_provisioning_configuration;
      const proposedConfig = conn.directory_provisioning_configuration;

      if (existingConfig && proposedConfig) {
        directoryConnectionsToUpdate.push(conn);
      } else if (!existingConfig && proposedConfig) {
        directoryConnectionsToCreate.push(conn);
      } else if (existingConfig && !proposedConfig) {
        directoryConnectionsToDelete.push(conn);
      }
    }

    // Process updates first
    await this.client.pool
      .addEachTask({
        data: directoryConnectionsToUpdate || [],
        generator: (conn) =>
          this.updateConnectionDirectoryProvisioning(
            conn.id!,
            conn.directory_provisioning_configuration!
          ).catch((err) => {
            throw new Error(
              `Failed to update directory provisioning for connection '${conn.id}':\n${err}`
            );
          }),
      })
      .promise();

    // Process creates
    await this.client.pool
      .addEachTask({
        data: directoryConnectionsToCreate || [],
        generator: (conn) =>
          this.createConnectionDirectoryProvisioning(
            conn.id!,
            conn.directory_provisioning_configuration!
          ).catch((err) => {
            throw new Error(
              `Failed to create directory provisioning for connection '${conn.id}':\n${err}`
            );
          }),
      })
      .promise();

    // Process deletes
    if (
      this.config('AUTH0_ALLOW_DELETE') === 'true' ||
      this.config('AUTH0_ALLOW_DELETE') === true
    ) {
      await this.client.pool
        .addEachTask({
          data: directoryConnectionsToDelete || [],
          generator: (conn) =>
            this.deleteConnectionDirectoryProvisioning(conn.id!).catch((err) => {
              throw new Error(
                `Failed to delete directory provisioning for connection '${conn.id}':\n${err}`
              );
            }),
        })
        .promise();
    } else if (directoryConnectionsToDelete.length) {
      log.warn(
        `Detected directory provisioning configs to delete. Deletes are disabled (set 'AUTH0_ALLOW_DELETE' to true to allow).\n${directoryConnectionsToDelete
          .map((i) => this.objString(i))
          .join('\n')}`
      );
    }

    // Process synchronized groups for connections where synchronize_groups === 'selected'
    const connectionsToSyncGroups = [
      ...directoryConnectionsToCreate,
      ...directoryConnectionsToUpdate,
    ].filter(
      (conn) =>
        conn.directory_provisioning_configuration?.synchronize_groups === 'selected' &&
        conn.directory_provisioning_configuration?.synchronized_groups !== undefined
    );

    await this.client.pool
      .addEachTask({
        data: connectionsToSyncGroups,
        generator: (conn) =>
          this.updateConnectionSynchronizedGroups(
            conn.id!,
            conn.directory_provisioning_configuration!.synchronized_groups!
          ).catch((err) => {
            throw new Error(
              `Failed to update synchronized groups for connection '${conn.id}':\n${err}`
            );
          }),
      })
      .promise();
  }

  // Scopes getType()'s enabled_clients enrichment to the local config's
  // connection names. Called on import; export leaves it unset (enrich all).
  private setEnabledClientsEnrichmentFilter(connections: Asset[]): void {
    this.enabledClientsEnrichmentFilter = new Set(
      connections
        .map((connection) => connection.name)
        .filter((name): name is string => typeof name === 'string')
    );
  }

  async getType(): Promise<Asset[] | null> {
    if (this.existing) return this.existing;

    // Consume the import filter and reset it so it can't leak into a later call.
    const enrichmentFilter = this.enabledClientsEnrichmentFilter;
    this.enabledClientsEnrichmentFilter = null;

    const [connections, directoryProvisioningConfigs] = await Promise.all([
      paginate<Connection>(this.client.connections.list, {
        checkpoint: true,
      }),
      this.getConnectionDirectoryProvisionings(),
    ]);
    // Filter out database connections as we have separate handler for it
    const filteredConnections = connections.filter((c) => c.strategy !== 'auth0');

    // If options option is empty for all connection, log the missing options scope.
    const isOptionExists = filteredConnections.every(
      (c) => c.options && Object.keys(c.options).length > 0
    );
    if (!isOptionExists) {
      log.warn(
        `Insufficient scope the read:connections_options scope is required to get ${this.type} options.`
      );
    }

    this.existing = filteredConnections;
    if (this.existing === null) return [];

    // Import: enrich only local-config connections. Export (null): enrich all.
    const shouldEnrich = (con: Connection): boolean =>
      enrichmentFilter === null || (con.name != null && enrichmentFilter.has(con.name));

    const connectionTasks = filteredConnections
      .map((con, index) => ({ con, index }))
      .filter(({ con }) => shouldEnrich(con));

    const connectionsWithEnabledClients = await this.client.pool
      .addEachTask({
        data: connectionTasks,
        generator: async ({ con, index }) => {
          if (!con?.id) {
            return { index, connection: con as Connection };
          }

          const enabledClients = await getConnectionEnabledClients(this.client, con.id);

          let connection: Connection = { ...con };

          if (enabledClients?.length) {
            connection.enabled_clients = enabledClients;
          }

          if (connection.strategy === 'google-apps' && directoryProvisioningConfigs) {
            const dirProvConfig = directoryProvisioningConfigs.find(
              (configCon) => configCon.connection_id === con.id
            );

            if (dirProvConfig) {
              connection.directory_provisioning_configuration = {
                mapping: dirProvConfig.mapping,
                synchronize_automatically: dirProvConfig.synchronize_automatically,
                ...(dirProvConfig.synchronize_groups && {
                  synchronize_groups: dirProvConfig.synchronize_groups,
                }),
              };

              if (dirProvConfig.synchronize_groups === 'selected') {
                const syncedGroups = await this.getConnectionSynchronizedGroups(con.id);
                if (syncedGroups?.length) {
                  connection.directory_provisioning_configuration.synchronized_groups =
                    syncedGroups;
                }
              }
            }
          }

          return { index, connection };
        },
      })
      .promise();

    // Merge enriched connections back by index; skipped ones pass through.
    const enrichedByIndex = new Map(
      connectionsWithEnabledClients.map(({ index, connection }) => [index, connection])
    );
    this.existing = filteredConnections.map((con, index) => enrichedByIndex.get(index) ?? con);

    // Apply `scim_configuration` to all the relevant `SCIM` connections. This method mutates `this.existing`.
    await this.scimHandler.applyScimConfiguration(this.existing);

    return this.existing;
  }

  // Shared by calcChanges and dryRunChanges so the real import and the preview send the same payload.
  private async formatConnections(assets: Assets, connections: Asset[]) {
    // Scope getType() enrichment to the local config (see getType()).
    this.setEnabledClientsEnrichmentFilter(connections);

    // Convert enabled_clients by name to the id
    const clients = await paginate<Client>(this.client.clients.list, {
      paginate: true,
      include_totals: true,
    });

    const existingConnections = await paginate<Connection>(this.client.connections.list, {
      checkpoint: true,
      include_totals: true,
    });

    // Prepare an id map. We'll use this map later to get the `strategy` and SCIM enable status of the connections.
    await this.scimHandler.createIdMap(existingConnections);

    // Dynamic CIMD clients are not managed by deploy-cli, so names must not resolve to them.
    const managedClients = excludeDynamicCimdClients(clients);

    // connections.list omits enabled_clients; getType() enriches them so excluded clients stay enabled.
    const existingWithEnabledClients = (await this.getType()) ?? [];

    const formatted = connections.map((connection) => {
      const enabledClients = getEnabledClients(
        assets,
        connection,
        existingWithEnabledClients,
        managedClients
      );

      const withOptions = {
        ...connection,
        ...this.getFormattedOptions(connection, managedClients),
      };

      const restored = {
        ...withOptions,
        ...restoreUnresolvedOptions(withOptions, existingConnections, this.warnedRestoredOptions),
      };

      return {
        ...restored,
        ...preserveAssertionDecryptionSettings(restored, existingConnections),
        ...(enabledClients !== undefined && { enabled_clients: enabledClients }),
      };
    });

    return { existingConnections, formatted };
  }

  async calcChanges(assets: Assets): Promise<CalculatedChanges> {
    const { connections } = assets;

    // Do nothing if not set
    if (!connections)
      return {
        del: [],
        create: [],
        update: [],
        conflicts: [],
      };

    const { existingConnections, formatted } = await this.formatConnections(assets, connections);

    const proposedChanges = await super.calcChanges({ ...assets, connections: formatted });

    const proposedChangesWithExcludedProperties = addExcludedConnectionPropertiesToChanges({
      proposedChanges,
      existingConnections,
      config: this.config,
    });

    return proposedChangesWithExcludedProperties;
  }

  async dryRunChanges(assets: Assets): Promise<CalculatedChanges> {
    const { connections } = assets;

    if (!connections) {
      return {
        del: [],
        create: [],
        update: [],
        conflicts: [],
      };
    }

    const { existingConnections, formatted } = await this.formatConnections(assets, connections);

    let proposedChanges = await super.dryRunChanges({ ...assets, connections: formatted });

    const includedConnections = (assets.include && assets.include.connections) || [];
    const excludedConnections = (assets.exclude && assets.exclude.connections) || [];
    proposedChanges = filterExcluded(proposedChanges, excludedConnections);
    proposedChanges = filterIncluded(proposedChanges, includedConnections);

    return addExcludedConnectionPropertiesToChanges({
      proposedChanges,
      existingConnections,
      config: this.config,
    });
  }

  // Run after clients are updated so we can convert all the enabled_clients names to id's
  @order('60')
  async processChanges(assets: Assets): Promise<void> {
    const { connections } = assets;

    // Do nothing if not set
    if (!connections) return;

    // If options option is empty for all connection, log the missing options scope.
    const isOptionExists = connections.every((c) => c.options && Object.keys(c.options).length > 0);
    if (!isOptionExists) {
      log.warn(
        `Insufficient scope the update:connections_options scope is required to update ${this.type} options.`
      );
    }

    const includedConnections = (assets.include && assets.include.connections) || [];
    const excludedConnections = (assets.exclude && assets.exclude.connections) || [];

    let changes = await this.calcChanges(assets);

    changes = filterExcluded(changes, excludedConnections);
    changes = filterIncluded(changes, includedConnections);

    await super.processChanges(assets, changes);

    // process enabled clients
    await processConnectionEnabledClients(this.client, this.type, await this.existing, changes);

    // process directory provisioning
    await this.processConnectionDirectoryProvisioning(changes);
  }
}
