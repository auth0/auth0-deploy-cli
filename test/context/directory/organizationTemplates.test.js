import path from 'path';
import { expect } from 'chai';
import { constants } from '../../../src/tools';
import Context from '../../../src/context/directory';
import handler from '../../../src/context/directory/handlers/organizationTemplates';
import { loadJSON } from '../../../src/utils';
import { cleanThenMkdir, testDataDir, createDir, mockMgmtClient } from '../../utils';

describe('#directory context organizationTemplates', () => {
  it('should process organizationTemplates with keyword replacement', async () => {
    const files = {
      [constants.ORGANIZATION_TEMPLATES_DIRECTORY]: {
        'Default Template.json': `{
          "name": "Default Template",
          "is_default": true,
          "organization_deletion_behavior": "allow_if_empty",
          "enforce_permission_ceiling": true,
          "enforce_self_assignment_restriction": false,
          "invitation_landing_client_id": "##INVITE_APP##",
          "allowed_strategies": @@STRATEGIES@@
        }`,
      },
    };

    const repoDir = path.join(testDataDir, 'directory', 'organizationTemplates1');
    createDir(repoDir, files);

    const config = {
      AUTH0_INPUT_FILE: repoDir,
      AUTH0_KEYWORD_REPLACE_MAPPINGS: { INVITE_APP: 'Invite App', STRATEGIES: ['okta', 'samlp'] },
    };
    const context = new Context(config, mockMgmtClient());
    await context.loadAssetsFromLocal();

    expect(context.assets.organizationTemplates).to.deep.equal([
      {
        name: 'Default Template',
        is_default: true,
        organization_deletion_behavior: 'allow_if_empty',
        enforce_permission_ceiling: true,
        enforce_self_assignment_restriction: false,
        invitation_landing_client_id: 'Invite App',
        allowed_strategies: ['okta', 'samlp'],
      },
    ]);
  });

  it('should return null when the folder does not exist', async () => {
    const repoDir = path.join(testDataDir, 'directory', 'organizationTemplatesEmpty');
    cleanThenMkdir(repoDir);
    const context = new Context({ AUTH0_INPUT_FILE: repoDir }, mockMgmtClient());
    await context.loadAssetsFromLocal();

    expect(context.assets.organizationTemplates).to.equal(null);
  });

  it('should dump organizationTemplates without read-only fields', async () => {
    const dir = path.join(testDataDir, 'directory', 'organizationTemplatesDump');
    cleanThenMkdir(dir);
    const context = new Context({ AUTH0_INPUT_FILE: dir }, mockMgmtClient());

    context.assets.organizationTemplates = [
      {
        id: 'ort_1',
        name: 'Default Template',
        connection_profile_id: 'Enterprise Profile',
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
    ];

    await handler.dump(context);
    const templatesFolder = path.join(dir, constants.ORGANIZATION_TEMPLATES_DIRECTORY);

    expect(loadJSON(path.join(templatesFolder, 'Default Template.json'))).to.deep.equal({
      name: 'Default Template',
      connection_profile_id: 'Enterprise Profile',
    });
  });
});
