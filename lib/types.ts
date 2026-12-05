export type Origin = "Local" | "Foreign" | "Public";
export type AddressStatus = "Verified" | "Check";
/** "estimate" = placed by hand; "onemap" = geocoded with the OneMap Search API. */
export type CoordsSource = "estimate" | "onemap";

export type Company = {
  id: string;
  name: string;
  category: string;
  origin: Origin;
  area: string;
  building: string;
  address: string;
  postcode: string;
  lat: number;
  lng: number;
  coords: CoordsSource;
  mrt: string;
  staff: string;
  careersUrl: string;
  websiteUrl: string;
  logoUrl: string;
  rankings: string;
  addressStatus: AddressStatus;
  notes: string;
};

export type Site = {
  id: string;
  companyId: string;
  name: string;
  type: string;
  address: string;
  postcode: string;
  lat: number | null;
  lng: number | null;
  coords: CoordsSource;
  area: string;
  mrt: string;
  addressStatus: AddressStatus;
  notes: string;
};
