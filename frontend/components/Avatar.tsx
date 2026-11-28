/** A reader's initial on the accent circle — the Directory card and public
 *  profile header. No images: profiles carry a name, not a picture. */
export default function Avatar({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <span className={`avatar${size === "lg" ? " is-lg" : ""}`} aria-hidden="true">
      {initial}
    </span>
  );
}
