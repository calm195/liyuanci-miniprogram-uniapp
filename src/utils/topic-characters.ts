// 微信构建将属性转义展开为码点范围，供接口校验、展示与编辑共用。
export const topicCharacters = /[\p{L}\p{N}_]/u.source
