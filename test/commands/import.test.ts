import { expect } from 'chai';
import * as sinon from 'sinon';
import nconf from 'nconf';

import importCMD from '../../src/commands/import';
import * as contextModule from '../../src/context';
import * as toolsModule from '../../src/tools';

describe('#import command dry-run behavior', () => {
  let sandbox: sinon.SinonSandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(contextModule, 'setupContext').resolves({
      assets: {},
      mgmtClient: {},
      loadAssetsFromLocal: sandbox.stub().resolves(),
    } as any);
    sandbox.stub(toolsModule, 'deploy').resolves({} as any);
  });

  afterEach(() => {
    sandbox.restore();
  });

  it('should normalize boolean dry-run to preview', async () => {
    await importCMD({
      _: ['import'],
      input_file: 'tenant.yaml',
      dry_run: true,
      env: false,
    } as any);

    const [, , config] = (toolsModule.deploy as sinon.SinonStub).firstCall.args;
    expect(config('AUTH0_DRY_RUN')).to.equal('preview');
  });

  it('should normalize bare dry-run to preview', async () => {
    await importCMD({
      _: ['import'],
      input_file: 'tenant.yaml',
      dry_run: '',
      env: false,
    } as any);

    const [, , config] = (toolsModule.deploy as sinon.SinonStub).firstCall.args;
    expect(config('AUTH0_DRY_RUN')).to.equal('preview');
  });

  it('should not enable dry-run when the flag is absent', async () => {
    await importCMD({
      _: ['import'],
      input_file: 'tenant.yaml',
      env: false,
    } as any);

    const [, , config] = (toolsModule.deploy as sinon.SinonStub).firstCall.args;
    expect(config('AUTH0_DRY_RUN')).to.equal(undefined);
  });

  it('should reject invalid dry-run values', async () => {
    try {
      await importCMD({
        _: ['import'],
        input_file: 'tenant.yaml',
        dry_run: 'totally-not-a-mode',
        env: false,
      } as any);
      expect.fail('Expected importCMD to reject invalid --dry-run values.');
    } catch (error) {
      expect((error as Error).message).to.equal(
        'Invalid value for --dry-run: totally-not-a-mode. Use --dry-run or --dry-run=preview.'
      );
    }
  });

  it('should require --dry-run when apply is enabled', async () => {
    try {
      await importCMD({
        _: ['import'],
        input_file: 'tenant.yaml',
        apply: true,
        env: false,
      } as any);
      expect.fail('Expected importCMD to reject when --apply is used without --dry-run.');
    } catch (error) {
      expect((error as Error).message).to.equal('--apply must be used with --dry-run.');
    }
  });

  it('should set AUTH0_DRY_RUN_APPLY when apply is enabled', async () => {
    await importCMD({
      _: ['import'],
      input_file: 'tenant.yaml',
      dry_run: true,
      apply: true,
      env: false,
    } as any);

    const [, , config] = (toolsModule.deploy as sinon.SinonStub).firstCall.args;
    expect(config('AUTH0_DRY_RUN_APPLY')).to.equal(true);
  });

  it('should pass both diff destinations through to the deployment', async () => {
    await importCMD({
      input_file: 'tenant.yaml',
      dry_run: true,
      dry_run_diff_file: true,
      dry_run_diff_stdout: true,
      env: false,
    });

    const [, , config] = (toolsModule.deploy as sinon.SinonStub).firstCall.args;
    expect(config('AUTH0_DRY_RUN_DIFF_FILE')).to.equal(true);
    expect(config('AUTH0_DRY_RUN_DIFF_STDOUT')).to.equal(true);
  });

  it('should reject diff file flag without --dry-run before loading config', async () => {
    const loadConfig = sandbox.spy(nconf, 'file');
    try {
      await importCMD({
        input_file: 'tenant.yaml',
        config_file: 'config.json',
        dry_run_diff_file: true,
      });
      expect.fail('Expected importCMD to reject a diff flag without --dry-run.');
    } catch (error) {
      expect((error as Error).message).to.equal('--dry-run-diff-file must be used with --dry-run.');
    }
    sinon.assert.notCalled(loadConfig);
    sinon.assert.notCalled(contextModule.setupContext as sinon.SinonStub);
  });

  it('should reject stdout diff output without --dry-run before loading config', async () => {
    const loadConfig = sandbox.spy(nconf, 'file');
    try {
      await importCMD({
        input_file: 'tenant.yaml',
        config_file: 'config.json',
        dry_run_diff_stdout: true,
      });
      expect.fail('Expected importCMD to reject stdout diff output without --dry-run.');
    } catch (error) {
      expect((error as Error).message).to.equal(
        '--dry-run-diff-stdout must be used with --dry-run.'
      );
    }
    sinon.assert.notCalled(loadConfig);
    sinon.assert.notCalled(contextModule.setupContext as sinon.SinonStub);
  });

  it('should reject stdout diff output with interactive dry run', async () => {
    try {
      await importCMD({
        input_file: 'tenant.yaml',
        dry_run: true,
        interactive: true,
        dry_run_diff_stdout: true,
      });
      expect.fail('Expected interactive and stdout diff output to be rejected.');
    } catch (error) {
      expect((error as Error).message).to.equal(
        '--interactive and --dry-run-diff-stdout cannot be used together.'
      );
    }
    sinon.assert.notCalled(contextModule.setupContext as sinon.SinonStub);
  });

  it('should reject file diff output with interactive dry run', async () => {
    try {
      await importCMD({
        input_file: 'tenant.yaml',
        dry_run: true,
        interactive: true,
        dry_run_diff_file: true,
      });
      expect.fail('Expected interactive and file diff output to be rejected.');
    } catch (error) {
      expect((error as Error).message).to.equal(
        '--interactive and --dry-run-diff-file cannot be used together.'
      );
    }
    sinon.assert.notCalled(contextModule.setupContext as sinon.SinonStub);
  });
});
