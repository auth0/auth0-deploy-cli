import DefaultHandler, { order } from './default';
import { Assets, CalculatedChanges } from '../../../types';
import WorkloadIdentityIssuersHandler from './workloadIdentityIssuers';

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

  async validate(): Promise<void> {}

  // Same preview as the main handler, without repeating its warning
  async dryRunChanges(assets: Assets): Promise<CalculatedChanges> {
    if (assets.workloadIdentityIssuers && !(await this.isAvailable(false))) {
      return { del: [], create: [], conflicts: [], update: [] };
    }
    return DefaultHandler.prototype.dryRunChanges.call(this, assets);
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
