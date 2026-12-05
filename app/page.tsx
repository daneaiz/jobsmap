import JobsMap from "@/components/JobsMap";
import { companies, sites } from "@/lib/data";

export default function Page() {
  return <JobsMap companies={companies} sites={sites} />;
}
