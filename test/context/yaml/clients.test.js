import path from 'path';
import fs from 'fs-extra';
import { expect } from 'chai';

import Context from '../../../src/context/yaml';
import handler from '../../../src/context/yaml/handlers/clients';
import { cleanThenMkdir, testDataDir, mockMgmtClient, mockPagedData } from '../../utils';

describe('#YAML context clients', () => {
  it('should process clients', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clients');
    cleanThenMkdir(dir);

    const yaml = `
    clients:
      -
        name: "someClient"
        app_type: @@appType@@
      -
        name: "someClient2"
        app_type: "##appType##"
      -
        name: "customLoginClient"
        app_type: "##appType##"
        custom_login_page: "./customLoginClient_custom_login_page.html"
        session_transfer: {
        can_create_session_transfer_token: false,
        enforce_cascade_revocation: false,
        enforce_device_binding: 'none',
        allowed_authentication_methods: ['query'],
        allow_refresh_token: false,
        enforce_online_refresh_tokens: false
      }
    `;

    const target = [
      { app_type: 'spa', name: 'someClient' },
      { app_type: 'spa', name: 'someClient2' },
      {
        app_type: 'spa',
        name: 'customLoginClient',
        custom_login_page: 'html code spa "spa"',
        session_transfer: {
          can_create_session_transfer_token: false,
          enforce_cascade_revocation: false,
          enforce_device_binding: 'none',
          allowed_authentication_methods: ['query'],
          allow_refresh_token: false,
          enforce_online_refresh_tokens: false,
        },
      },
    ];

    const yamlFile = path.join(dir, 'clients1.yaml');
    const clientsPath = path.join(dir, 'clients');
    fs.writeFileSync(yamlFile, yaml);
    fs.ensureDirSync(clientsPath);
    fs.writeFileSync(
      path.join(clientsPath, 'customLoginClient_custom_login_page.html'),
      'html code ##appType## @@appType@@'
    );

    const config = {
      AUTH0_INPUT_FILE: yamlFile,
      AUTH0_KEYWORD_REPLACE_MAPPINGS: { appType: 'spa' },
    };
    const context = new Context(config, mockMgmtClient());
    await context.loadAssetsFromLocal();

    expect(context.assets.clients).to.deep.equal(target);
  });

  it('should correctly load custom_login_page when AUTH0_INPUT_FILE is a relative path (regression #1475)', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clients-relative');
    cleanThenMkdir(dir);

    const yaml = `
    clients:
      - name: "customLoginClient"
        app_type: "spa"
        custom_login_page: "./customLoginClient_custom_login_page.html"
    `;

    const yamlFile = path.join(dir, 'clients.yaml');
    const clientsPath = path.join(dir, 'clients');
    fs.writeFileSync(yamlFile, yaml);
    fs.ensureDirSync(clientsPath);
    fs.writeFileSync(
      path.join(clientsPath, 'customLoginClient_custom_login_page.html'),
      'html code'
    );

    // Use a relative AUTH0_INPUT_FILE to trigger the double-resolution bug in the old code.
    const relativeYamlFile = path.relative(process.cwd(), yamlFile);
    const config = { AUTH0_INPUT_FILE: relativeYamlFile };
    const context = new Context(config, mockMgmtClient());
    await context.loadAssetsFromLocal();

    const client = context.assets.clients.find((c) => c.name === 'customLoginClient');
    expect(client.custom_login_page).to.equal('html code');
  });

  it('should throw when custom_login_page path resolves outside the config directory', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clients-traversal-warn');
    cleanThenMkdir(dir);

    // "../../outside-login.html" from inside clients/ escapes the config root.
    const outsideFile = path.join(testDataDir, 'yaml', 'outside-login.html');
    fs.writeFileSync(outsideFile, 'outside content');

    const yaml = `
    clients:
      - name: "traversalClient"
        app_type: "spa"
        custom_login_page: "../../outside-login.html"
    `;

    const yamlFile = path.join(dir, 'clients.yaml');
    const clientsPath = path.join(dir, 'clients');
    fs.writeFileSync(yamlFile, yaml);
    fs.ensureDirSync(clientsPath);

    const config = { AUTH0_INPUT_FILE: yamlFile };
    const context = new Context(config, mockMgmtClient());
    try {
      await expect(context.loadAssetsFromLocal()).to.be.rejectedWith('Path traversal blocked');
    } finally {
      fs.removeSync(outsideFile);
    }
  });

  it('should dump clients', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clientsDump');
    cleanThenMkdir(dir);
    const context = new Context(
      { AUTH0_INPUT_FILE: path.join(dir, './test.yml') },
      mockMgmtClient()
    );

    const clients = [
      { name: 'someClient', app_type: 'spa' },
      {
        name: 'customLoginClient',
        app_type: 'spa',
        custom_login_page: 'html code',
        session_transfer: {
          can_create_session_transfer_token: false,
          enforce_cascade_revocation: false,
          enforce_device_binding: 'none',
          allowed_authentication_methods: ['cookie', 'query'],
          allow_refresh_token: false,
          enforce_online_refresh_tokens: false,
        },
      },
    ];

    const target = [
      { name: 'someClient', app_type: 'spa' },
      {
        name: 'customLoginClient',
        app_type: 'spa',
        custom_login_page: './customLoginClient_custom_login_page.html',
        session_transfer: {
          can_create_session_transfer_token: false,
          enforce_cascade_revocation: false,
          enforce_device_binding: 'none',
          allowed_authentication_methods: ['cookie', 'query'],
          allow_refresh_token: false,
          enforce_online_refresh_tokens: false,
        },
      },
    ];

    context.assets.clients = clients;

    const dumped = await handler.dump(context);
    const clientsFolder = path.join(dir, 'clients');

    expect(dumped).to.deep.equal({ clients: target });
    expect(
      fs.readFileSync(path.join(clientsFolder, 'customLoginClient_custom_login_page.html'), 'utf8')
    ).to.deep.equal('html code');
  });

  it('should not dump excluded clients', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clientsDumpExclude');
    cleanThenMkdir(dir);
    const context = new Context(
      { AUTH0_INPUT_FILE: path.join(dir, './test.yml') },
      mockMgmtClient()
    );

    context.assets.clients = [
      { name: 'includedClient', app_type: 'spa' },
      { name: 'excludedClient', app_type: 'spa' },
    ];
    context.assets.exclude = { clients: ['excludedClient'] };

    const dumped = await handler.dump(context);

    expect(dumped.clients).to.have.length(1);
    expect(dumped.clients[0].name).to.equal('includedClient');
  });

  it('should process clients with async_approval_notification_channels', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clientsWithChannels');
    cleanThenMkdir(dir);

    const yaml = `
    clients:
      -
        name: "cibaClient"
        app_type: "spa"
        async_approval_notification_channels: ['guardian-push', 'email']
      -
        name: "emailOnlyClient"
        app_type: "native"
        async_approval_notification_channels: @@channels@@
    `;

    const target = [
      {
        name: 'cibaClient',
        app_type: 'spa',
        async_approval_notification_channels: ['guardian-push', 'email'],
      },
      {
        name: 'emailOnlyClient',
        app_type: 'native',
        async_approval_notification_channels: ['email'],
      },
    ];

    const yamlFile = path.join(dir, 'clients.yaml');
    fs.writeFileSync(yamlFile, yaml);

    const config = {
      AUTH0_INPUT_FILE: yamlFile,
      AUTH0_KEYWORD_REPLACE_MAPPINGS: { channels: ['email'] },
    };
    const context = new Context(config, mockMgmtClient());
    await context.loadAssetsFromLocal();

    expect(context.assets.clients).to.deep.equal(target);
  });

  it('should dump clients with async_approval_notification_channels', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clientsChannelsDump');
    cleanThenMkdir(dir);
    const context = new Context(
      { AUTH0_INPUT_FILE: path.join(dir, './test.yml') },
      mockMgmtClient()
    );

    const clients = [
      {
        name: 'cibaClient',
        app_type: 'spa',
        async_approval_notification_channels: ['email', 'guardian-push'],
      },
      {
        name: 'standardClient',
        app_type: 'native',
      },
    ];

    const target = [
      {
        name: 'cibaClient',
        app_type: 'spa',
        async_approval_notification_channels: ['email', 'guardian-push'],
      },
      {
        name: 'standardClient',
        app_type: 'native',
      },
    ];

    context.assets.clients = clients;

    const dumped = await handler.dump(context);

    expect(dumped).to.deep.equal({ clients: target });
  });

  it('should dump clients with express_configuration', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());

    context.assets.clients = [
      {
        name: 'someClient',
        app_type: 'regular_web',
        express_configuration: {
          user_attribute_profile_id: 'uap_123',
          connection_profile_id: 'cp_123',
          okta_oin_client_id: 'client_123',
          okta_oin_listing_url: 'https://www.okta.com/integrations/my-app/',
        },
      },
      {
        client_id: 'client_123',
        name: 'My OIN Client',
      },
    ];

    context.assets.userAttributeProfiles = [{ id: 'uap_123', name: 'My User Attribute Profile' }];

    context.assets.connectionProfiles = [{ id: 'cp_123', name: 'My Connection Profile' }];

    const dumped = await handler.dump(context);

    expect(dumped.clients[0]).to.deep.equal({
      name: 'someClient',
      app_type: 'regular_web',
      express_configuration: {
        user_attribute_profile_id: 'My User Attribute Profile',
        connection_profile_id: 'My Connection Profile',
        okta_oin_client_id: 'My OIN Client',
        okta_oin_listing_url: 'https://www.okta.com/integrations/my-app/',
      },
    });
  });

  it('should dump clients with my_organization_configuration', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());

    context.assets.clients = [
      {
        name: 'someClient',
        app_type: 'regular_web',
        my_organization_configuration: {
          user_attribute_profile_id: 'uap_123',
          connection_profile_id: 'cp_123',
          invitation_landing_client_id: 'cli_abc',
          allowed_strategies: ['okta', 'samlp'],
          connection_deletion_behavior: 'allow_if_empty',
        },
      },
      {
        name: 'someClientUnknownInvitation',
        app_type: 'regular_web',
        my_organization_configuration: {
          invitation_landing_client_id: 'cli_unknown',
          allowed_strategies: ['okta'],
          connection_deletion_behavior: 'allow_if_empty',
        },
      },
      {
        client_id: 'cli_abc',
        name: 'My Invitation Landing Client',
      },
    ];

    context.assets.userAttributeProfiles = [{ id: 'uap_123', name: 'My User Attribute Profile' }];
    context.assets.connectionProfiles = [{ id: 'cp_123', name: 'My Connection Profile' }];

    const dumped = await handler.dump(context);

    expect(dumped.clients[0]).to.deep.equal({
      name: 'someClient',
      app_type: 'regular_web',
      my_organization_configuration: {
        user_attribute_profile_id: 'My User Attribute Profile',
        connection_profile_id: 'My Connection Profile',
        invitation_landing_client_id: 'My Invitation Landing Client',
        allowed_strategies: ['okta', 'samlp'],
        connection_deletion_behavior: 'allow_if_empty',
      },
    });

    expect(dumped.clients[1].my_organization_configuration.invitation_landing_client_id).to.equal(
      'cli_unknown'
    );
  });

  it('should dump clients with app_type express_configuration and filter fields', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());

    context.assets.clients = [
      {
        name: 'someExpressClient',
        app_type: 'express_configuration',
        client_authentication_methods: {},
        organization_require_behavior: 'no_prompt',
        some_other_field: 'should be removed',
      },
    ];

    const dumped = await handler.dump(context);

    expect(dumped.clients[0]).to.deep.equal({
      name: 'someExpressClient',
      app_type: 'express_configuration',
      client_authentication_methods: {},
      organization_require_behavior: 'no_prompt',
    });
  });

  it('should dump workload_federation clients with the issuer exported by URL', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());

    context.assets.workloadIdentityIssuers = [
      { id: 'wii_github', issuer: 'https://token.actions.githubusercontent.com' },
    ];
    context.assets.clients = [
      {
        name: 'workloadClient',
        client_authentication_methods: {
          workload_federation: {
            issuer_id: 'wii_github',
            rules: [{ claim: 'repository', pattern: 'acme/*' }],
          },
        },
      },
      {
        name: 'unknownIssuerClient',
        client_authentication_methods: { workload_federation: { issuer_id: 'wii_unknown' } },
      },
      { name: 'emptyWorkloadClient', client_authentication_methods: { workload_federation: {} } },
    ];

    const dumped = await handler.dump(context);

    expect(dumped.clients[0].client_authentication_methods).to.deep.equal({
      workload_federation: {
        issuer_id: 'https://token.actions.githubusercontent.com',
        rules: [{ claim: 'repository', pattern: 'acme/*' }],
      },
    });
    expect(dumped.clients[1].client_authentication_methods.workload_federation.issuer_id).to.equal(
      'wii_unknown'
    );
    expect(dumped.clients[2].client_authentication_methods).to.deep.equal({
      workload_federation: {},
    });
  });

  const workloadClient = () => ({
    name: 'workloadClient',
    client_authentication_methods: { workload_federation: { issuer_id: 'wii_github' } },
  });

  it('should list the issuers to export the issuer by URL when they were not loaded', async () => {
    const mgmt = mockMgmtClient();
    mgmt.workloadIdentityIssuers.list = (params) =>
      mockPagedData(params, 'workload_identity_issuers', [
        { id: 'wii_github', issuer: 'https://token.actions.githubusercontent.com' },
      ]);
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mgmt);
    context.assets.clients = [workloadClient()];

    const dumped = await handler.dump(context);

    expect(dumped.clients[0].client_authentication_methods.workload_federation.issuer_id).to.equal(
      'https://token.actions.githubusercontent.com'
    );
  });

  it('should keep the issuer id when the issuers cannot be listed', async () => {
    const mgmt = mockMgmtClient();
    mgmt.workloadIdentityIssuers.list = () =>
      Promise.reject(Object.assign(new Error('Insufficient scope'), { statusCode: 403 }));
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mgmt);
    context.assets.clients = [workloadClient()];

    const dumped = await handler.dump(context);

    expect(dumped.clients[0].client_authentication_methods.workload_federation.issuer_id).to.equal(
      'wii_github'
    );
  });

  it('should process clients with token_exchange', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clientsWithTokenExchange');
    cleanThenMkdir(dir);

    const yaml = `
    clients:
      -
        name: "tokenExchangeClient"
        app_type: "spa"
        token_exchange:
          allow_any_profile_of_type: ['custom_authentication']
      -
        name: "regularClient"
        app_type: "native"
    `;

    const target = [
      {
        name: 'tokenExchangeClient',
        app_type: 'spa',
        token_exchange: {
          allow_any_profile_of_type: ['custom_authentication'],
        },
      },
      {
        name: 'regularClient',
        app_type: 'native',
      },
    ];

    const yamlFile = path.join(dir, 'clients.yaml');
    fs.writeFileSync(yamlFile, yaml);

    const config = {
      AUTH0_INPUT_FILE: yamlFile,
    };
    const context = new Context(config, mockMgmtClient());
    await context.loadAssetsFromLocal();

    expect(context.assets.clients).to.deep.equal(target);
  });

  it('should process clients with oidc_logout', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clientsWithOidcLogout');
    cleanThenMkdir(dir);

    const yaml = `
    clients:
      -
        name: "oidcLogoutClient"
        app_type: "regular_web"
        oidc_logout:
          backchannel_logout_urls: ['https://example.com/logout']
          backchannel_logout_initiators:
            mode: 'custom'
            selected_initiators: ['rp-logout', 'idp-logout']
          backchannel_logout_session_metadata:
            include: true
      -
        name: "simpleClient"
        app_type: "spa"
    `;

    const target = [
      {
        name: 'oidcLogoutClient',
        app_type: 'regular_web',
        oidc_logout: {
          backchannel_logout_urls: ['https://example.com/logout'],
          backchannel_logout_initiators: {
            mode: 'custom',
            selected_initiators: ['rp-logout', 'idp-logout'],
          },
          backchannel_logout_session_metadata: {
            include: true,
          },
        },
      },
      {
        name: 'simpleClient',
        app_type: 'spa',
      },
    ];

    const yamlFile = path.join(dir, 'clients.yaml');
    fs.writeFileSync(yamlFile, yaml);

    const config = {
      AUTH0_INPUT_FILE: yamlFile,
    };
    const context = new Context(config, mockMgmtClient());
    await context.loadAssetsFromLocal();

    expect(context.assets.clients).to.deep.equal(target);
  });

  it('should leave the default oidc_support out of the dump and keep a non-default value', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());

    context.assets.clients = [
      {
        name: 'defaultClient',
        is_first_party: true,
        oidc_support: { is_allowed: true, allow_all_scopes: true },
      },
      {
        name: 'strictDefaultClient',
        is_first_party: false,
        third_party_security_mode: 'strict',
        oidc_support: { is_allowed: false },
      },
      {
        name: 'scopedClient',
        is_first_party: true,
        oidc_support: { is_allowed: true, allowed_scopes: ['profile'] },
      },
    ];

    const dumped = await handler.dump(context);

    expect(dumped.clients[0]).to.not.have.property('oidc_support');
    expect(dumped.clients[1]).to.not.have.property('oidc_support');
    expect(dumped.clients[2].oidc_support).to.deep.equal({
      is_allowed: true,
      allowed_scopes: ['profile'],
    });
  });

  it('should process google_account_linking, including keyword replacement and null', async () => {
    const dir = path.join(testDataDir, 'yaml', 'clientsGoogleAccountLinking');
    cleanThenMkdir(dir);

    const yaml = `
    clients:
      -
        name: "linkedClient"
        google_account_linking:
          allow_streamlined_linking: "@@linking@@"
      -
        name: "offClient"
        google_account_linking:
          allow_streamlined_linking: false
      -
        name: "clearedClient"
        google_account_linking:
    `;

    const yamlFile = path.join(dir, 'clients.yaml');
    fs.writeFileSync(yamlFile, yaml);

    const context = new Context(
      { AUTH0_INPUT_FILE: yamlFile, AUTH0_KEYWORD_REPLACE_MAPPINGS: { linking: true } },
      mockMgmtClient()
    );
    await context.loadAssetsFromLocal();

    expect(context.assets.clients).to.deep.equal([
      { name: 'linkedClient', google_account_linking: { allow_streamlined_linking: true } },
      { name: 'offClient', google_account_linking: { allow_streamlined_linking: false } },
      { name: 'clearedClient', google_account_linking: null },
    ]);
  });

  it('should keep google_account_linking in the dump, including false', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());

    context.assets.clients = [
      { name: 'onClient', google_account_linking: { allow_streamlined_linking: true } },
      { name: 'offClient', google_account_linking: { allow_streamlined_linking: false } },
    ];

    const dumped = await handler.dump(context);

    expect(dumped.clients[0].google_account_linking).to.deep.equal({
      allow_streamlined_linking: true,
    });
    expect(dumped.clients[1].google_account_linking).to.deep.equal({
      allow_streamlined_linking: false,
    });
  });
});
