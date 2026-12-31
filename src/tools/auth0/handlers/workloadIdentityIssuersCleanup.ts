import DefaultHandler, { order } from './default';
import { Assets, CalculatedChanges } from '../../../types';
import { paginate } from '../client';
import { hasWorkloadFederationIssuer, isDeleteAllowed } from '../../utils';
import ValidationError from '../../validationError';
import WorkloadIdentityIssuersHandler, { WorkloadIdentityIssuer } from './workloadIdentityIssuers';
import { Client, findClientByIdOrName, managedClientFilter } from './clients';

export { schema } from './workloadIdentityIssuers';

/**
 * Deletes workload identity issuers that are no longer in the configuration. Runs after the clients
 * handler (order 50) because the API refuses to delete an issuer a client still references. Shares
 * the type of WorkloadIdentityIssuersHandler so AUTH0_EXCLUDED and AUTH0_INCLUDED_ONLY apply to both.
 */
export default class WorkloadIdentityIssuersCleanupHandler extends WorkloadIdentityIssuersHandler {
  async load() {
    return {};
  }

  // The API refuses to delete an issuer a client still uses, which would fail the import after the
  // other handlers wrote. Check up front, with the clients that stay: those still in the configuration
  // and those the import does not manage (excluded).
  async validate(assets: Assets): Promise<void> {
    if (
      !assets.workloadIdentityIssuers ||
      !isDeleteAllowed(this.config) ||
      !(await this.isAvailable(false))
    ) {
      return;
    }

    const { del } = await this.calcChanges(assets);
    if (del.length === 0) return;

    const usedBy = await this.findClientsUsing(assets, del as WorkloadIdentityIssuer[]);
    if (usedBy.length > 0) {
      throw new ValidationError(
        `Cannot delete workload identity issuer(s) still used by clients: ${usedBy
          .map(([issuer, names]) => `"${issuer}" is used by ${names.join(', ')}`)
          .join(
            '; '
          )}. Keep the issuer in workloadIdentityIssuers, or stop the client(s) from using it.`
      );
    }
  }

  private async findClientsUsing(
    assets: Assets,
    issuers: WorkloadIdentityIssuer[]
  ): Promise<[string, string[]][]> {
    const tenantClients = await paginate<Client>(this.client.clients.list, {
      paginate: true,
      is_global: false,
    });
    const isManaged = managedClientFilter(this.config, assets);
    const usedBy = new Map<string, string[]>();

    for (const tenantClient of tenantClients.filter(hasWorkloadFederationIssuer)) {
      const managed = isManaged([tenantClient]).length > 0;
      // Clients the import does not manage, or has no clients for, keep what they have
      const configured =
        managed && assets.clients ? findClientByIdOrName(assets.clients, tenantClient) : undefined;
      // Not in the configuration: the clients handler deletes it before this handler runs
      if (managed && assets.clients && !configured) continue;

      const issuerRef = (configured || tenantClient).client_authentication_methods
        ?.workload_federation?.issuer_id;
      const issuer = issuers.find((i) => i.id === issuerRef || i.issuer === issuerRef);
      if (issuer) {
        const label = managed ? `"${tenantClient.name}"` : `"${tenantClient.name}" (excluded)`;
        usedBy.set(issuer.issuer, [...(usedBy.get(issuer.issuer) || []), label]);
      }
    }

    return [...usedBy.entries()];
  }

  // Same preview as the main handler (shared, not recomputed), without repeating its warning
  async dryRunChanges(assets: Assets): Promise<CalculatedChanges> {
    if (assets.workloadIdentityIssuers && !(await this.isAvailable(false))) {
      return { del: [], create: [], conflicts: [], update: [] };
    }
    return this.previewChanges(assets);
  }

  @order('55')
  async processChanges(assets: Assets): Promise<void> {
    // The main handler already warned when the feature is not available
    if (!assets.workloadIdentityIssuers || !(await this.isAvailable(false))) return;

    const { del } = await this.calcChanges(assets);
    await DefaultHandler.prototype.processChanges.call(this, assets, {
      del,
      update: [],
      create: [],
      conflicts: [],
    });
  }
}
