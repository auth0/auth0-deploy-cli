import { expect } from 'chai';

import Context from '../../../src/context/yaml';
import handler from '../../../src/context/yaml/handlers/metricStreams';
import { mockMgmtClient } from '../../utils';

const sampleStream = {
  name: 'my-datadog-stream',
  status: 'enabled',
  subscriptions: [{ metric_type: 'auth0.api_request.count' }],
  destination: {
    type: 'datadog',
    configuration: { site: 'datadoghq.com' },
  },
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

describe('#YAML context metric streams', () => {
  it('should parse metric streams from YAML', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());
    context.assets.metricStreams = [sampleStream] as any;

    const parsed = await handler.parse(context);
    expect(parsed.metricStreams).to.deep.equal(context.assets.metricStreams);
  });

  it('should return null when metric streams are not set', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());

    expect(await handler.parse(context)).to.deep.equal({ metricStreams: null });
    expect(await handler.dump(context)).to.deep.equal({ metricStreams: null });
  });

  it('should dump metric streams with an api_key placeholder and without timestamps', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());
    context.assets.metricStreams = [sampleStream] as any;

    const dumped = await handler.dump(context);
    const stream = (dumped.metricStreams as any[])[0];

    expect(stream.destination.configuration).to.deep.equal({
      site: 'datadoghq.com',
      api_key: '##METRIC_STREAM_DATADOG_API_KEY##',
    });
    expect(stream).to.not.have.property('created_at');
    expect(stream).to.not.have.property('updated_at');
  });

  it('should keep an api_key that is already set', async () => {
    const context = new Context({ AUTH0_INPUT_FILE: './test.yml' }, mockMgmtClient());
    context.assets.metricStreams = [
      {
        ...sampleStream,
        destination: {
          type: 'datadog',
          configuration: { site: 'datadoghq.com', api_key: '##MY_DATADOG_KEY##' },
        },
      },
    ] as any;

    const dumped = await handler.dump(context);
    const stream = (dumped.metricStreams as any[])[0];

    expect(stream.destination.configuration.api_key).to.equal('##MY_DATADOG_KEY##');
  });
});
