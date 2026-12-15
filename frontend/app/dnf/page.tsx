import DnfClient from "./DnfClient";

export const dynamic = "force-dynamic";

// Did Not Finish (Reading): unrated books the reader abandoned, each with how
// far they got, the prediction it kept and their private reason. Own shelf
// only — the list is fetched client-side for the signed-in reader.
export default function DnfPage() {
  return <DnfClient />;
}
