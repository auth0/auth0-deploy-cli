import { order } from './default';
import { Assets, Auth0APIClient, CalculatedChanges } from '../../../types';
import { ConfigFunction } from '../../../configFactory';
import log from '../../../logger';
import {
  getOrganizationTemplates,
  getTemplateOrganizationIds,
  OrganizationTemplate,
} from './organizationTemplates';

export const schema = {
  type: 'array',
  items: { type: 'object' },
};

/**
 * Deletes organization templates that exist on the tenant but not in the config, AFTER
 * organizations.ts (order 70) has applied template assignments.
 *
 * The API rejects deleting the default template or a template that is still assigned to an
 * organization. Running last lets a single deploy switch the default (organizationTemplates,
 * order 65) and reassign organizations (order 70) before the old template is deleted.
 * Templates that are still the default or still assigned are skipped with a warning.
 */
export default class OrganizationTemplatesDeleteHandler {
  client: Auth0APIClient;
  config: ConfigFunction;
  // Same type as OrganizationTemplatesHandler so AUTH0_EXCLUDED / AUTH0_INCLUDED_ONLY
  // applies to both handlers together without needing a separate AssetTypes entry.
  type = 'organizationTemplates';
  existing = null;
  deleted = 0;

  constructor({ client, config }: { client: Auth0APIClient; config: ConfigFunction }) {
    this.client = client;
    this.config = config;
  }

  async getType() {
    return null;
  }

  // Return nothing so the export from OrganizationTemplatesHandler is not overwritten
  async load() {
    return {};
  }

  async validate() {
    return null;
  }

  // Deletes are previewed by OrganizationTemplatesHandler
  async dryRunChanges(_assets: Assets): Promise<CalculatedChanges> {
    return { del: [], create: [], conflicts: [], update: [] };
  }

  @order('75')
  async processChanges(assets: Assets): Promise<void> {
    const { organizationTemplates } = assets;
    if (!organizationTemplates) return;

    const allowDelete =
      this.config('AUTH0_ALLOW_DELETE') === true || this.config('AUTH0_ALLOW_DELETE') === 'true';
    // OrganizationTemplatesHandler already warned about the pending deletes
    if (!allowDelete) return;

    // Listed fresh: the default may have changed earlier in this deploy
    const existing = await getOrganizationTemplates(this.client);
    if (!existing) return;

    const toDelete = existing.filter(
      (template) =>
        !organizationTemplates.some(
          (local) => local.name === template.name || (local.id && local.id === template.id)
        )
    );

    for (const template of toDelete) {
      await this.deleteTemplate(template);
    }
  }

  async deleteTemplate(template: OrganizationTemplate): Promise<void> {
    const label = JSON.stringify({ name: template.name });
    if (!template.id) return;

    if (template.is_default) {
      log.warn(
        `Skipping delete of organizationTemplates ${label}: it is the tenant's default template. Set another template as the default first.`
      );
      return;
    }

    const assignedOrganizationIds = await getTemplateOrganizationIds(this.client, template.id);
    if (assignedOrganizationIds.length > 0) {
      log.warn(
        `Skipping delete of organizationTemplates ${label}: it is still assigned to organizations ${assignedOrganizationIds.join(
          ', '
        )}. Assign them another template or set organization_template to null first.`
      );
      return;
    }

    try {
      await this.client.organizationTemplates.delete(template.id);
    } catch (err) {
      // Missing delete:organization_templates scope (403) or the endpoint not being available
      // (404/501; deleting an unknown template returns 204) should not fail the whole deploy
      if ([403, 404, 501].includes(err.statusCode)) {
        const hint =
          err.statusCode === 403
            ? 'Check that the delete:organization_templates scope is granted.'
            : 'Deleting organization templates is not available on this tenant.';
        log.warn(
          `Skipping delete of organizationTemplates ${label}: the Management API returned ${err.statusCode}. ${hint}`
        );
        return;
      }
      throw new Error(`Problem deleting organizationTemplates ${label}\n${err}`);
    }
    this.deleted += 1;
    log.info(`Deleted [organizationTemplates]: ${label}`);
  }
}
