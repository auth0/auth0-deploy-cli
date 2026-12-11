import path from 'path';
import fs from 'fs-extra';
import { expect } from 'chai';
import jsYaml from 'js-yaml';
import { ManagementClient } from 'auth0';

import Context from '../../../src/context/yaml';
import handler from '../../../src/context/yaml/handlers/workloadIdentityIssuers';
import { cleanThenMkdir, testDataDir, mockMgmtClient, mockPagedData } from '../../utils';
import { Config } from '../../../src/types';
import Auth0 from '../../../src/tools/auth0';

// AUTH0_EXCLUDED listing every handler type but the given ones (it cannot be combined with
// AUTH0_INCLUDED_ONLY), so the dump does not run the handlers the mock does not serve.
const excludeAllBut = (keep: string[]): string[] =>
  new Auth0(mockMgmtClient() as any, {} as any, () => undefined).handlers
    .map((h) => h.type)
    .filter((type) => !keep.includes(type));

describe('#YAML context workloadIdentityIssuers', () => {
  it('should process workloadIdentityIssuers', async () => {
    const dir = path.join(testDataDir, 'yaml', 'workloadIdentityIssuers');
    cleanThenMkdir(dir);

    const yaml = `
    workloadIdentityIssuers:
      -
        display_name: 'GitHub Actions'
        issuer: 'https://token.actions.githubusercontent.com'
        jwks_uri: 'https://token.actions.githubusercontent.com/.well-known/jwks'
        mappings:
          -
            source_claim: 'sub'
            target_claim: 'subject'
          -
            source_claim: 'repository'
            target_claim: 'repository'
    `;
    const yamlFile = path.join(dir, 'workloadIdentityIssuers.yaml');
    fs.writeFileSync(yamlFile, yaml);

    const config = { AUTH0_INPUT_FILE: yamlFile } as Config;
    const context = new Context(config, mockMgmtClient() as unknown as ManagementClient);
    await context.loadAssetsFromLocal();

    expect(context.assets.workloadIdentityIssuers).to.deep.equal([
      {
        display_name: 'GitHub Actions',
        issuer: 'https://token.actions.githubusercontent.com',
        jwks_uri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
        mappings: [
          { source_claim: 'sub', target_claim: 'subject' },
          { source_claim: 'repository', target_claim: 'repository' },
        ],
      },
    ]);
  });

  it('should dump workloadIdentityIssuers without id and timestamps', async () => {
    const context = new Context(
      { AUTH0_INPUT_FILE: './test.yml' } as Config,
      mockMgmtClient() as unknown as ManagementClient
    );
    context.assets.workloadIdentityIssuers = [
      {
        id: 'wii_github',
        issuer: 'https://token.actions.githubusercontent.com',
        jwks_uri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
        mappings: [{ source_claim: 'sub', target_claim: 'subject' }],
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
    ];

    const dumped = await handler.dump(context);

    expect(dumped).to.deep.equal({
      workloadIdentityIssuers: [
        {
          issuer: 'https://token.actions.githubusercontent.com',
          jwks_uri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
          mappings: [{ source_claim: 'sub', target_claim: 'subject' }],
        },
      ],
    });
  });

  it('should dump workloadIdentityIssuers sorted by issuer URL', async () => {
    const context = new Context(
      { AUTH0_INPUT_FILE: './test.yml' } as Config,
      mockMgmtClient() as unknown as ManagementClient
    );
    context.assets.workloadIdentityIssuers = [
      { id: 'wii_2', issuer: 'https://gitlab.com', jwks_uri: 'https://gitlab.com/keys' },
      { id: 'wii_1', issuer: 'https://circleci.com', jwks_uri: 'https://circleci.com/keys' },
      {
        id: 'wii_3',
        issuer: 'https://token.actions.githubusercontent.com',
        jwks_uri: 'https://t/k',
      },
    ];

    const dumped = await handler.dump(context);

    expect(dumped.workloadIdentityIssuers!.map((i) => i.issuer)).to.deep.equal([
      'https://circleci.com',
      'https://gitlab.com',
      'https://token.actions.githubusercontent.com',
    ]);
  });

  it('should skip when there are no workloadIdentityIssuers', async () => {
    const context = new Context(
      { AUTH0_INPUT_FILE: './test.yml' } as Config,
      mockMgmtClient() as unknown as ManagementClient
    );
    context.assets.workloadIdentityIssuers = null;

    expect(await handler.dump(context)).to.deep.equal({ workloadIdentityIssuers: null });
    expect(await handler.parse(context)).to.deep.equal({ workloadIdentityIssuers: null });
  });
  [
    ['AUTH0_INCLUDED_ONLY without the issuers', { AUTH0_INCLUDED_ONLY: ['clients'] }],
    ['AUTH0_EXCLUDED with the issuers', { AUTH0_EXCLUDED: excludeAllBut(['clients']) }],
  ].forEach(([label, extraConfig]) => {
    it(`should export the issuer of a client by URL with ${label}`, async () => {
      const dir = path.join(testDataDir, 'yaml', 'workloadIdentityIssuers-not-exported');
      cleanThenMkdir(dir);
      const tenantFile = path.join(dir, 'tenant.yml');
      const mgmt: any = mockMgmtClient();
      mgmt.workloadIdentityIssuers.list = (params) =>
        mockPagedData(params, 'workload_identity_issuers', [
          { id: 'wii_github', issuer: 'https://token.actions.githubusercontent.com' },
        ]);
      mgmt.clients.list = (params) =>
        mockPagedData(params, 'clients', [
          {
            name: 'Workload Client',
            client_id: 'cli_workload',
            client_authentication_methods: { workload_federation: { issuer_id: 'wii_github' } },
          },
        ]);
      const context = new Context(
        { AUTH0_INPUT_FILE: tenantFile, ...extraConfig } as Config,
        mgmt as ManagementClient
      );

      await context.dump();

      const dumped: any = jsYaml.load(fs.readFileSync(tenantFile, 'utf8'));
      expect(
        dumped.clients[0].client_authentication_methods.workload_federation.issuer_id
      ).to.equal('https://token.actions.githubusercontent.com');
      expect(dumped).to.not.have.property('workloadIdentityIssuers');
    });
  });
});
