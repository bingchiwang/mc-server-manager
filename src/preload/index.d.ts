import type { McApi } from './index'

declare global {
  interface Window {
    mcApi: McApi
  }
}

export {}
