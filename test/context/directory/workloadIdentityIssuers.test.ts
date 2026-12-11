import path from 'path';
import { expect } from 'chai';
import fs from 'fs-extra';
import { ManagementClient } from 'auth0';

import Context from '../../../src/context/directory';
import handler from '../../../src/context/directory/handlers/workloadIdentityIssuers';
import { constants } from '../../../src/tools';
import { loadJSON } from '../../../src/utils';
import { cleanThenMkdir, mockMgmtClient, mockPagedData, testDataDir } from '../../utils';
import { Config } from '../../../src/types';
import Auth0 from '../../../src/tools/auth0';

// AUTH0_EXCLUDED listing every handler type but the given ones (it cannot be combined with
// AUTH0_INCLUDED_ONLY), so the dump does not run the handlers the mock does not serve.
const excludeAllBut = (keep: string[]): string[] =>
  new Auth0(mockMgmtClient() as any, {} as any, () => undefined).handlers
    .map((h) => h.type)
    .filter((type) => !keep.includes(type));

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
  it('should not let issuers whose URLs sanitize to the same name overwrite each other', async () => {
    const dir = path.join(testDataDir, 'directory', 'workloadIdentityIssuers-collision');
    cleanThenMkdir(dir);
    const underscore = { issuer: 'https://a.com/b_c', jwks_uri: 'https://a.com/keys1' };
    const slash = { issuer: 'https://a.com/b/c', jwks_uri: 'https://a.com/keys2' };
    const other = { issuer: 'https://gitlab.com', jwks_uri: 'https://gitlab.com/keys' };
    const folder = path.join(dir, constants.WORKLOAD_IDENTITY_ISSUERS_DIRECTORY);

    const dumpNames = async (issuers) => {
      const context = new Context(
        { AUTH0_INPUT_FILE: dir } as Config,
        mockMgmtClient() as unknown as ManagementClient
      );
      context.assets.workloadIdentityIssuers = issuers;
      await handler.dump(context);
      return fs.readdirSync(folder).sort();
    };

    const names = await dumpNames([underscore, slash, other]);

    expect(names).to.have.length(3);
    expect(names).to.include('gitlab.com.json');
    const colliding = names.filter((name) => name !== 'gitlab.com.json');
    colliding.forEach((name) => expect(name).to.match(/^a\.com_b_c_[0-9a-f]{8}\.json$/));
    expect(
      colliding.map((name) => loadJSON(path.join(folder, name), {}).issuer).sort()
    ).to.deep.equal([slash.issuer, underscore.issuer].sort());

    // The names do not depend on the order the API lists the issuers in
    expect(await dumpNames([other, slash, underscore])).to.deep.equal(names);
  });

  it('should export the issuer of a client by URL when dumping through the context', async () => {
    const dir = path.join(testDataDir, 'directory', 'workloadIdentityIssuers-context-dump');
    cleanThenMkdir(dir);
    const mgmt: any = mockMgmtClient();
    let issuerListCalls = 0;
    mgmt.workloadIdentityIssuers.list = (params) => {
      issuerListCalls += 1;
      return mockPagedData(params, 'workload_identity_issuers', [{ ...github, id: 'wii_github' }]);
    };
    mgmt.clients.list = (params) =>
      mockPagedData(params, 'clients', [
        {
          name: 'Workload Client',
          client_id: 'cli_workload',
          client_authentication_methods: { workload_federation: { issuer_id: 'wii_github' } },
        },
      ]);
    const context = new Context(
      {
        AUTH0_INPUT_FILE: dir,
        AUTH0_INCLUDED_ONLY: ['clients', 'workloadIdentityIssuers'],
      } as Config,
      mgmt as ManagementClient
    );

    await context.dump();

    const client = loadJSON(
      path.join(dir, constants.CLIENTS_DIRECTORY, 'Workload Client.json'),
      {}
    );
    expect(client.client_authentication_methods.workload_federation.issuer_id).to.equal(
      github.issuer
    );
    expect(client).to.not.have.property('client_id');
    // The issuers loaded for the export are reused, not listed again for the clients
    expect(issuerListCalls).to.equal(1);
    expect(
      fs.existsSync(
        path.join(
          dir,
          constants.WORKLOAD_IDENTITY_ISSUERS_DIRECTORY,
          'token.actions.githubusercontent.com.json'
        )
      )
    ).to.equal(true);
  });
  [
    ['AUTH0_INCLUDED_ONLY without the issuers', { AUTH0_INCLUDED_ONLY: ['clients'] }],
    ['AUTH0_EXCLUDED with the issuers', { AUTH0_EXCLUDED: excludeAllBut(['clients']) }],
  ].forEach(([label, extraConfig]) => {
    it(`should export the issuer of a client by URL with ${label}`, async () => {
      const dir = path.join(testDataDir, 'directory', 'workloadIdentityIssuers-not-exported');
      cleanThenMkdir(dir);
      const mgmt: any = mockMgmtClient();
      mgmt.workloadIdentityIssuers.list = (params) =>
        mockPagedData(params, 'workload_identity_issuers', [{ ...github, id: 'wii_github' }]);
      mgmt.clients.list = (params) =>
        mockPagedData(params, 'clients', [
          {
            name: 'Workload Client',
            client_id: 'cli_workload',
            client_authentication_methods: { workload_federation: { issuer_id: 'wii_github' } },
          },
        ]);
      const context = new Context(
        { AUTH0_INPUT_FILE: dir, ...extraConfig } as Config,
        mgmt as ManagementClient
      );

      await context.dump();

      const client = loadJSON(
        path.join(dir, constants.CLIENTS_DIRECTORY, 'Workload Client.json'),
        {}
      );
      expect(client.client_authentication_methods.workload_federation.issuer_id).to.equal(
        github.issuer
      );
      expect(fs.existsSync(path.join(dir, constants.WORKLOAD_IDENTITY_ISSUERS_DIRECTORY))).to.equal(
        false
      );
    });
  });
});
