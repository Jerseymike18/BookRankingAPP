import { redirect } from "next/navigation";

// Reading status (last read / currently reading / reading next) now leads the
// Stats page (components/views/ReadingView.tsx → ReadingStatusPanel). The old
// route stays so bookmarks and the home-screen shortcut still land there.
export default function ReadingPage() {
  redirect("/stats");
}
