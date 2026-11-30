import { resourceSchemas as baseSchemas } from './resource-contract.ts'
import type { ResourceSchema } from './resource-schema.ts'

// 文件托管与反馈统计是当前协议扩展，历史固定契约仍用于兼容回归。
export const resourceSchemas: Record<string, ResourceSchema> = {
  ...baseSchemas,
  ResourceFile: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      name: { type: 'string', minLength: 1, maxLength: 255 },
      content_type: { type: 'string', minLength: 1, maxLength: 255 },
      size: { type: 'integer', minimum: 1, maximum: 9007199254740991 },
    },
    required: ['id', 'name', 'content_type', 'size'],
    additionalProperties: false,
  },
  FeedbackSummary: {
    type: 'object',
    properties: Object.fromEntries(
      ['content_version', 'valid', 'link_invalid', 'outdated', 'incomplete', 'total'].map((key) => [
        key,
        { type: 'integer', minimum: key === 'content_version' ? 1 : 0, maximum: 9007199254740991 },
      ]),
    ),
    required: ['content_version', 'valid', 'link_invalid', 'outdated', 'incomplete', 'total'],
    additionalProperties: false,
    'x-invariant': 'feedback_summary',
  },
}
for (const name of ['DownloadInfo', 'ResourceDetail', 'ResourceSummary']) {
  resourceSchemas[name] = {
    ...baseSchemas[name],
    properties: {
      ...baseSchemas[name]?.properties,
      file: { oneOf: [{ $ref: '#/components/schemas/ResourceFile' }, { type: 'null' }] },
      ...(name === 'DownloadInfo'
        ? {}
        : {
            feedback_summary: { $ref: '#/components/schemas/FeedbackSummary' },
            view_count: { type: 'integer', minimum: 0, maximum: 9007199254740991 },
            favorited: { type: 'boolean' },
          }),
    },
  }
}

// 学习分类与资料归属是资料目录的稳定键，页面不使用分类名称判断课程资料。
const nullableId: ResourceSchema = { oneOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] }
const nullableText: ResourceSchema = { type: ['string', 'null'] }
const version: ResourceSchema = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER }
const summaryRef: ResourceSchema = { $ref: '#/components/schemas/FeedbackSummary' }
const publicCategory = resourceSchemas.PublicCategory!
resourceSchemas.PublicCategory = {
  ...publicCategory,
  required: [...publicCategory.required!, 'is_course'],
  properties: { ...publicCategory.properties, is_course: { type: 'boolean' } },
}
for (const name of ['ResourceSummary', 'ResourceDetail']) {
  const base = resourceSchemas[name]!
  resourceSchemas[name] = {
    ...base,
    required: [
      ...base.required!,
      'course_id',
      'offering_id',
      'kind',
      'course_name',
      'teacher_name',
      'college_name',
      'feedback_summary',
      ...(name === 'ResourceDetail' ? ['my_feedback_version'] : []),
    ],
    properties: {
      ...base.properties,
      course_id: nullableId,
      offering_id: nullableId,
      kind: { enum: ['courseware', 'notes', 'midterm_exam', 'final_exam', 'other', null] },
      course_name: nullableText,
      teacher_name: nullableText,
      college_name: nullableText,
      ...(name === 'ResourceDetail' ? { my_feedback_version: version } : {}),
    },
  }
}
const put = resourceSchemas.PutFeedback!
resourceSchemas.PutFeedback = {
  ...put,
  properties: { ...put.properties, kind: { oneOf: [put.properties!.kind!, { type: 'null' }] } },
}
const feedback = resourceSchemas.Feedback!
resourceSchemas.FeedbackReceipt = {
  type: 'object',
  additionalProperties: false,
  properties: {
    resource_id: feedback.properties!.resource_id!,
    content_version: feedback.properties!.content_version!,
    my_feedback: { oneOf: [{ $ref: '#/components/schemas/Feedback' }, { type: 'null' }] },
    my_feedback_version: version,
    feedback_summary: summaryRef,
  },
  required: [
    'resource_id',
    'content_version',
    'my_feedback',
    'my_feedback_version',
    'feedback_summary',
  ],
}
const envelope = resourceSchemas.FeedbackEnvelope!
resourceSchemas.FeedbackEnvelope = {
  ...envelope,
  properties: { ...envelope.properties, data: { $ref: '#/components/schemas/FeedbackReceipt' } },
}
