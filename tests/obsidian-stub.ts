import { StateField } from "@codemirror/state";

export class Plugin {}
export class Modal {}
export class PluginSettingTab {}
export class TextFileView {}
export class TFile {}
// Rendering APIs are outside the headless editor benchmark.
export {
  Plugin as App, Plugin as Component, Plugin as MarkdownRenderer, Plugin as MarkdownView,
  Plugin as Menu, Plugin as Notice, Plugin as Setting, Plugin as TFolder, Plugin as addIcon,
  Plugin as setIcon, Plugin as normalizePath, Plugin as finishRenderMath,
  Plugin as requireApiVersion, Plugin as moment,
};
export const editorLivePreviewField = StateField.define({ create: () => true, update: (value) => value });
export const editorInfoField = StateField.define({
  create: () => ({ file: { path: "Synthetic.md" } }),
  update: (value) => value,
});

export const Platform = { isDesktop: true };

export class MarkdownRenderChild {
  private cleanups: (() => void)[] = [];
  constructor(public containerEl: HTMLElement) {}
  register(cleanup: () => void): void { this.cleanups.push(cleanup); }
  unload(): void { this.cleanups.splice(0).forEach((cleanup) => cleanup()); }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  return Buffer.from(buffer).toString("base64");
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const bytes = Buffer.from(base64, "base64");
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
