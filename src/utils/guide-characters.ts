// 微信构建展开属性转义。只把这些表达式交给 Babel 预处理。
export const guideVisibleCharacters = /[\p{L}\p{N}\p{P}\p{S}]/u
export const guideInvisibleCharacters = /[\p{Default_Ignorable_Code_Point}\u2800]/gu
