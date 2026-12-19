import { redirect } from "next/navigation";

/* The home screen is Stats: its top is the Reading panel and the year at a
   glance. The wordmark links here, so it lands there too. */
export default function Home() {
  redirect("/stats");
}
