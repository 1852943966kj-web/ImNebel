import { buildAiGenerationMessages } from './ai-generation-prompt';

describe('AI generation prompt template', () => {
  it('uses only the controlled template, user request and canonical context', () => {
    const request = '生成一个销售驾驶舱';
    const canonicalContext = '{"schemaVersion":1,"model":{"code":"sales"}}';
    const messages = buildAiGenerationMessages(request, canonicalContext);

    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ role: 'system' });
    expect(messages[0].content).toContain('不要输出 script');
    expect(messages[0].content).toContain('manifest.libraries 必须是空数组');
    expect(messages[0].content).toContain('queryBindings');
    expect(messages[1]).toEqual({
      role: 'user',
      content: [
        '<dashboard_request>',
        request,
        '</dashboard_request>',
        '<semantic_context_json>',
        canonicalContext,
        '</semantic_context_json>',
      ].join('\n'),
    });
    expect(JSON.stringify(messages)).not.toContain('sourceId');
    expect(JSON.stringify(messages)).not.toContain('physicalTableName');
    expect(JSON.stringify(messages)).not.toContain('apiKey');
  });
});
