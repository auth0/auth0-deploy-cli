import * as rules from './rules';
import * as rulesConfigs from './rulesConfigs';
import * as hooks from './hooks';
import * as pages from './pages';
import * as resourceServers from './resourceServers';
import * as databases from './databases';
import * as connections from './connections';
import * as clients from './clients';
import * as tenant from './tenant';
import * as emailProvider from './emailProvider';
import * as emailTemplates from './emailTemplates';
import * as clientGrants from './clientGrants';
import * as guardianFactors from './guardianFactors';
import * as guardianFactorProviders from './guardianFactorProviders';
import * as guardianFactorTemplates from './guardianFactorTemplates';
import * as guardianPolicies from './guardianPolicies';
import * as guardianPhoneFactorSelectedProvider from './guardianPhoneFactorSelectedProvider';
import * as guardianPhoneFactorMessageTypes from './guardianPhoneFactorMessageTypes';
import * as guardianPhoneFactorSettings from './guardianPhoneFactorSettings';
import * as guardianEmailFactorSettings from './guardianEmailFactorSettings';
import * as guardianSettings from './guardianSettings';
import * as roles from './roles';
import * as branding from './branding';
import * as phoneProviders from './phoneProvider';
import * as phoneTemplates from './phoneTemplates';
import * as prompts from './prompts';
import * as actions from './actions';
import * as actionModules from './actionModules';
import * as triggers from './triggers';
import * as organizations from './organizations';
import * as attackProtection from './attackProtection';
import * as riskAssessment from './riskAssessment';
import * as logStreams from './logStreams';
import * as customDomains from './customDomains';
import * as themes from './themes';
import * as forms from './forms';
import * as flows from './flows';
import * as flowVaultConnections from './flowVaultConnections';
import * as selfServiceProfiles from './selfServiceProfiles';
import * as networkACLKeys from './networkACLKeys';
import * as networkACLs from './networkACLs';
import * as userAttributeProfiles from './userAttributeProfiles';
import * as connectionProfiles from './connectionProfiles';
import * as organizationTemplates from './organizationTemplates';
import * as clientProfiles from './clientProfiles';
import * as tokenExchangeProfiles from './tokenExchangeProfiles';
import * as supplementalSignals from './supplementalSignals';
import * as rateLimitPolicies from './rateLimitPolicies';
import * as eventStreams from './eventStreams';
import * as metricStreams from './metricStreams';
import * as featureFlags from './featureFlags';
import * as variations from './variations';
import * as segments from './segments';
import * as experiments from './experiments';
import * as portals from './portals';
import * as workloadIdentityIssuers from './workloadIdentityIssuers';
import * as workloadIdentityIssuersCleanup from './workloadIdentityIssuersCleanup';
import * as clientAuthCredentials from './clientAuthCredentials';
import * as clientAuthCredentialsPre from './clientAuthCredentialsPre';
import * as organizationTemplatesDelete from './organizationTemplatesDelete';
import * as agents from './agents';

import { AssetTypes } from '../../../types';
import APIHandler from './default';

const auth0ApiHandlers: { [key in AssetTypes]: any } = {
  rules,
  rulesConfigs,
  hooks,
  pages,
  resourceServers,
  clients,
  databases,
  connections,
  tenant,
  emailProvider,
  emailTemplates,
  clientGrants,
  guardianFactors,
  guardianFactorProviders,
  guardianFactorTemplates,
  guardianPolicies,
  guardianPhoneFactorSelectedProvider,
  guardianPhoneFactorMessageTypes,
  guardianPhoneFactorSettings,
  guardianEmailFactorSettings,
  guardianSettings,
  roles,
  branding,
  phoneProviders,
  phoneTemplates,
  //@ts-ignore because prompts have not been universally implemented yet
  prompts,
  actions,
  actionModules,
  triggers,
  organizations,
  attackProtection,
  riskAssessment,
  logStreams,
  customDomains,
  themes,
  forms,
  flows,
  flowVaultConnections,
  selfServiceProfiles,
  networkACLKeys,
  networkACLs,
  userAttributeProfiles,
  connectionProfiles,
  organizationTemplates,
  clientProfiles,
  tokenExchangeProfiles,
  supplementalSignals,
  rateLimitPolicies,
  eventStreams,
  metricStreams,
  featureFlags,
  variations,
  segments,
  experiments,
  portals,
  workloadIdentityIssuers,
  clientAuthCredentials,
  agents,
  // clientAuthCredentialsPre is a deploy-only pre-pass handler (order 40) — not a user-facing
  // asset type so it is not in AssetTypes, but must be registered here to run during deploy.
  // workloadIdentityIssuersCleanup is the deploy-only delete pass (order 55) of workloadIdentityIssuers.
  ...{ clientAuthCredentialsPre, workloadIdentityIssuersCleanup },
  // organizationTemplatesDelete is a deploy-only post-pass handler (order 75) that deletes
  // templates after organizations have been reassigned.
  ...{ organizationTemplatesDelete },
};

export default auth0ApiHandlers as {
  [key in AssetTypes]: {
    default: typeof APIHandler;
    excludeSchema?: any;
    schema: any;
    includeSchema?: any;
  };
}; // TODO: apply stronger types to schema properties
