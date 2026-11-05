export interface FxlockConfig {
  apiUrl: string;
  networkPassphrase: string;
  explorer: string;
}

declare global {
  interface Window {
    FXLOCK_CONFIG?: Partial<FxlockConfig>;
  }
}

export const config: FxlockConfig = {
  apiUrl: "http://localhost:3917",
  networkPassphrase: "Test SDF Network ; September 2015",
  explorer: "https://stellar.expert/explorer/testnet",
  ...window.FXLOCK_CONFIG,
};

export const txUrl = (hash: string) => `${config.explorer}/tx/${hash}`;
export const contractUrl = (id: string) => `${config.explorer}/contract/${id}`;
export const accountUrl = (id: string) => `${config.explorer}/account/${id}`;
