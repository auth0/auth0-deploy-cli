import path from 'path';
import fs from 'fs-extra';
import { constants } from '../../../tools';
import log from '../../../logger';
import {
  isFile,
  sanitize,
  clearClientArrays,
  exportWorkloadFederationIssuer,
} from '../../../utils';
import { issuersForClientExport } from '../../../tools/auth0/workloadIdentityIssuersApi';
import { YAMLHandler } from '.';
import YAMLContext from '..';
import { ParsedAsset } from '../../../types';
import { Client, omitDefaultOidcSupport } from '../../../tools/auth0/handlers/clients';

type ParsedClients = ParsedAsset<'clients', Client[]>;

async function parse(context: YAMLContext): Promise<ParsedClients> {
  // Load the HTML file for custom_login_page

  const { clients } = context.assets;
  const clientsFolder = path.join(context.basePath, constants.CLIENTS_DIRECTORY);

  if (!clients) {
    return { clients: null };
  }

  return {
    clients: [
      ...clients.map((client) => {
        if (client.custom_login_page) {
          const htmlFileName = path.join(clientsFolder, client.custom_login_page);

          if (isFile(htmlFileName)) {
            // Pass a path relative to basePath so context.loadFile() resolves it correctly.
            // Passing htmlFileName (which already includes basePath) would cause double resolution
            // when basePath is a relative path (e.g. when AUTH0_INPUT_FILE is a relative path).
            client.custom_login_page = context.loadFile(
              path.join(constants.CLIENTS_DIRECTORY, client.custom_login_page)
            );
          }
        }

        return client;
      }),
    ],
  };
}

async function dump(context: YAMLContext): Promise<ParsedClients> {
  // Save custom_login_page to a separate html file
  const clientsFolder = path.join(context.basePath, constants.CLIENTS_DIRECTORY);

  let { clients } = context.assets;
  const { userAttributeProfiles, connectionProfiles } = context.assets;
  // Captured before any await: the issuers dump replaces the asset
  const loadedIssuers = context.assets.workloadIdentityIssuers;

  if (!clients) return { clients: null };

  // Filter excluded clients
  const excludedClients = (context.assets.exclude && context.assets.exclude.clients) || [];
  if (excludedClients.length) {
    clients = clients.filter((client) => !excludedClients.includes(client.name ?? ''));
  }

  const workloadIdentityIssuers = await issuersForClientExport(
    context.mgmtClient,
    clients,
    loadedIssuers
  );

  // map ids to names for user attribute profiles and connection profiles
  clients = clients.map((client) => {
    const userAttributeProfileId = client?.express_configuration?.user_attribute_profile_id;
    if (client.express_configuration && userAttributeProfileId) {
      const p = userAttributeProfiles?.find((uap) => uap.id === userAttributeProfileId);
      client.express_configuration.user_attribute_profile_id = p?.name || userAttributeProfileId;
    }

    const connectionProfilesProfileId = client?.express_configuration?.connection_profile_id;
    if (client.express_configuration && connectionProfilesProfileId) {
      const c = connectionProfiles?.find((uap) => uap.id === connectionProfilesProfileId);
      client.express_configuration.connection_profile_id = c?.name || connectionProfilesProfileId;
    }

    const oktaOinClientId = client?.express_configuration?.okta_oin_client_id;
    if (client.express_configuration && oktaOinClientId) {
      const o = clients?.find((uap) => uap.client_id === oktaOinClientId);
      client.express_configuration.okta_oin_client_id = o?.name || oktaOinClientId;
    }

    const myOrganizationUserAttributeProfileId =
      client?.my_organization_configuration?.user_attribute_profile_id;
    if (client.my_organization_configuration && myOrganizationUserAttributeProfileId) {
      const p = userAttributeProfiles?.find(
        (uap) => uap.id === myOrganizationUserAttributeProfileId
      );
      client.my_organization_configuration.user_attribute_profile_id =
        p?.name || myOrganizationUserAttributeProfileId;
    }

    const myOrganizationConnectionProfileId =
      client?.my_organization_configuration?.connection_profile_id;
    if (client.my_organization_configuration && myOrganizationConnectionProfileId) {
      const c = connectionProfiles?.find((cp) => cp.id === myOrganizationConnectionProfileId);
      client.my_organization_configuration.connection_profile_id =
        c?.name || myOrganizationConnectionProfileId;
    }

    const invitationLandingClientId =
      client?.my_organization_configuration?.invitation_landing_client_id;
    if (client.my_organization_configuration && invitationLandingClientId) {
      const c = clients?.find((cl) => cl.client_id === invitationLandingClientId);
      client.my_organization_configuration.invitation_landing_client_id =
        c?.name || invitationLandingClientId;
    }

    return client;
  });

  return {
    clients: [
      ...clients.map((client) => {
        if (client.custom_login_page) {
          const clientName = sanitize(client.name);
          const html = client.custom_login_page;
          const customLoginHtml = path.join(clientsFolder, `${clientName}_custom_login_page.html`);

          log.info(`Writing ${customLoginHtml}`);
          fs.ensureDirSync(clientsFolder);
          fs.writeFileSync(customLoginHtml, html);

          client.custom_login_page = `./${clientName}_custom_login_page.html`;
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

        return clearClientArrays(omitDefaultOidcSupport(client)) as Client;
      }),
    ],
  };
}

const clientsHandler: YAMLHandler<ParsedClients> = {
  parse,
  dump,
};

export default clientsHandler;
