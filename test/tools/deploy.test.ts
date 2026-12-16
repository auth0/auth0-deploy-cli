import { expect } from 'chai';
import * as sinon from 'sinon';
import { expect } from 'chai';

import { configFactory } from '../../src/configFactory';
import deploy from '../../src/tools/deploy';
import Auth0 from '../../src/tools/auth0';

describe('#tools deploy dry-run modes', () => {
  let sandbox: sinon.SinonSandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
  });

  function buildConfig(values: Record<string, any> = {}) {
    const config = configFactory();
    config.setProvider((key) => values[key as string]);
    return config;
  }

  it('should add up the counters of handlers that share a type in the summary', async () => {
    sandbox.stub(Auth0.prototype, 'validate').resolves();
    sandbox.stub(Auth0.prototype, 'processChanges').callsFake(async function (this: Auth0) {
      const [issuers, cleanup] = this.handlers.filter((h) => h.type === 'workloadIdentityIssuers');
      issuers.created = 1;
      issuers.updated = 1;
      cleanup.deleted = 1;
    });

    const summary = await deploy({}, {} as any, buildConfig());

    expect(summary.workloadIdentityIssuers).to.deep.equal({ created: 1, updated: 1, deleted: 1 });
  });

  it('should not exit when preview mode detects changes in non-interactive mode', async () => {
    sandbox.stub(Auth0.prototype, 'validate').resolves();
    sandbox.stub(Auth0.prototype, 'dryRun').resolves(true);
    sandbox.stub(Auth0.prototype, 'processChanges').resolves();

    const exitStub = sandbox.stub(process, 'exit').callsFake(((code?: number) => code) as any);
    const config = buildConfig({
      AUTH0_DRY_RUN: 'preview',
      AUTH0_DRY_RUN_INTERACTIVE: false,
    });

    await deploy({}, {} as any, config);

    sinon.assert.notCalled(exitStub);
    sinon.assert.notCalled(Auth0.prototype.processChanges as any);
  });

  it('should not exit when preview mode finds no changes', async () => {
    sandbox.stub(Auth0.prototype, 'validate').resolves();
    sandbox.stub(Auth0.prototype, 'dryRun').resolves(false);
    sandbox.stub(Auth0.prototype, 'processChanges').resolves();

    const exitStub = sandbox.stub(process, 'exit').callsFake(((code?: number) => code) as any);
    const config = buildConfig({
      AUTH0_DRY_RUN: 'preview',
      AUTH0_DRY_RUN_INTERACTIVE: false,
    });

    await deploy({}, {} as any, config);

    sinon.assert.notCalled(exitStub);
    sinon.assert.notCalled(Auth0.prototype.processChanges as any);
  });

  it('should show preview and then apply without prompting when apply-after-preview is enabled', async () => {
    sandbox.stub(Auth0.prototype, 'validate').resolves();
    const dryRunStub = sandbox.stub(Auth0.prototype, 'dryRun').resolves(true);
    const processChangesStub = sandbox.stub(Auth0.prototype, 'processChanges').resolves();

    const config = buildConfig({
      AUTH0_DRY_RUN: 'preview',
      AUTH0_DRY_RUN_INTERACTIVE: false,
      AUTH0_DRY_RUN_APPLY: true,
    });

    await deploy({}, {} as any, config);

    sinon.assert.calledOnceWithExactly(dryRunStub, {
      interactive: false,
      diffFile: false,
      diffStdout: false,
    });
    sinon.assert.calledOnce(processChangesStub);
  });

  it('should not apply when apply-after-preview is enabled but no changes are detected', async () => {
    sandbox.stub(Auth0.prototype, 'validate').resolves();
    const dryRunStub = sandbox.stub(Auth0.prototype, 'dryRun').resolves(false);
    const processChangesStub = sandbox.stub(Auth0.prototype, 'processChanges').resolves();

    const config = buildConfig({
      AUTH0_DRY_RUN: 'preview',
      AUTH0_DRY_RUN_INTERACTIVE: false,
      AUTH0_DRY_RUN_APPLY: true,
    });

    await deploy({}, {} as any, config);

    sinon.assert.calledOnceWithExactly(dryRunStub, {
      interactive: false,
      diffFile: false,
      diffStdout: false,
    });
    sinon.assert.notCalled(processChangesStub);
  });

  it('should pass diff file and diff stdout destinations to a non-interactive preview without applying', async () => {
    sandbox.stub(Auth0.prototype, 'validate').resolves();
    const dryRunStub = sandbox.stub(Auth0.prototype, 'dryRun').resolves(true);
    const processChangesStub = sandbox.stub(Auth0.prototype, 'processChanges').resolves();

    const config = buildConfig({
      AUTH0_DRY_RUN: true,
      AUTH0_DRY_RUN_DIFF_FILE: 'true',
      AUTH0_DRY_RUN_DIFF_STDOUT: true,
    });

    await deploy({}, {} as any, config);

    sinon.assert.calledOnceWithExactly(dryRunStub, {
      interactive: false,
      diffFile: true,
      diffStdout: true,
    });
    sinon.assert.notCalled(processChangesStub);
  });

  it('should reject configured diff file without dry run before processing changes', async () => {
    const validate = sandbox.stub(Auth0.prototype, 'validate').resolves();
    const processChanges = sandbox.stub(Auth0.prototype, 'processChanges').resolves();
    const config = buildConfig({ AUTH0_DRY_RUN_DIFF_FILE: true });

    try {
      await deploy({}, {} as any, config);
      expect.fail('Expected configured file output without dry run to be rejected.');
    } catch (error) {
      expect((error as Error).message).to.equal(
        'AUTH0_DRY_RUN_DIFF_FILE must be used with AUTH0_DRY_RUN.'
      );
    }

    sinon.assert.notCalled(validate);
    sinon.assert.notCalled(processChanges);
  });

  it('should reject configured diff stdout without dry run before processing changes', async () => {
    const validate = sandbox.stub(Auth0.prototype, 'validate').resolves();
    const processChanges = sandbox.stub(Auth0.prototype, 'processChanges').resolves();
    const config = buildConfig({ AUTH0_DRY_RUN_DIFF_STDOUT: true });

    try {
      await deploy({}, {} as any, config);
      expect.fail('Expected configured stdout output without dry run to be rejected.');
    } catch (error) {
      expect((error as Error).message).to.equal(
        'AUTH0_DRY_RUN_DIFF_STDOUT must be used with AUTH0_DRY_RUN.'
      );
    }

    sinon.assert.notCalled(validate);
    sinon.assert.notCalled(processChanges);
  });

  it('should reject interactive mode with configured diff stdout', async () => {
    const validate = sandbox.stub(Auth0.prototype, 'validate').resolves();
    const config = buildConfig({
      AUTH0_DRY_RUN: true,
      AUTH0_DRY_RUN_INTERACTIVE: true,
      AUTH0_DRY_RUN_DIFF_STDOUT: true,
    });

    try {
      await deploy({}, {} as any, config);
      expect.fail('Expected interactive stdout diff output to be rejected.');
    } catch (error) {
      expect((error as Error).message).to.equal(
        'AUTH0_DRY_RUN_INTERACTIVE and AUTH0_DRY_RUN_DIFF_STDOUT cannot be used together.'
      );
    }

    sinon.assert.notCalled(validate);
  });

  it('should reject interactive mode with configured diff file', async () => {
    const validate = sandbox.stub(Auth0.prototype, 'validate').resolves();
    const config = buildConfig({
      AUTH0_DRY_RUN: true,
      AUTH0_DRY_RUN_INTERACTIVE: true,
      AUTH0_DRY_RUN_DIFF_FILE: true,
    });

    try {
      await deploy({}, {} as any, config);
      expect.fail('Expected interactive file diff output to be rejected.');
    } catch (error) {
      expect((error as Error).message).to.equal(
        'AUTH0_DRY_RUN_INTERACTIVE and AUTH0_DRY_RUN_DIFF_FILE cannot be used together.'
      );
    }

    sinon.assert.notCalled(validate);
  });
});
