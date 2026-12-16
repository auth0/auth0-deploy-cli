import Auth0 from './auth0';
import log from '../logger';
import { ConfigFunction } from '../configFactory';
import { Assets, Auth0APIClient } from '../types';
import { isTruthy } from '../utils';

function zeroChangeSummary(auth0: Auth0) {
  return auth0.handlers.reduce((accum, h) => {
    accum[h.type] = { deleted: 0, created: 0, updated: 0 };
    return accum;
  }, {});
}

export default async function deploy(
  assets: Assets,
  client: Auth0APIClient,
  config: ConfigFunction
) {
  // Setup log level

  const isDebug = process.env.AUTH0_DEBUG === 'true';
  log.level = isDebug ? 'debug' : 'info';

  const dryRunMode = config('AUTH0_DRY_RUN');
  // Normalize boolean true (EA compat) → 'preview'
  const effectiveMode = dryRunMode === true || dryRunMode === 'true' ? 'preview' : dryRunMode;

  if (dryRunMode && effectiveMode !== 'preview') {
    throw new Error(`Invalid AUTH0_DRY_RUN value: ${dryRunMode}. Use true or 'preview'.`);
  }

  const isInteractive = !!config('AUTH0_DRY_RUN_INTERACTIVE');
  const shouldApplyAfterPreview = isTruthy(config('AUTH0_DRY_RUN_APPLY'));

  log.info(
    `Getting access token for ${
      config('AUTH0_CLIENT_ID') !== undefined ? `${config('AUTH0_CLIENT_ID')}/` : ''
    }${config('AUTH0_DOMAIN')}`
  );

  const auth0 = new Auth0(client, assets, config);

  // Validate Assets
  await auth0.validate();

  if (effectiveMode === 'preview') {
    const hasChanges = await auth0.dryRun({
      interactive: isInteractive && !shouldApplyAfterPreview,
    });
    if (!shouldApplyAfterPreview || !hasChanges) {
      return zeroChangeSummary(auth0);
    }
  }

  // Process changes
  await auth0.processChanges();

  // Handlers that share a type (e.g. the workload identity issuers cleanup) add up
  return auth0.handlers.reduce((accum, h) => {
    const previous = accum[h.type];
    accum[h.type] = {
      deleted: (previous?.deleted || 0) + (h.deleted || 0),
      created: (previous?.created || 0) + (h.created || 0),
      updated: (previous?.updated || 0) + (h.updated || 0),
    };
    return accum;
  }, {});
}
