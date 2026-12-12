export type DesktopStatus = {
  platform: 'darwin' | 'win32'
  enabled: boolean
  domains: string[]
  version: string
  revision?: string
  error?: string
  unavailable?: boolean
  demo?: boolean
}
export type DesktopBridge = {
  getStatus: () => Promise<DesktopStatus>
  apply: (domains: string[], revision: string) => Promise<DesktopStatus>
  disable: (revision: string) => Promise<DesktopStatus>
}
declare global {
  interface Window {
    aegisDesktop?: DesktopBridge
  }
}
