/** An image's id: `<tool_use_id>#<index of the image in that call's result>`. */
export type ImageId = string

declare module 'claude-code' {
  interface PluginState {
    'inline-images': {
      /** A converted PNG (base64) per image, keyed by ImageId. */
      png: StateFamily<string>
    }
  }
}
