/**
 * OpenAPI 3.1 描述。Agent 可以直接读取 /api/agent/openapi.json 生成工具。
 * 这里不引用任何运行时状态，纯粹是文档。
 */
export const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: '历史事件树状图 · Agent API',
    version: '1.2.0',
    description:
      '读取和写入 Liveblocks 房间里的历史事件树。数据与网页端实时协同：Agent 写入后，同一房间的浏览器会立刻看到。所有房间接口都需要 Bearer Token：管理员 Token（AGENT_API_TOKEN）可访问所有房间；房间 Token（AGENT_ROOM_TOKENS）只能访问配置里对应的房间。',
  },
  servers: [{ url: '/' }],
  tags: [
    { name: 'Meta', description: '服务说明与健康检查' },
    { name: 'Rooms', description: '房间列表、快照、教材骨架' },
    { name: 'Events', description: '事件节点' },
    { name: 'Countries', description: '国家分支' },
  ],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description:
          'AGENT_API_TOKEN（管理员，可访问所有房间并列出/创建房间）或 AGENT_ROOM_TOKENS 中对应房间的 Token。两者都在 Cloudflare Pages 环境变量里配置；AGENT_ROOM_TOKENS 是 JSON，例如 {"roomId":"token"}。',
      },
    },
    parameters: {
      RoomId: {
        name: 'roomId',
        in: 'path',
        required: true,
        description: '网页端链接 #/b/ 后面的房间号；房间 Token 只对它对应的房间号有效',
        schema: { type: 'string' },
      },
      EventId: {
        name: 'eventId',
        in: 'path',
        required: true,
        schema: { type: 'string' },
      },
      CountryId: {
        name: 'countryId',
        in: 'path',
        required: true,
        schema: { type: 'string' },
      },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['error', 'message'],
        properties: {
          error: { type: 'string', examples: ['VALIDATION_ERROR'] },
          message: { type: 'string' },
          details: {},
        },
      },
      Time: {
        type: 'object',
        required: ['start', 'display', 'precision'],
        properties: {
          start: { type: 'string', examples: ['2012-11-08'] },
          end: { type: 'string', description: 'precision=range 时的结束时间' },
          display: { type: 'string', examples: ['2012年11月8日'] },
          precision: { type: 'string', enum: ['year', 'month', 'day', 'range'] },
        },
      },
      Link: {
        type: 'object',
        required: ['url'],
        properties: {
          label: { type: 'string' },
          url: { type: 'string', examples: ['https://www.gov.cn'] },
        },
      },
      Event: {
        type: 'object',
        required: ['id', 'title', 'countryId', 'detail', 'time', 'createdAt', 'updatedAt'],
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          countryId: { type: 'string' },
          detail: { type: 'string', description: 'Markdown 正文' },
          links: { type: 'array', items: { $ref: '#/components/schemas/Link' } },
          tags: { type: 'array', items: { type: 'string' } },
          time: { $ref: '#/components/schemas/Time' },
          source: { type: 'string', enum: ['textbook', 'user', 'agent'] },
          createdBy: {
            type: 'string',
            description: '添加人显示名（自报昵称或 Agent）；旧数据可能没有',
          },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          deletedAt: { type: 'string', format: 'date-time', description: '软删除墓碑；仅 includeDeleted=1 时出现' },
          countryName: { type: 'string', readOnly: true, description: '列表/单个查询时附带' },
          countryColor: { type: 'string', readOnly: true },
        },
      },
      Country: {
        type: 'object',
        required: ['id', 'name', 'color', 'order'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          color: { type: 'string', examples: ['#2563eb'] },
          order: { type: 'integer' },
          isMain: { type: 'boolean', description: '中国主干，只读' },
        },
      },
      Snapshot: {
        type: 'object',
        required: ['version', 'countries', 'events'],
        properties: {
          version: { type: 'integer' },
          countries: { type: 'array', items: { $ref: '#/components/schemas/Country' } },
          events: { type: 'array', items: { $ref: '#/components/schemas/Event' } },
        },
      },
      EventInput: {
        type: 'object',
        required: ['title', 'countryId', 'time'],
        properties: {
          id: { type: 'string', description: '可选；不填自动生成' },
          title: { type: 'string', maxLength: 200 },
          countryId: { type: 'string', description: '国家 id 或名称，如 china / 中国' },
          time: {
            oneOf: [
              { type: 'string', examples: ['2012-11-08'] },
              { $ref: '#/components/schemas/Time' },
            ],
          },
          detail: { type: 'string', description: 'Markdown' },
          links: { type: 'array', items: { $ref: '#/components/schemas/Link' } },
          tags: { type: 'array', items: { type: 'string' } },
          createdBy: {
            type: 'string',
            maxLength: 80,
            description: '可选；Agent 名字，不填默认 "Agent"',
          },
        },
      },
      EventPatch: {
        type: 'object',
        description: '只传要改的字段；detail/links/tags 传 null 表示清空。',
        properties: {
          title: { type: 'string' },
          countryId: { type: 'string' },
          time: {
            oneOf: [
              { type: 'string' },
              { $ref: '#/components/schemas/Time' },
            ],
          },
          detail: { type: ['string', 'null'] },
          links: { type: ['array', 'null'], items: { $ref: '#/components/schemas/Link' } },
          tags: { type: ['array', 'null'], items: { type: 'string' } },
        },
      },
      CountryInput: {
        type: 'object',
        required: ['name'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string', maxLength: 40 },
          color: { type: 'string', examples: ['#2563eb'] },
          side: { type: 'string', enum: ['left', 'right'] },
        },
      },
      CountryPatch: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          color: { type: 'string' },
          order: { type: 'integer' },
        },
      },
    },
  },
  paths: {
    '/api/agent': {
      get: {
        tags: ['Meta'],
        summary: '接口自描述',
        description: '返回端点列表、鉴权方式和示例。公开接口，不需要 Token。',
        security: [],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/agent/health': {
      get: {
        tags: ['Meta'],
        summary: '健康检查',
        description: '检查 LIVEBLOCKS_SECRET_KEY / AGENT_API_TOKEN 是否已配置。公开接口。',
        security: [],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/agent/openapi.json': {
      get: {
        tags: ['Meta'],
        summary: 'OpenAPI 描述',
        security: [],
        responses: { '200': { description: 'OpenAPI 3.1 JSON' } },
      },
    },
    '/api/agent/rooms': {
      get: {
        tags: ['Rooms'],
        summary: '列出房间',
        description: '返回最近创建的房间（id、时间、metadata）。用于先发现再读取。',
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        ],
        responses: { '200': { description: '房间列表' }, '401': { description: '未授权' } },
      },
      post: {
        tags: ['Rooms'],
        summary: '创建房间',
        description: '创建一个空的 Liveblocks 房间；不传 id 会自动生成。',
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { id: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          '201': { description: '已创建' },
          '200': { description: '房间已存在，直接返回' },
          '401': { description: '未授权' },
        },
      },
    },
    '/api/agent/rooms/{roomId}': {
      get: {
        tags: ['Rooms'],
        summary: '房间摘要',
        parameters: [{ $ref: '#/components/parameters/RoomId' }],
        responses: { '200': { description: '数量、分支、播种状态' }, '404': { description: '房间不存在' } },
      },
    },
    '/api/agent/rooms/{roomId}/snapshot': {
      get: {
        tags: ['Rooms'],
        summary: '读取完整快照',
        description: '返回与网页端「导出 JSON」同构的 countries / events。',
        parameters: [
          { $ref: '#/components/parameters/RoomId' },
          { name: 'includeDeleted', in: 'query', schema: { type: 'boolean', default: false } },
          {
            name: 'format',
            in: 'query',
            schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
          },
          {
            name: 'includeDetail',
            in: 'query',
            description: 'format=markdown 时是否包含详情',
            schema: { type: 'boolean', default: true },
          },
        ],
        responses: {
          '200': { description: 'JSON 快照或 Markdown 文本' },
          '404': { description: '房间不存在' },
        },
      },
    },
    '/api/agent/rooms/{roomId}/markdown': {
      get: {
        tags: ['Rooms'],
        summary: '读取 Markdown 版本',
        parameters: [
          { $ref: '#/components/parameters/RoomId' },
          { name: 'includeDetail', in: 'query', schema: { type: 'boolean', default: true } },
        ],
        responses: { '200': { description: 'text/markdown' }, '404': { description: '房间不存在' } },
      },
    },
    '/api/agent/rooms/{roomId}/events': {
      get: {
        tags: ['Events'],
        summary: '搜索 / 列出事件',
        parameters: [
          { $ref: '#/components/parameters/RoomId' },
          { name: 'q', in: 'query', schema: { type: 'string' }, description: '标题、详情、标签、国家名全文匹配' },
          { name: 'countryId', in: 'query', schema: { type: 'string' }, description: '国家 id 或名称' },
          { name: 'tag', in: 'query', schema: { type: 'string' } },
          { name: 'from', in: 'query', schema: { type: 'string' }, description: '起始时间，如 2012' },
          { name: 'to', in: 'query', schema: { type: 'string' }, description: '结束时间，如 2013' },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['time', 'created'], default: 'time' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500, default: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
          { name: 'includeDetail', in: 'query', schema: { type: 'boolean', default: true } },
        ],
        responses: { '200': { description: '事件列表' }, '404': { description: '房间不存在' } },
      },
      post: {
        tags: ['Events'],
        summary: '新增一个事件',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EventInput' } } },
        },
        responses: { '201': { description: '已创建' }, '400': { description: '校验失败' } },
      },
    },
    '/api/agent/rooms/{roomId}/events/batch': {
      post: {
        tags: ['Events'],
        summary: '批量新增事件',
        description: '一次最多 50 条；任意一条校验失败则整批不写入。',
        parameters: [{ $ref: '#/components/parameters/RoomId' }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['events'],
                properties: {
                  events: { type: 'array', maxItems: 50, items: { $ref: '#/components/schemas/EventInput' } },
                },
              },
            },
          },
        },
        responses: { '201': { description: '已创建' }, '400': { description: '校验失败' } },
      },
    },
    '/api/agent/rooms/{roomId}/events/{eventId}': {
      get: {
        tags: ['Events'],
        summary: '读取单个事件',
        parameters: [
          { $ref: '#/components/parameters/RoomId' },
          { $ref: '#/components/parameters/EventId' },
        ],
        responses: { '200': { description: '事件' }, '404': { description: '不存在' } },
      },
      patch: {
        tags: ['Events'],
        summary: '修改事件（只写传入的字段）',
        parameters: [
          { $ref: '#/components/parameters/RoomId' },
          { $ref: '#/components/parameters/EventId' },
        ],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EventPatch' } } },
        },
        responses: { '200': { description: '修改后的事件' }, '404': { description: '不存在' } },
      },
      delete: {
        tags: ['Events'],
        summary: '删除事件（软删除墓碑）',
        parameters: [
          { $ref: '#/components/parameters/RoomId' },
          { $ref: '#/components/parameters/EventId' },
        ],
        responses: { '200': { description: '已删除' }, '404': { description: '不存在' } },
      },
    },
    '/api/agent/rooms/{roomId}/countries': {
      get: {
        tags: ['Countries'],
        summary: '列出国家分支',
        parameters: [{ $ref: '#/components/parameters/RoomId' }],
        responses: { '200': { description: '国家分支列表' } },
      },
      post: {
        tags: ['Countries'],
        summary: '新增国家分支',
        parameters: [{ $ref: '#/components/parameters/RoomId' }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CountryInput' } } },
        },
        responses: { '201': { description: '已创建' }, '409': { description: '同名分支已存在' } },
      },
    },
    '/api/agent/rooms/{roomId}/countries/{countryId}': {
      get: {
        tags: ['Countries'],
        summary: '读取国家分支',
        parameters: [
          { $ref: '#/components/parameters/RoomId' },
          { $ref: '#/components/parameters/CountryId' },
        ],
        responses: { '200': { description: '国家分支' }, '404': { description: '不存在' } },
      },
      patch: {
        tags: ['Countries'],
        summary: '修改国家分支',
        parameters: [
          { $ref: '#/components/parameters/RoomId' },
          { $ref: '#/components/parameters/CountryId' },
        ],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CountryPatch' } } },
        },
        responses: { '200': { description: '修改后的分支' }, '404': { description: '不存在' } },
      },
      delete: {
        tags: ['Countries'],
        summary: '删除分支（连带删除其事件）',
        parameters: [
          { $ref: '#/components/parameters/RoomId' },
          { $ref: '#/components/parameters/CountryId' },
        ],
        responses: { '200': { description: '已删除，返回连带删除的事件数' }, '400': { description: '主干不可删' } },
      },
    },
    '/api/agent/rooms/{roomId}/seed': {
      post: {
        tags: ['Rooms'],
        summary: '写入教材骨架',
        description: '房间为空时直接写入；已有内容时必须传 force=true 才会覆盖。',
        parameters: [{ $ref: '#/components/parameters/RoomId' }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: { type: 'object', properties: { force: { type: 'boolean', default: false } } },
            },
          },
        },
        responses: { '200': { description: '已写入/覆盖' }, '409': { description: '已有内容且未强制覆盖' } },
      },
    },
  },
} as const;
