import path from 'path';
import { expect } from 'chai';
import fs from 'fs-extra';
import { ManagementClient } from 'auth0';

import Context from '../../../src/context/directory';
import handler from '../../../src/context/directory/handlers/workloadIdentityIssuers';
import { constants } from '../../../src/tools';
import { loadJSON } from '../../../src/utils';
import { cleanThenMkdir, mockMgmtClient, testDataDir } from '../../utils';
import { Config } from '../../../src/types';

const github = {
  issuer: 'https://token.actions.githubusercontent.com',
  jwks_uri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
  mappings: [{ source_claim: 'sub', target_claim: 'subject' }],
};

describe('#directory context workloadIdentityIssuers', () => {
  it('should process workloadIdentityIssuers', async () => {
    const dir = path.join(testDataDir, 'directory', 'workloadIdentityIssuers-process');
    cleanThenMkdir(dir);
    const folder = path.join(dir, constants.WORKLOAD_IDENTITY_ISSUERS_DIRECTORY);
    cleanThenMkdir(folder);
    fs.writeFileSync(path.join(folder, 'github.json'), JSON.stringify(github, null, 2));

    const config = { AUTH0_INPUT_FILE: dir } as Config;
    const context = new Context(config, mockMgmtClient() as unknown as ManagementClient);
    await context.loadAssetsFromLocal();

    expect(context.assets.workloadIdentityIssuers).to.deep.equal([github]);
  });

  it('should skip when the directory does not exist', async () => {
    const dir = path.join(testDataDir, 'directory', 'workloadIdentityIssuers-missing');
    cleanThenMkdir(dir);

    const config = { AUTH0_INPUT_FILE: dir } as Config;
    const context = new Context(config, mockMgmtClient() as unknown as ManagementClient);
    await context.loadAssetsFromLocal();

    expect(context.assets.workloadIdentityIssuers).to.equal(null);
  });

  it('should dump workloadIdentityIssuers by issuer URL without id and timestamps', async () => {
    const dir = path.join(testDataDir, 'directory', 'workloadIdentityIssuers-dump');
    cleanThenMkdir(dir);
    const context = new Context(
      { AUTH0_INPUT_FILE: dir } as Config,
      mockMgmtClient() as unknown as ManagementClient
    );
    context.assets.workloadIdentityIssuers = [
      {
        ...github,
        id: 'wii_github',
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
      { issuer: 'https://gitlab.com/', jwks_uri: 'https://gitlab.com/keys', mappings: [] },
    ];

    await handler.dump(context);

    const folder = path.join(dir, constants.WORKLOAD_IDENTITY_ISSUERS_DIRECTORY);
    expect(fs.readdirSync(folder).sort()).to.deep.equal([
      'gitlab.com_.json',
      'token.actions.githubusercontent.com.json',
    ]);
    expect(
      loadJSON(path.join(folder, 'token.actions.githubusercontent.com.json'), {})
    ).to.deep.equal(github);
  });

  it('should remove files of issuers that are no longer on the tenant', async () => {
    const dir = path.join(testDataDir, 'directory', 'workloadIdentityIssuers-stale');
    cleanThenMkdir(dir);
    const folder = path.join(dir, constants.WORKLOAD_IDENTITY_ISSUERS_DIRECTORY);
    cleanThenMkdir(folder);
    fs.writeFileSync(path.join(folder, 'gone.example.com.json'), '{}');
    fs.writeFileSync(path.join(folder, 'notes.txt'), 'keep');

    const context = new Context(
      { AUTH0_INPUT_FILE: dir } as Config,
      mockMgmtClient() as unknown as ManagementClient
    );
    context.assets.workloadIdentityIssuers = [github];

    await handler.dump(context);

    expect(fs.readdirSync(folder).sort()).to.deep.equal([
      'notes.txt',
      'token.actions.githubusercontent.com.json',
    ]);
  });
});
