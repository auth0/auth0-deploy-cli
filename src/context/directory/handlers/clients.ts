import path from 'path';
import fs from 'fs-extra';
import { constants, loadFileAndReplaceKeywords } from '../../../tools';

import log from '../../../logger';
import {
  isFile,
  getFiles,
  existsMustBeDir,
  dumpJSON,
  loadJSON,
  sanitize,
  clearClientArrays,
  assertInsideConfigRoot,
  exportWorkloadFederationIssuer,
} from '../../../utils';
import { issuersForClientExport } from '../../../tools/auth0/workloadIdentityIssuersApi';
import { ParsedAsset } from '../../../types';
import { DirectoryHandler } from '.';
import DirectoryContext from '..';
import { Client, omitDefaultOidcSupport } from '../../../tools/auth0/handlers/clients';

type ParsedClients = ParsedAsset<'clients', Client[]>;

function parse(context: DirectoryContext): ParsedClients {
  const clientsFolder = path.join(context.filePath, constants.CLIENTS_DIRECTORY);
  if (!existsMustBeDir(clientsFolder)) return { clients: null }; // Skip

  const foundFiles = getFiles(clientsFolder, ['.json']);

  const clients = foundFiles
    .map((f) => {
      const client = loadJSON(f, {
        mappings: context.mappings,
        disableKeywordReplacement: context.disableKeywordReplacement,
      });

      if (client.custom_login_page) {
        const configRoot = path.resolve(context.filePath);
        const resolvedLoginPage = path.resolve(clientsFolder, client.custom_login_page);

        if (isFile(resolvedLoginPage)) {
          assertInsideConfigRoot(client.custom_login_page, resolvedLoginPage, configRoot);
          client.custom_login_page = loadFileAndReplaceKeywords(resolvedLoginPage, {
            mappings: context.mappings,
            disableKeywordReplacement: context.disableKeywordReplacement,
          });
        }
      }

      return client;
    })
    .filter((p) => Object.keys(p).length > 0); // Filter out empty clients

  return {
    clients,
  };
}

async function dump(context: DirectoryContext): Promise<void> {
  let { clients } = context.assets;
  const { userAttributeProfiles, connectionProfiles } = context.assets;

  if (!clients) return; // Skip, nothing to dump

  // Filter excluded clients
  const excludedClients = (context.assets.exclude && context.assets.exclude.clients) || [];
  if (excludedClients.length) {
    clients = clients.filter((client) => !excludedClients.includes(client.name ?? ''));
  }

  const workloadIdentityIssuers = await issuersForClientExport(
    context.mgmtClient,
    clients,
    context.assets.workloadIdentityIssuersWithId
  );

  const clientsFolder = path.join(context.filePath, constants.CLIENTS_DIRECTORY);
  fs.ensureDirSync(clientsFolder);

  clients.forEach((client) => {
    const clientName = sanitize(client.name);
    const clientFile = path.join(clientsFolder, `${clientName}.json`);

    if (client.custom_login_page) {
      const html = client.custom_login_page;
      const customLoginHtml = path.join(clientsFolder, `${clientName}_custom_login_page.html`);

      log.info(`Writing ${customLoginHtml}`);
      fs.writeFileSync(customLoginHtml, html);

      client.custom_login_page = `./${clientName}_custom_login_page.html`;
    }

    if (client.express_configuration) {
      // map ids to names for user attribute profiles
      const userAttributeProfileId = client?.express_configuration?.user_attribute_profile_id;
      if (client.express_configuration && userAttributeProfileId) {
        const p = userAttributeProfiles?.find((uap) => uap.id === userAttributeProfileId);
        client.express_configuration.user_attribute_profile_id = p?.name || userAttributeProfileId;
      }

      // map ids to names for connection profiles
      const connectionProfilesProfileId = client?.express_configuration?.connection_profile_id;
      if (client.express_configuration && connectionProfilesProfileId) {
        const c = connectionProfiles?.find((uap) => uap.id === connectionProfilesProfileId);
        client.express_configuration.connection_profile_id = c?.name || connectionProfilesProfileId;
      }

      // map ids to names for okta oin clients
      const oktaOinClientId = client?.express_configuration?.okta_oin_client_id;
      if (client.express_configuration && oktaOinClientId) {
        const o = clients?.find((uap) => uap.client_id === oktaOinClientId);
        client.express_configuration.okta_oin_client_id = o?.name || oktaOinClientId;
      }
    }

    if (client.my_organization_configuration) {
      const myOrganizationUserAttributeProfileId =
        client.my_organization_configuration.user_attribute_profile_id;
      if (myOrganizationUserAttributeProfileId) {
        const p = userAttributeProfiles?.find(
          (uap) => uap.id === myOrganizationUserAttributeProfileId
        );
        client.my_organization_configuration.user_attribute_profile_id =
          p?.name || myOrganizationUserAttributeProfileId;
      }

      const myOrganizationConnectionProfileId =
        client.my_organization_configuration.connection_profile_id;
      if (myOrganizationConnectionProfileId) {
        const c = connectionProfiles?.find((cp) => cp.id === myOrganizationConnectionProfileId);
        client.my_organization_configuration.connection_profile_id =
          c?.name || myOrganizationConnectionProfileId;
      }

      const invitationLandingClientId =
        client.my_organization_configuration.invitation_landing_client_id;
      if (invitationLandingClientId) {
        const c = clients?.find((cl) => cl.client_id === invitationLandingClientId);
        client.my_organization_configuration.invitation_landing_client_id =
          c?.name || invitationLandingClientId;
      }
    }

    if (client.app_type === 'express_configuration') {
      // only keep relevant fields for express configuration
      client = {
        name: client.name,
        app_type: client.app_type,
        client_authentication_methods: client.client_authentication_methods,
        organization_require_behavior: client.organization_require_behavior,
      } as Client;
    } else {
      // strip id-only credentials and remove client_authentication_methods entirely
      // if no named credentials remain — an absent field is treated as deletion on deploy
      if (client.client_authentication_methods) {
        Object.values(client.client_authentication_methods).forEach((method: any) => {
          if (method?.credentials) {
            method.credentials = method.credentials.filter((c: any) => c.name);
          }
        });
        const hasAnyCredentials = Object.values(
          client.client_authentication_methods as Record<string, any>
        ).some((method: any) => method?.credentials?.length > 0);
        exportWorkloadFederationIssuer(client, workloadIdentityIssuers);
        // workload_federation carries no credentials, only the issuer and rules
        if (!hasAnyCredentials && !client.client_authentication_methods.workload_federation) {
          delete client.client_authentication_methods;
        }
      }
    }

    dumpJSON(clientFile, clearClientArrays(omitDefaultOidcSupport(client)));
  });
}

const clientsHandler: DirectoryHandler<ParsedClients> = {
  parse,
  dump,
};

export default clientsHandler;
