export {};

declare global {
  interface Window {
    indhuDesktop?: {
      isElectron?: boolean;
      resizeIsland?: (expanded: boolean) => void;
      moveIsland?: (dx: number, dy: number) => void;
      hideIsland?: () => void;
      showIsland?: () => void;
      openMainHud?: () => void;
      minimizeHud?: () => void;
    };
  }
}
