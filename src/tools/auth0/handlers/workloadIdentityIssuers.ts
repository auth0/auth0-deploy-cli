import { Management } from 'auth0';
import { isNil, omitBy } from 'lodash';
import DefaultHandler, { order } from './default';
import { Assets, CalculatedChanges } from '../../../types';
import { listWorkloadIdentityIssuers } from '../workloadIdentityIssuersApi';
import { duplicateItems } from '../../utils';
import ValidationError from '../../validationError';
import log from '../../../logger';

export type WorkloadIdentityIssuer = Management.WorkloadIdentityIssuer;

export const schema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      display_name: {
        type: ['string', 'null'],
        description: 'Human-readable name of the issuer. Null clears it on update.',
      },
      issuer: {
        type: 'string',
        description: 'HTTPS URL that identifies the issuer. Unique per tenant.',
      },
      jwks_uri: {
        type: 'string',
        description: 'HTTPS URL of the JWKS the issuer publishes its signing keys at.',
      },
      mappings: {
        type: 'array',
        description:
          'Claim mappings. Client rules refer to the target claims. When no mapping targets "subject", the API adds a "sub" to "subject" mapping.',
        items: {
          type: 'object',
          properties: {
            source_claim: { type: 'string' },
            target_claim: { type: 'string' },
          },
          required: ['source_claim', 'target_claim'],
        },
      },
    },
    required: ['issuer', 'jwks_uri'],
  },
};

// The issuers handler and its cleanup handler preview the same assets; sharing the result keeps the
// diff log from repeating every entry.
const previews = new WeakMap<Assets, Promise<CalculatedChanges>>();

const notAvailableMessage =
  'Workload identity issuers are not available on this tenant. This Early Access feature must be enabled on the tenant.';

// Drops null values the create endpoint rejects; null is only meaningful on update.
const withoutNulls = (issuer: WorkloadIdentityIssuer): WorkloadIdentityIssuer =>
  omitBy(issuer, isNil) as WorkloadIdentityIssuer;

export default class WorkloadIdentityIssuersHandler extends DefaultHandler {
  existing: WorkloadIdentityIssuer[] | null;

  unavailable = false;

  constructor(config: DefaultHandler) {
    super({
      ...config,
      type: 'workloadIdentityIssuers',
      id: 'id',
      identifiers: ['id', 'issuer'],
      stripCreateFields: ['id', 'created_at', 'updated_at'],
      stripUpdateFields: ['created_at', 'updated_at'],
      functions: {
        create: (issuer: WorkloadIdentityIssuer) =>
          this.client.workloadIdentityIssuers.create(withoutNulls(issuer)),
      },
    });
  }

  objString(item: Partial<WorkloadIdentityIssuer>): string {
    return super.objString({ issuer: item.issuer, id: item.id });
  }

  getResourceName(item: Partial<WorkloadIdentityIssuer>): string {
    return item.issuer || item.display_name || 'unnamed workload identity issuer';
  }

  async getType(): Promise<WorkloadIdentityIssuer[] | null> {
    if (this.existing || this.unavailable) return this.existing;

    this.existing = await listWorkloadIdentityIssuers(this.client);
    this.unavailable = this.existing === null;
    return this.existing;
  }

  // False, with a warning, on tenants where the feature is not enabled: there is nothing to manage.
  async isAvailable(warn = true): Promise<boolean> {
    await this.getType();
    if (this.unavailable && warn) {
      log.warn(`${notAvailableMessage} Skipping workloadIdentityIssuers.`);
    }
    return !this.unavailable;
  }

  async validate(assets: Assets): Promise<void> {
    await super.validate(assets);

    const { workloadIdentityIssuers } = assets;
    if (!Array.isArray(workloadIdentityIssuers)) return;

    const duplicates = duplicateItems(workloadIdentityIssuers, 'issuer');
    if (duplicates.length > 0) {
      throw new ValidationError(
        `There are multiple workloadIdentityIssuers with the same issuer URL: ${duplicates
          .map((dups) => dups[0].issuer)
          .join(', ')}. The issuer URL must be unique.`
      );
    }
  }

  async dryRunChanges(assets: Assets): Promise<CalculatedChanges> {
    if (assets.workloadIdentityIssuers && !(await this.isAvailable())) {
      return { del: [], create: [], conflicts: [], update: [] };
    }

    return this.previewChanges(assets);
  }

  protected previewChanges(assets: Assets): Promise<CalculatedChanges> {
    let preview = previews.get(assets);
    if (!preview) {
      preview = DefaultHandler.prototype.dryRunChanges.call(
        this,
        assets
      ) as Promise<CalculatedChanges>;
      previews.set(assets, preview);
    }
    return preview;
  }

  // Creates and updates run before clients so a client can reference the issuer. Deletes run after
  // clients (see workloadIdentityIssuersCleanup): the API refuses to delete an issuer that a
  // client still references.
  @order('45')
  async processChanges(assets: Assets): Promise<void> {
    if (!assets.workloadIdentityIssuers || !(await this.isAvailable())) return;

    const { update, create, conflicts } = await this.calcChanges(assets);
    await super.processChanges(assets, { del: [], update, create, conflicts });
  }
}
