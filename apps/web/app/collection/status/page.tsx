import { redirect } from "next/navigation";

/** Collection status now lives directly on /migration#status so there are no hidden orphan pages. */
export default function CollectionStatusRedirect() {
  redirect("/migration#status");
}
