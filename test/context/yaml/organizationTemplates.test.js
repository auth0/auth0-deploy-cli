import path from 'path';
import fs from 'fs-extra';
import { expect } from 'chai';
import Context from '../../../src/context/yaml';
import handler from '../../../src/context/yaml/handlers/organizationTemplates';
import { cleanThenMkdir, testDataDir, mockMgmtClient } from '../../utils';

describe('#YAML context organizationTemplates', () => {
  it('should process organizationTemplates with keyword replacement', async () => {
    const dir = path.join(testDataDir, 'yaml', 'organizationTemplates');
    cleanThenMkdir(dir);

    const yaml = `
    organizationTemplates:
      - name: "Default Template"
        is_default: true
        organization_deletion_behavior: allow
        enforce_permission_ceiling: false
        enforce_self_assignment_restriction: true
        connection_profile_id: "##PROFILE##"
        admin_roles_assignment: @@ADMIN_ROLES@@
    `;
    const yamlFile = path.join(dir, 'tenant.yaml');
    fs.writeFileSync(yamlFile, yaml);

    const config = {
      AUTH0_INPUT_FILE: yamlFile,
      AUTH0_KEYWORD_REPLACE_MAPPINGS: { PROFILE: 'Enterprise Profile', ADMIN_ROLES: ['Org Admin'] },
    };
    const context = new Context(config, mockMgmtClient());
    await context.loadAssetsFromLocal();

    expect(context.assets.organizationTemplates).to.deep.equal([
      {
        name: 'Default Template',
        is_default: true,
        organization_deletion_behavior: 'allow',
        enforce_permission_ceiling: false,
        enforce_self_assignment_restriction: true,
        connection_profile_id: 'Enterprise Profile',
        admin_roles_assignment: ['Org Admin'],
      },
    ]);
  });

  it('should dump organizationTemplates without read-only fields', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yaml' }, mockMgmtClient());
    context.assets.organizationTemplates = [
      {
        id: 'ort_1',
        name: 'Default Template',
        is_default: false,
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
    ];

    const dumped = await handler.dump(context);
    expect(dumped).to.deep.equal({
      organizationTemplates: [{ name: 'Default Template', is_default: false }],
    });
  });

  it('should return null when organizationTemplates is not set', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yaml' }, mockMgmtClient());
    const dumped = await handler.dump(context);
    expect(dumped).to.deep.equal({ organizationTemplates: null });
  });
});
