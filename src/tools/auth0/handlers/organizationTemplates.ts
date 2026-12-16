import { Management } from 'auth0';
import DefaultAPIHandler, { order } from './default';
import { Asset, Assets, Auth0APIClient } from '../../../types';
import { paginate } from '../client';
import log from '../../../logger';
import ValidationError from '../../validationError';
import { getConnectionProfile } from './connectionProfiles';
import { getUserAttributeProfiles } from './userAttributeProfiles';
import { Client, excludeDynamicCimdClients } from './clients';

export type OrganizationTemplate = Management.OrganizationTemplate;

export const schema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      is_default: { type: 'boolean' },
      organization_deletion_behavior: {
        type: 'string',
        enum: Object.values(Management.OrganizationDeletionBehaviorEnum),
      },
      connection_deletion_behavior: {
        type: 'string',
        enum: Object.values(Management.ConnectionDeletionBehaviorEnum),
      },
      enforce_permission_ceiling: { type: 'boolean' },
      enforce_self_assignment_restriction: { type: 'boolean' },
      // References are exported by name and resolved to IDs on import. null removes them.
      connection_profile_id: { type: ['string', 'null'] },
      user_attribute_profile_id: { type: ['string', 'null'] },
      invitation_landing_client_id: { type: ['string', 'null'] },
      allowed_strategies: {
        type: 'array',
        items: {
          type: 'string',
          enum: Object.values(Management.OrganizationTemplateAllowedStrategyEnum),
        },
        uniqueItems: true,
      },
      admin_roles_assignment: {
        type: 'array',
        items: { type: 'string' },
        uniqueItems: true,
      },
      use_for_organization_discovery: {
        type: ['object', 'null'],
        properties: {
          default_value: { type: 'boolean' },
          allowed_values: {
            type: 'array',
            items: { type: 'boolean' },
            uniqueItems: true,
          },
        },
        required: ['default_value'],
      },
      third_party_client_access: {
        type: 'object',
        properties: {
          // Only block is accepted as the default; allow is accepted in allowed_values
          default_value: {
            type: 'string',
            enum: Object.values(
              Management.OrganizationTemplateThirdPartyClientAccessDefaultValueEnum
            ),
          },
          allowed_values: {
            type: 'array',
            items: {
              type: 'string',
              enum: Object.values(Management.OrganizationTemplateThirdPartyClientAccessEnum),
            },
            uniqueItems: true,
          },
        },
        required: ['default_value', 'allowed_values'],
      },
    },
    required: ['name'],
  },
};

export type TemplateReferences = {
  connectionProfiles: Asset[];
  userAttributeProfiles: Asset[];
  clients: Asset[];
  roles: Asset[];
};

const swapReference = (value: unknown, items: Asset[], from: string, to: string): unknown => {
  if (typeof value !== 'string') return value;
  const found = items.find((item) => item[from] === value);
  return (found && found[to]) || value;
};

/**
 * Swaps the tenant-specific IDs a template references for names (`toName`, on export)
 * or back (`toId`, on import). Values that cannot be resolved are kept as-is so raw IDs
 * and keyword-replaced values keep working.
 */
export const mapTemplateReferences = (
  template: Asset,
  references: TemplateReferences,
  direction: 'toName' | 'toId'
): Asset => {
  const [from, to] = direction === 'toName' ? ['id', 'name'] : ['name', 'id'];
  const [clientFrom, clientTo] =
    direction === 'toName' ? ['client_id', 'name'] : ['name', 'client_id'];
  const mapped = { ...template };

  if (mapped.connection_profile_id) {
    mapped.connection_profile_id = swapReference(
      mapped.connection_profile_id,
      references.connectionProfiles,
      from,
      to
    );
  }
  if (mapped.user_attribute_profile_id) {
    mapped.user_attribute_profile_id = swapReference(
      mapped.user_attribute_profile_id,
      references.userAttributeProfiles,
      from,
      to
    );
  }
  if (mapped.invitation_landing_client_id) {
    mapped.invitation_landing_client_id = swapReference(
      mapped.invitation_landing_client_id,
      references.clients,
      clientFrom,
      clientTo
    );
  }
  if (Array.isArray(mapped.admin_roles_assignment)) {
    mapped.admin_roles_assignment = mapped.admin_roles_assignment.map((roleId) =>
      swapReference(roleId, references.roles, from, to)
    );
  }

  return mapped;
};

const hasReferences = (templates: Asset[]): boolean =>
  templates.some(
    (t) =>
      t.connection_profile_id ||
      t.user_attribute_profile_id ||
      t.invitation_landing_client_id ||
      t.admin_roles_assignment?.length
  );

export const getOrganizationTemplates = async (
  auth0Client: Auth0APIClient
): Promise<OrganizationTemplate[] | null> => {
  try {
    return await paginate<OrganizationTemplate>(auth0Client.organizationTemplates.list, {
      checkpoint: true,
      take: 10,
    });
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 501) {
      return null;
    }
    // Feature off (403, or 400 feature_not_enabled; the SDK puts the code on err.body) or missing scope (403)
    if (err.statusCode === 403 || err?.body?.errorCode === 'feature_not_enabled') {
      log.debug(
        'Organization Templates are not enabled for this tenant or the `read:organization_templates` scope is missing.'
      );
      return null;
    }
    throw err;
  }
};

// IDs of the organizations explicitly assigned to a template
export const getTemplateOrganizationIds = async (
  auth0Client: Auth0APIClient,
  templateId: string
): Promise<string[]> => {
  const ids: string[] = [];
  let page = await auth0Client.organizationTemplates.listOrganizations(templateId, { take: 10 });
  ids.push(...page.data.map((o) => o.id));
  while (page.hasNextPage()) {
    page = await page.getNextPage();
    ids.push(...page.data.map((o) => o.id));
  }
  return ids;
};

export default class OrganizationTemplatesHandler extends DefaultAPIHandler {
  existing: OrganizationTemplate[] | null;

  constructor(config: DefaultAPIHandler) {
    super({
      ...config,
      type: 'organizationTemplates',
      id: 'id',
      identifiers: ['id', 'name'],
      stripCreateFields: ['id', 'created_at', 'updated_at'],
      stripUpdateFields: ['created_at', 'updated_at'],
    });
  }

  objString(item: Asset): string {
    return super.objString({ name: item.name });
  }

  async getReferences(): Promise<TemplateReferences> {
    const [connectionProfiles, userAttributeProfiles, clients, roles] = await Promise.all([
      getConnectionProfile(this.client),
      getUserAttributeProfiles(this.client),
      paginate<Client>(this.client.clients.list, { paginate: true }),
      paginate<Management.Role>(this.client.roles.list, {
        paginate: true,
        include_totals: true,
        type: 'tenant',
      }),
    ]);
    return {
      connectionProfiles,
      userAttributeProfiles,
      clients,
      roles,
    };
  }

  async getType(): Promise<Asset[] | null> {
    if (this.existing) return this.existing;

    const templates = await getOrganizationTemplates(this.client);
    if (!templates) return null;

    // Existing templates are kept with references as names so exports are portable and
    // comparisons against local config (which uses names) line up.
    if (hasReferences(templates)) {
      const references = await this.getReferences();
      // Dynamic CIMD clients are not exported, so keep their raw client_id.
      references.clients = excludeDynamicCimdClients(references.clients as Client[]);
      this.existing = templates.map((t) => mapTemplateReferences(t, references, 'toName'));
    } else {
      this.existing = templates;
    }

    return this.existing;
  }

  async validate(assets: Assets): Promise<void> {
    await super.validate(assets);

    const { organizationTemplates } = assets;
    if (!Array.isArray(organizationTemplates)) return;

    const defaults = organizationTemplates.filter((t) => t.is_default === true);
    if (defaults.length > 1) {
      throw new ValidationError(
        `Only one organization template can have is_default set to true. Found: ${defaults
          .map((t) => t.name)
          .join(', ')}`
      );
    }
  }

  // Run after connection profiles, user attribute profiles, clients and roles, and before organizations
  @order('65')
  async processChanges(assets: Assets): Promise<void> {
    const { organizationTemplates } = assets;

    // Do nothing if not set
    if (!organizationTemplates) return;

    const { del, update, create, conflicts } = await this.calcChanges(assets);

    // Deletes run in OrganizationTemplatesDeleteHandler (order 75), after organizations have
    // been reassigned, because the API rejects deleting a template that is still assigned.
    const allowDelete =
      this.config('AUTH0_ALLOW_DELETE') === 'true' || this.config('AUTH0_ALLOW_DELETE') === true;
    if (del.length > 0 && !allowDelete) {
      log.warn(
        `Detected the following organizationTemplates should be deleted. Doing so may be destructive.\nYou can enable deletes by setting 'AUTH0_ALLOW_DELETE' to true in the config\n${del
          .map((t) => this.objString(t))
          .join('\n')}`
      );
    }

    const toWrite = [...create, ...update, ...conflicts];
    if (toWrite.length === 0) return;

    // Resolve names to IDs against fresh data: earlier handlers may have created the referenced resources.
    const references = hasReferences(toWrite) ? await this.getReferences() : null;
    const resolve = (items: Asset[]): Asset[] =>
      references ? items.map((t) => mapTemplateReferences(t, references, 'toId')) : items;

    await super.processChanges(assets, {
      del: [],
      create: resolve(create),
      update: resolve(update),
      conflicts: resolve(conflicts),
    });
  }
}
