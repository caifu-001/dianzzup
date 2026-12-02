import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = 'https://fwesmzxdcfhitjrnxjft.supabase.co'
// 仅使用 publishable key —— 可安全暴露在前端
const SUPABASE_ANON_KEY = 'sb_publishable_nTq4P-tIOtLj5zSn7Yupow_2HtZpAqL'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})
