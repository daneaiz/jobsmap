import companiesJson from "@/data/companies.json";
import sitesJson from "@/data/sites.json";
import type { Company, Site } from "./types";

export const companies = companiesJson as Company[];
export const sites = sitesJson as Site[];
