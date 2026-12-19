"use client";

import { useRouter } from "next/navigation";
import { usePredictJobs } from "@/lib/predict-jobs";

/** Open the fiction Predict page with "Title by Author" already in the request
 *  box — the same hand-off Predict's Genres view does in-page (the job provider
 *  sits above the router, so a request set here is waiting when /predict
 *  mounts). */
export function usePredictHandoff() {
  const jobs = usePredictJobs();
  const router = useRouter();
  return (title: string, author: string) => {
    jobs.setRequest("fiction", `${title} by ${author}`);
    jobs.setActiveKind("fiction");
    jobs.requestFocusOnArrival();
    router.push("/predict");
  };
}
