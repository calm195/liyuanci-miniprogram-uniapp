import {
  whisperSchemas as baseSchemas,
  whisperOperations as baseOperations,
} from './whispers-contract.ts'
import type { Schema, OperationSpec } from './whispers-schema.ts'
import { topicCharacters } from './topic-characters.ts'

// 增量互动协议覆盖新增字段；历史固定契约保留，旧字段仍严格校验。
export const whisperSchemas: Record<string, Schema> = { ...baseSchemas }
const reference: Schema = { type: 'string', format: 'uuid' }
const nullableReference: Schema = { oneOf: [reference, { type: 'null' }] }
whisperSchemas.ModuleConfig = {
  ...baseSchemas.ModuleConfig,
  properties: {
    ...baseSchemas.ModuleConfig?.properties,
    media_enabled: { type: 'boolean' },
  },
}
for (const name of ['PostCreate', 'PostUpdate']) {
  whisperSchemas[name] = {
    ...baseSchemas[name],
    properties: {
      ...baseSchemas[name]?.properties,
      image_ids: { type: 'array', items: reference, uniqueItems: true, maxItems: 3 },
    },
  }
}
for (const name of ['OwnerPost', 'PublicPost']) {
  whisperSchemas[name] = {
    ...baseSchemas[name],
    properties: {
      ...baseSchemas[name]?.properties,
      ...(name === 'OwnerPost'
        ? { public_visible: { type: 'boolean' }, hidden: { type: 'boolean' } }
        : {}),
      images: {
        type: 'array',
        maxItems: 3,
        items: {
          type: 'object',
          properties: {
            id: reference,
            url: { type: 'string' },
            position: { type: 'integer', minimum: 0 },
            scan_state: { type: 'string' },
          },
          required: ['id', 'url', 'position', 'scan_state'],
          additionalProperties: false,
        },
      },
    },
  }
}
for (const name of ['CommentCreate', 'CommentUpdate'])
  whisperSchemas[name] = {
    ...baseSchemas[name],
    properties: {
      ...baseSchemas[name]?.properties,
      expected_profile_version: { type: 'integer', minimum: 1 },
      root_comment_id: reference,
      reply_to_comment_id: reference,
    },
  }
for (const name of ['PublicComment', 'OwnerComment'])
  whisperSchemas[name] = {
    ...baseSchemas[name],
    properties: {
      ...baseSchemas[name]?.properties,
      ...(name === 'OwnerComment'
        ? {
            public_visible: { type: 'boolean' },
            accepted_content_version: { type: 'integer', minimum: 1 },
            compared_profile_version: { type: 'integer', minimum: 1 },
            profile_nickname_changed: { type: 'boolean' },
          }
        : {
            avatar_url: { type: 'string' },
            tombstone: { type: 'boolean' },
            published_at: { type: 'string', format: 'comment-instant' },
          }),
      root_comment_id: nullableReference,
      reply_to_comment_id: nullableReference,
      reply_to_label: { type: 'string' },
      reply_count: { type: 'integer', minimum: 0 },
      withdrawn: { type: 'boolean' },
    },
  }
whisperSchemas.PublicCommentPage = {
  ...baseSchemas.PublicCommentPage,
  properties: {
    ...baseSchemas.PublicCommentPage?.properties,
    parent_content_version: { type: 'integer', minimum: 1 },
  },
}
whisperSchemas.PublicPost = {
  ...whisperSchemas.PublicPost,
  properties: {
    ...whisperSchemas.PublicPost?.properties,
    view_count: { type: 'integer', minimum: 0 },
    favorited: { type: 'boolean' },
  },
}
const topics: Schema = {
  type: 'array',
  items: { type: 'string', pattern: `^[#＃]${topicCharacters}{1,20}$` },
}
for (const name of ['PostCreate', 'PostUpdate', 'OwnerPost', 'PublicPost']) {
  const schema = whisperSchemas[name]!
  whisperSchemas[name] = {
    ...schema,
    properties: { ...schema.properties, topics, title_topics: topics },
  }
}
// 当版人工审核通过后仍可属于涉校内容；展示码与文案必须同时存在或同时为空。
const publicNotice: Schema = {
  oneOf: [
    { properties: { notice_codes: { maxItems: 0 }, notice_text: { type: 'null' } } },
    {
      properties: {
        school_related: { const: true },
        notice_codes: { minItems: 1, maxItems: 1, items: { const: 'UNVERIFIED_SCHOOL' } },
        notice_text: { const: '未经证实' },
      },
    },
  ],
}
for (const name of ['OwnerPost', 'PublicPost', 'PublicComment']) {
  const schema = whisperSchemas[name]!
  schema.properties = { ...schema.properties, author_unverified: { type: 'boolean' } }
  schema.allOf = schema.allOf?.map((rule) =>
    rule.if?.properties?.school_related ? publicNotice : rule,
  )
}
whisperSchemas.Tags = {
  ...baseSchemas.Tags,
  required: [],
  anyOf: [{ required: ['campus'] }, { required: ['gender'] }, { required: ['grade'] }],
}
export const whisperOperations: Record<string, OperationSpec> = { ...baseOperations }
const comments = baseOperations.whisperCommentsList
const query = comments.input.properties?.query
whisperOperations.whisperCommentsList = {
  ...comments,
  input: {
    ...comments.input,
    properties: {
      ...comments.input.properties,
      query: { ...query, properties: { ...query?.properties, root_comment_id: reference } },
    },
  },
}

whisperSchemas.SourceRef = {
  oneOf: [
    ...(baseSchemas.SourceRef?.oneOf ?? []),
    {
      type: 'object',
      properties: {
        kind: { enum: ['wish', 'story'] },
        id: reference,
        content_version: { type: 'integer', minimum: 1 },
      },
      required: ['kind', 'id', 'content_version'],
      additionalProperties: false,
    },
  ],
}
