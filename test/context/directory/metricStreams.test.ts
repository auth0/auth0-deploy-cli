import path from 'path';
import fs from 'fs-extra';
import { expect } from 'chai';
import { constants } from '../../../src/tools';

import Context from '../../../src/context/directory';
import handler from '../../../src/context/directory/handlers/metricStreams';
import { loadJSON } from '../../../src/utils';
import { cleanThenMkdir, testDataDir, mockMgmtClient } from '../../utils';

const sampleStream = {
  name: 'my-otlp-stream',
  status: 'enabled',
  subscriptions: [{ metric_type: 'auth0.api_request.count' }],
  destination: {
    type: 'otlp',
    configuration: {
      endpoint: 'https://otlp.example.com:4318',
      auth_type: 'api_key',
      auth_header_name: 'api-key',
    },
  },
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

describe('#directory context metric streams', () => {
  it('should dump metric streams with an api_key placeholder and without timestamps', async () => {
    const dir = path.join(testDataDir, 'directory', 'metricStreamsDump');
    cleanThenMkdir(dir);
    const context = new Context({ AUTH0_INPUT_FILE: dir }, mockMgmtClient());

    context.assets.metricStreams = [sampleStream] as any;

    await handler.dump(context);

    const dumped = loadJSON(
      path.join(dir, constants.METRIC_STREAMS_DIRECTORY, 'my-otlp-stream.json')
    );

    expect(dumped.destination.configuration.api_key).to.equal('##METRIC_STREAM_OTLP_API_KEY##');
    expect(dumped.destination.configuration.endpoint).to.equal('https://otlp.example.com:4318');
    expect(dumped).to.not.have.property('created_at');
    expect(dumped).to.not.have.property('updated_at');
  });

  it('should remove files for metric streams no longer in the tenant', async () => {
    const dir = path.join(testDataDir, 'directory', 'metricStreamsDumpStale');
    cleanThenMkdir(dir);
    const metricStreamsDir = path.join(dir, constants.METRIC_STREAMS_DIRECTORY);
    fs.ensureDirSync(metricStreamsDir);
    fs.writeFileSync(path.join(metricStreamsDir, 'old-stream.json'), '{"name":"old-stream"}');

    const context = new Context({ AUTH0_INPUT_FILE: dir }, mockMgmtClient());
    context.assets.metricStreams = [sampleStream] as any;

    await handler.dump(context);

    expect(fs.readdirSync(metricStreamsDir)).to.deep.equal(['my-otlp-stream.json']);
  });

  it('should parse metric streams and resolve the api_key keyword', async () => {
    const dir = path.join(testDataDir, 'directory', 'metricStreamsParse');
    cleanThenMkdir(dir);
    await handler.dump(
      Object.assign(new Context({ AUTH0_INPUT_FILE: dir }, mockMgmtClient()), {
        assets: { metricStreams: [sampleStream] },
      }) as any
    );

    const context = new Context(
      {
        AUTH0_INPUT_FILE: dir,
        AUTH0_KEYWORD_REPLACE_MAPPINGS: { METRIC_STREAM_OTLP_API_KEY: 'real-api-key' },
      },
      mockMgmtClient()
    );
    const parsed = handler.parse(context);

    expect(parsed.metricStreams).to.be.an('array').with.length(1);
    const stream = parsed.metricStreams![0] as any;
    expect(stream.name).to.equal('my-otlp-stream');
    expect(stream.destination.configuration.api_key).to.equal('real-api-key');
  });

  it('should return null when the metric streams directory does not exist', async () => {
    const dir = path.join(testDataDir, 'directory', 'metricStreamsMissing');
    cleanThenMkdir(dir);
    const context = new Context({ AUTH0_INPUT_FILE: dir }, mockMgmtClient());

    expect(handler.parse(context)).to.deep.equal({ metricStreams: null });
  });
});
