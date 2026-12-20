type DesktopRequest = { action: 'open' }
  | { action: 'save'; name: string; text: string }
  | { action: 'clipboard'; text: string }
  | { action: 'ai'; request: object; id: string }
  | { action: 'cancelAI'; id: string };

const windowWithBridge = window as Window & {
  webkit?: { messageHandlers?: { threadboard?: { postMessage(request: DesktopRequest): Promise<unknown> } } };
};
export const desktopBridge = windowWithBridge.webkit?.messageHandlers?.threadboard;
