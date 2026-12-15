import { Management } from 'auth0';
import { Asset, Auth0APIClient } from '../../types';
import { paginate } from './client';
import {
  hasWorkloadFederationIssuer,
  isFeatureNotEnabledError,
  resolveWorkloadFederationIssuer,
} from '../utils';
import ValidationError from '../validationError';
import log from '../../logger';

// Tenants without the feature answer 403 feature_not_enabled: there is nothing to manage, so null.
// 404 and 501 mean the endpoint is not served there: skip like other EA handlers so the rest of the
// export still works. A missing-scope 403 is reported by the base load() wrapper, so it propagates.
export async function listWorkloadIdentityIssuers(
  client: Auth0APIClient
): Promise<Management.WorkloadIdentityIssuer[] | null> {
  try {
    return await paginate<Management.WorkloadIdentityIssuer>(client.workloadIdentityIssuers.list, {
      checkpoint: true,
    });
  } catch (err) {
    if (isFeatureNotEnabledError(err)) return null;
    if (err?.statusCode === 404 || err?.statusCode === 501) {
      log.debug(
        `Workload identity issuers API is not available on this tenant (HTTP ${err.statusCode}).`
      );
      return null;
    }
    throw err;
  }
}

// Issuers to map the issuer ids of exported clients to URLs. Uses the exported asset when the issuers
// were loaded; otherwise (excluded, not included, or not readable) lists them, since an id is not
// portable. Never throws: ids that stay unmapped are warned about by the caller.
export async function issuersForClientExport(
  client: Auth0APIClient,
  clients: Asset[],
  loaded: Asset[] | null | undefined
): Promise<Asset[] | null | undefined> {
  // The directory context hands over [] when the issuers were not loaded, so an empty list counts as not loaded
  if (loaded?.length || !clients.some(hasWorkloadFederationIssuer)) return loaded;

  try {
    return await listWorkloadIdentityIssuers(client);
  } catch (err) {
    log.debug(`Could not list workload identity issuers to export client issuers: ${err.message}`);
    return null;
  }
}

const notAvailableError = () =>
  new ValidationError(
    'Workload Federation is not available on this tenant. This Early Access feature must be enabled on the tenant.'
  );

// A client that uses the method cannot be created without the feature, so fail before anything is
// written when the tenant does not have it.
export async function assertWorkloadFederationAvailable(
  client: Auth0APIClient,
  clients: Asset[]
): Promise<void> {
  if (!clients.some(hasWorkloadFederationIssuer)) return;
  if (!(await listWorkloadIdentityIssuers(client))) throw notAvailableError();
}

// Replaces the issuer URL of the workload federation clients with the issuer id. A client that uses
// the method cannot be created without its issuer, so fail with a clear error when the feature is
// not available, or, for a real import, when the issuer does not exist. A dry run skips the second
// check because the issuer may be created by the same configuration.
export async function resolveWorkloadFederationIssuers(
  client: Auth0APIClient,
  clients: Asset[],
  { requireMatch }: { requireMatch: boolean }
): Promise<void> {
  if (!clients.some(hasWorkloadFederationIssuer)) return;

  const issuers = await listWorkloadIdentityIssuers(client);
  if (!issuers) throw notAvailableError();

  clients.forEach((c) => resolveWorkloadFederationIssuer(c, issuers));
  if (!requireMatch) return;

  const unmatched = clients.filter(
    (c) =>
      hasWorkloadFederationIssuer(c) &&
      !issuers.some((i) => i.id === c.client_authentication_methods.workload_federation.issuer_id)
  );
  if (unmatched.length > 0) {
    throw new ValidationError(
      `Cannot find the workload identity issuer of client(s) ${unmatched
        .map(
          (c) => `"${c.name}" (${c.client_authentication_methods.workload_federation.issuer_id})`
        )
        .join(
          ', '
        )}. Reference an issuer by its issuer URL and define it in workloadIdentityIssuers.`
    );
  }
}
