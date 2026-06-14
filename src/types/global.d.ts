export {};

declare global {
  interface Window {
    electronAPI: {
      sendToAI: (data: any) => void;
    };
  }
}