import path from 'path';
import fs from 'fs-extra';
import { expect } from 'chai';
import { ManagementClient } from 'auth0';

import Context from '../../../src/context/yaml';
import handler from '../../../src/context/yaml/handlers/workloadIdentityIssuers';
import { cleanThenMkdir, testDataDir, mockMgmtClient } from '../../utils';
import { Config } from '../../../src/types';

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

  it('should skip when there are no workloadIdentityIssuers', async () => {
    const context = new Context(
      { AUTH0_INPUT_FILE: './test.yml' } as Config,
      mockMgmtClient() as unknown as ManagementClient
    );
    context.assets.workloadIdentityIssuers = null;

    expect(await handler.dump(context)).to.deep.equal({ workloadIdentityIssuers: null });
    expect(await handler.parse(context)).to.deep.equal({ workloadIdentityIssuers: null });
  });
});
