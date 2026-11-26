interface ConnectionCredentials {
  user: string;
  password: string;
}

export function setConnectionCredentials(credentials: ConnectionCredentials): void;
export function getConnectionCredentials(): ConnectionCredentials;
export function clearConnectionCredentials(): void;
