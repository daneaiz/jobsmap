export type OneMapResult = { building: string; address: string; postcode: string; lat: number; lng: number };
export function getToken(): Promise<string>;
export function search(query: string): Promise<OneMapResult[]>;
