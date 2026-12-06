export type DesktopStatus = {
  platform: 'darwin' | 'win32'
  enabled: boolean
  domains: string[]
  version: string
  error?: string
  unavailable?: boolean
  demo?: boolean
}
export type DesktopBridge = {
  getStatus: () => Promise<DesktopStatus>
  apply: (domains: string[]) => Promise<DesktopStatus>
  disable: () => Promise<DesktopStatus>
}
declare global {
  interface Window {
    aegisDesktop?: DesktopBridge
  }
}
