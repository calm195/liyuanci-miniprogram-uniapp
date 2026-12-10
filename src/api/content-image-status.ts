import { request } from '@/utils/request'

export type ImageScanState = 'pending' | 'approved' | 'rejected'

// 查询作者自己的图片状态，不重新上传或读取图片文件。
export async function readImageReviewStatus(id: string, whisper: boolean): Promise<ImageScanState> {
  const prefix = whisper ? '/me/whispers/images' : '/wish-images'
  const result = await request<{ scan_state: string }>({
    url: `${prefix}/${encodeURIComponent(id)}/status`,
    silent: true,
  })
  const state = result?.scan_state
  if (state !== 'pending' && state !== 'approved' && state !== 'rejected') {
    throw new Error('暂未取得图片审核状态')
  }
  return state
}
