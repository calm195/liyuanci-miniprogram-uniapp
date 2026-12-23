// 微信构建展开 Unicode 属性转义，兼容没有分词器的旧基础库。
export const shareGlyphs =
  /\p{Regional_Indicator}{1,2}|[^\u200d][\p{M}\p{Emoji_Modifier}]*(?:\u200d[^\u200d][\p{M}\p{Emoji_Modifier}]*)*|\u200d/gu
